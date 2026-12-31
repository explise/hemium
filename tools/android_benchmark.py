"""Compare installed Android app interactions on a disposable Linux emulator.

Install tools/android-fixture and both UiAutomator2 APKs first. Run one server
at a time. Samples include HTTP and on-device latency in the Python client.
"""
import argparse
import json
import os
import re
import socket
import statistics
import subprocess
import tempfile
import time
import urllib.request
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path

from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy

PACKAGE = "org.hemium.fixture"


def rss(pid):
    for row in Path(f"/proc/{pid}/status").read_text().splitlines():
        if row.startswith("VmRSS:"):
            return int(row.split()[1]) / 1024
    raise RuntimeError("Expected Linux procfs")


def prepare(prefix, root):
    deps = {"appium": "4.2.0", "appium-uiautomator2-driver": "10.13.4"}
    (root / "node_modules").mkdir()
    for name, version in deps.items():
        target = prefix / "node_modules" / name
        assert json.loads((target / "package.json").read_text())["version"] == version
        (root / "node_modules" / name).symlink_to(target, target_is_directory=True)
    (root / "package.json").write_text(json.dumps({"name": "bench", "private": True, "dependencies": deps}))


@contextmanager
def run_server(args, root, name, record):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = dict(os.environ, APPIUM_HOME=str(root), npm_config_offline="true", BLOOD_THREADS="2")
    if name == "Appium":
        cmd = ["node", str(args.prefix / "node_modules/appium/index.js"),
               "--address", "127.0.0.1", "--use-drivers", "uiautomator2"]
    else:
        cmd = [str(args.binary), "--android-device", args.serial,
               "--android-adb-port", str(args.adb_port), "--android-system-port", str(args.system_port)]
    cmd.extend(["--port", str(port), "--log-level", "error"])
    started = time.perf_counter()
    child = subprocess.Popen(cmd, env=env, cwd=root)
    try:
        while child.poll() is None and time.perf_counter() - started < 60:
            try:
                with urllib.request.urlopen(url + "/status", timeout=2) as res:
                    if json.load(res)["value"]["ready"]:
                        break
            except OSError:
                pass
            time.sleep(.005)
        else:
            raise RuntimeError(f"{name} did not start")
        record["server_start_ms"].append((time.perf_counter() - started) * 1000)
        yield url, child.pid
    finally:
        if child.poll() is None:
            child.terminate()
        try:
            child.wait(timeout=15)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            raise RuntimeError("Shutdown timed out")


def measure(args, root, name, loops):
    data = defaultdict(list)

    def timed(label, fn, *values):
        start = time.perf_counter()
        result = fn(*values)
        data[label].append((time.perf_counter() - start) * 1000)
        return result

    opts = UiAutomator2Options().load_capabilities({
        "platformName": "Android", "appium:automationName": "UiAutomator2",
        "appium:deviceName": args.serial, "appium:udid": args.serial,
        "appium:adbPort": args.adb_port, "appium:systemPort": args.system_port,
        "appium:appPackage": PACKAGE, "appium:appActivity": ".MainActivity",
        "appium:noReset": True, "appium:forceAppLaunch": True, "appium:shouldTerminateApp": True,
        "appium:skipUnlock": True, "appium:skipServerInstallation": True,
        "appium:skipDeviceInitialization": True, "appium:skipLogcatCapture": True,
        "appium:suppressKillServer": True, "appium:allowDelayAdb": False,
    })
    with run_server(args, root, name, data) as (url, pid):
        driver = timed("session_ms", lambda: webdriver.Remote(url, options=opts))
        try:
            assert driver.current_package == PACKAGE
            driver.implicitly_wait(2)
            for i in range(loops + 1):
                sample = f"Hello {i}"
                start = time.perf_counter()
                field = timed("find_ms", driver.find_element, AppiumBy.ACCESSIBILITY_ID, "Input")
                timed("click_ms", field.click)
                timed("type_ms", field.send_keys, sample)
                assert timed("read_ms", lambda: field.text) == sample
                button = timed("find_ms", driver.find_element, AppiumBy.ACCESSIBILITY_ID, "Submit")
                timed("click_ms", button.click)
                result = timed("find_ms", driver.find_element, AppiumBy.ACCESSIBILITY_ID, "Result")
                assert timed("read_ms", lambda: result.text) == sample
                timed("clear_ms", field.clear)
                assert timed("read_ms", lambda: field.text) == ""
                data["ten_commands_ms"].append((time.perf_counter() - start) * 1000)
                assert PACKAGE in timed("source_ms", lambda: driver.page_source)
                assert timed("screenshot_ms", driver.get_screenshot_as_png).startswith(b"\x89PNG\r\n\x1a\n")
                if i == 0:
                    for key in list(data):
                        if key not in ("server_start_ms", "session_ms"):
                            del data[key]
            data["server_rss_mib"].append(rss(pid))
        finally:
            timed("delete_ms", driver.quit)
    return data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("binary", type=Path)
    p.add_argument("prefix", type=Path)
    p.add_argument("serial")
    p.add_argument("--adb-port", type=int, default=5037)
    p.add_argument("--system-port", type=int, default=8200)
    p.add_argument("--loops", type=int, default=4)
    p.add_argument("--rounds", type=int, default=2)
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    if not re.fullmatch(r"emulator-\d+", args.serial) or args.loops < 1 or args.rounds < 1 or not __debug__:
        p.error("Expected a disposable emulator, positive run counts and enabled assertions")
    args.prefix = args.prefix.resolve()
    args.binary = args.binary.resolve()
    runs = {"Appium": [], "Hemium": []}
    with tempfile.TemporaryDirectory() as scratch:
        home = Path(scratch)
        prepare(args.prefix, home)
        for i in range(args.rounds):
            for name in list(runs)[::1 if i % 2 == 0 else -1]:
                record = measure(args, home, name, args.loops)
                runs[name].append(record)
                print(name, {k: round(statistics.median(v), 2) for k,v in record.items()}, flush=True)
    summary = {name: {k: statistics.median(n for row in rows for n in row[k]) for k in rows[0]}
               for name, rows in runs.items()}
    with args.out.open("x") as output:
        json.dump({"medians": summary, "runs": runs}, output, indent=2)
        output.write("\n")


if __name__ == "__main__":
    main()

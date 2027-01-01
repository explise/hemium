"""Run the same fixture cases with native Hemium and the pinned XCUITest driver."""
import contextlib
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

from ios_client import Batch, running


def simctl(*args, timeout=120):
    return subprocess.check_output(["xcrun", "simctl", *args], text=True, timeout=timeout).strip()


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextlib.contextmanager
def service(name, command, log, port, timeout, wda=False):
    with log.open("w") as output:
        process = subprocess.Popen(command, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            deadline = time.monotonic() + timeout
            while process.poll() is None and time.monotonic() < deadline:
                try:
                    if wda:
                        with urlopen(f"http://127.0.0.1:{port}/status", timeout=2) as response:
                            if json.load(response)["value"]["ready"] is not True:
                                raise ValueError("WDA not ready")
                    else:
                        with socket.create_connection(("127.0.0.1", port), timeout=1):
                            pass
                    break
                except (OSError, KeyError, ValueError):
                    time.sleep(1)
            else:
                raise RuntimeError(f"{name} did not start\n" + log.read_text(errors="replace")[-3500:])
            yield
        finally:
            if process.poll() is None:
                with contextlib.suppress(ProcessLookupError):
                    os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    with contextlib.suppress(ProcessLookupError):
                        os.killpg(process.pid, signal.SIGKILL)
                    process.wait()


def new_device():
    devices = json.loads(simctl("list", "devices", "available", "-j"))["devices"]
    runtimes = json.loads(simctl("list", "runtimes", "-j"))["runtimes"]
    for runtime in sorted(runtimes, key=lambda v: tuple(map(int,v["version"].split("."))), reverse=True):
        identifier = runtime["identifier"]
        if ".iOS-" not in identifier or not runtime.get("isAvailable"):
            continue
        phones = [d["deviceTypeIdentifier"] for d in devices.get(identifier, [])
                  if ".iPhone-" in d.get("deviceTypeIdentifier", "")]
        if not phones:
            phones = [d["identifier"] for d in runtime.get("supportedDeviceTypes", [])
                      if ".iPhone-" in d["identifier"]]
        if not phones:
            types = json.loads(simctl("list", "devicetypes", "-j"))["devicetypes"]
            phones = [d["identifier"] for d in reversed(types) if ".iPhone-" in d["identifier"]
                      and d.get("minRuntimeVersion", 0) <= runtime.get("versionInt", 0xffffffff)
                      <= d.get("maxRuntimeVersion", 0xffffffff)]
        if phones:
            print("Creating disposable simulator", identifier, phones[0], flush=True)
            return simctl("create", f"Hemium-{os.getpid()}", phones[0], identifier)
    raise RuntimeError("No available iPhone simulator runtime. Check xcrun simctl list -j")


def run(scratch):
    binary = scratch / "hemium"
    prefix = scratch / "ref"
    project = prefix / "node_modules/appium-webdriveragent/WebDriverAgent.xcodeproj"
    udid = new_device()
    report = []
    try:
        simctl("bootstatus", udid, "-b", timeout=240)
        simctl("install", udid, str(scratch / "Fixture.app"))
        port = free_port()
        command = ["xcodebuild", "-project", str(project), "-scheme", "WebDriverAgentRunner",
                   "-destination", "id=" + udid, "-derivedDataPath", str(scratch / "derived"),
                   "-parallel-testing-enabled", "NO", "-jobs", "2", f"USE_PORT={port}", "test"]
        with service("WDA", command, scratch / "xcode.log", port, 420, wda=True):
            targets = ("hemium", "services", "upstream", "external") if binary.is_file() else ("upstream",)
            for target in targets:
                try:
                    if target == "hemium":
                        with running(binary, "--ios-wda-port", str(port), "--ios-simulator", udid,
                                     "--ios-apps", json.dumps({"org.hemium.fixture": str(scratch / "Fixture.app")})) as listener:
                            Batch(listener, target, report).suite(udid)
                    elif target == "services":
                        aux = free_port()
                        host = ["node", "tools/ios-services.mjs", str(prefix), str(aux), udid, str(port)]
                        with service("Device services", host, scratch / "services.log", aux, 45):
                            with running(binary, "--ios-wda-port", str(port), "--ios-simulator", udid,
                                         "--ios-services-port", str(aux), "--ios-apps",
                                         json.dumps({"org.hemium.fixture": str(scratch / "Fixture.app")})) as listener:
                                Batch(listener, target, report).suite(udid)
                    else:
                        listener = free_port()
                        host = ["node", "tools/driver-host.mjs", str(prefix), "appium-xcuitest-driver", str(listener)]
                        with service("XCUITest", host, scratch / "driver.log", listener, 45):
                            if target == "upstream":
                                Batch(listener, target, report).suite(udid, port)
                            else:
                                mapping = json.dumps({"XCUITest": listener})
                                with running(binary, "--driver-ports", mapping) as proxy:
                                    Batch(proxy, target, report).suite(udid, port)
                except Exception as exc:
                    report.append(dict(driver=target, case="startup", status="fail", error=str(exc)))
                    print(json.dumps(report[-1]), flush=True)
    finally:
        try:
            simctl("shutdown", udid)
        finally:
            simctl("delete", udid)
    groups = {}
    for row in report:
        groups.setdefault(row["case"], {})[row["driver"]] = row
    failures = []
    for name, pair in groups.items():
        expected = set(targets)
        if name.startswith("services/"):
            expected.discard("hemium")
        if set(pair) != expected or any(row["status"] != "pass" for row in pair.values()):
            failures.append(name)
        elif name != "inspect" and any(row["result"] != pair["upstream"]["result"] for row in pair.values()):
            failures.append(name)
            print("Different results", json.dumps(pair))
    print("Review groups", json.dumps(failures), flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    if not __debug__ or sys.platform != "darwin":
        sys.exit("Run via bash tools/ios-batch.sh on macOS with assertions enabled")
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    sys.exit(run(Path(sys.argv[1]).resolve()))

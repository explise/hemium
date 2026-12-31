"""Check the operator CLI with isolated npm prefixes. All installs stay offline."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


# A deterministic offline npm stand-in. It creates only the driver tree
# requested by this test, plus the pinned host metadata and an npm .bin link.
OFFLINE_NPM = r"""#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys

args = sys.argv[1:]
prefix = Path.cwd()
assert prefix.parent == Path(os.environ["HEMIUM_TEST_PARENT"])
assert prefix.name in {"managed", "managed.hemium-stage"}
assert args[:3] == ["install", "--prefix", str(prefix)]
assert "--offline" in args and "--ignore-scripts" in args
assert "--global=false" in args and "--workspaces=false" in args
assert args[-4:-1] == ["appium@4.2.0", "@appium/base-driver@11.1.0", "@appium/http-server@1.1.0"]
mode = os.environ.get("HEMIUM_TEST_MODE", "")
if mode == "fail":
    raise SystemExit(17)
if mode == "concurrent":
    (prefix.parent / "managed" / "note.txt").write_text("preserve", encoding="utf-8")
modules = prefix / "node_modules"
for spec in args[-4:]:
    name, version = spec.rsplit("@", 1)
    if version.startswith("^"):
        version = "1.3.0"
    package = {"name": name, "version": version}
    directory = modules / name
    directory.mkdir(parents=True)
    if name == "@sample/driver":
        package["appium"] = {
            "driverName": "different" if mode == "rename" else "demo",
            "automationName": "Sample", "platformNames": ["Android"], "mainClass": "Demo",
        }
        package["peerDependencies"] = {"appium": "^99" if mode == "incompatible" else "^4"}
        (directory / "tool.js").write_text("// empty", encoding="utf-8")
        (modules / ".bin").mkdir()
        (modules / ".bin" / "tool").symlink_to("../@sample/driver/tool.js")
    (directory / "package.json").write_text(json.dumps(package), encoding="utf-8")
(prefix / "package-lock.json").write_text("{}", encoding="utf-8")
"""


def lifecycle(run, root):
    commands = root / "bin"
    commands.mkdir()
    npm = commands / "npm"
    npm.write_text(OFFLINE_NPM, encoding="utf-8")
    npm.chmod(0o700)
    prefix = root / "managed"
    stage = root / "managed.hemium-stage"
    package = "@sample/driver"

    def driver(*args, destination=prefix, mode="", ok=True):
        offline = () if args[0] in {"list", "doctor"} else ("--offline",)
        return run(*args, "--prefix", destination, *offline, ok=ok,
                   PATH=str(commands) + os.pathsep + os.environ["PATH"],
                   HEMIUM_TEST_PARENT=str(root), HEMIUM_TEST_MODE=mode)

    def install():
        return driver("install", "--source=npm", package + "@1.2.3")["drivers"]["demo"]

    def current():
        return driver("list")[0]["version"]

    assert install()["version"] == "1.2.3"
    before = prefix.stat().st_ino
    receipt = prefix / ".hemium-driver.json"
    marker = receipt.read_bytes()
    plan = driver("update", "demo", "--dry-run")
    assert plan["dryRun"] and plan["args"][-1] == package + "@^1.2.3"
    assert plan["args"][2] == str(stage) and "--offline" in plan["args"]
    assert driver("uninstall", "demo", "--dry-run")["dryRun"]
    assert prefix.stat().st_ino == before and receipt.read_bytes() == marker and not stage.exists()

    for op in ("update", "uninstall"):
        driver(op, "wrong", ok=False)
    driver("update", "demo@1.0.0", ok=False)
    driver("uninstall", "demo@1.2.3", ok=False)
    legacy = root / "legacy"
    legacy.mkdir(mode=0o700)
    (legacy / "package.json").write_bytes((prefix / "package.json").read_bytes())
    driver("uninstall", "demo", destination=legacy, ok=False)
    (legacy / receipt.name).write_bytes(marker)
    driver("update", "demo", destination=legacy, ok=False)
    assert (legacy / receipt.name).read_bytes() == marker

    alias = root / "alias"
    alias.symlink_to(prefix, target_is_directory=True)
    driver("uninstall", "demo", destination=alias, ok=False)
    parent_alias = root / "parent-alias"
    parent_alias.symlink_to(root, target_is_directory=True)
    driver("uninstall", "demo", destination=parent_alias / "managed", ok=False)
    parent_alias.unlink()
    stage.symlink_to(legacy, target_is_directory=True)
    driver("update", "demo", ok=False)
    driver("uninstall", "demo", ok=False)
    assert stage.is_symlink() and alias.is_symlink() and (legacy / receipt.name).read_bytes() == marker
    stage.unlink()
    note = prefix / "note.txt"
    note.write_text("preserve", encoding="utf-8")
    driver("uninstall", "demo", ok=False)
    assert note.read_text(encoding="utf-8") == "preserve"
    note.unlink()

    for mode in ("fail", "incompatible", "rename", "concurrent"):
        error = driver("update", "demo", mode=mode, ok=False)
        if mode == "concurrent":
            assert "Restored" in error and note.read_text(encoding="utf-8") == "preserve", error
            note.unlink()
        assert prefix.stat().st_ino == before and receipt.read_bytes() == marker and not stage.exists(), error
        assert current() == "1.2.3"

    updated = driver("update", "demo")["drivers"]["demo"]
    assert updated["version"] == "1.3.0"
    assert Path(updated["installPath"]) == prefix / "node_modules" / package
    assert current() == "1.3.0" and prefix.stat().st_ino != before and not stage.exists()
    assert driver("doctor", "demo")["ok"]
    assert driver("update", package + "@2.0.0")["drivers"]["demo"]["version"] == "2.0.0"
    assert driver("uninstall", package)["uninstalled"] == "demo"
    assert not prefix.exists() and not stage.exists() and (legacy / receipt.name).read_bytes() == marker

    install()
    modified = prefix / "node_modules" / package / "tool.js"
    modified.write_text("// local", encoding="utf-8")
    driver("uninstall", "demo", ok=False)
    driver("update", "demo", ok=False)
    assert modified.read_text(encoding="utf-8") == "// local"
    modified.unlink()
    modified.symlink_to(legacy / receipt.name)
    driver("uninstall", "demo", ok=False)
    assert modified.is_symlink() and (legacy / receipt.name).read_bytes() == marker
    print("Offline driver update, rollback, uninstall and ownership checks passed")


def check(binary, cached):
    def run(*args, ok=True, **env):
        result = subprocess.run(
            [binary, "driver", *args],
            env={**os.environ, "npm_config_update_notifier": "false", "npm_config_offline": "true",
                 "npm_config_logs_dir": str(root / "logs"), **env},
            capture_output=True, text=True, timeout=120, check=False,
        )
        assert (result.returncode == 0) == ok, (args, result.stdout, result.stderr)
        if ok:
            return json.loads(result.stdout)
        assert result.returncode == 1 and "hemium:" in result.stderr, result.stderr
        return result.stderr

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp).resolve()
        target = root / "new driver"
        install = ("install", "uiautomator2@10.13.4", "--prefix", target, "--offline")
        preview = run(*install, "--dry-run")
        assert preview["program"] == "npm" and preview["dryRun"]
        assert preview["args"][:3] == ["install", "--prefix", str(target)]
        assert "--ignore-scripts" in preview["args"] and "--offline" in preview["args"]
        assert preview["args"][-1] == "appium-uiautomator2-driver@10.13.4"
        assert not target.exists()
        run("install", "--prefix", target, "--source=local", ".", ok=False)
        assert not target.exists()
        lifecycle(run, root)
        if shutil.which("npm"):
            # An empty cache must not leave a partially initialized directory.
            failure = run(*install, ok=False, npm_config_cache=str(root / "empty-cache"))
            assert "npm install exited" in failure and not target.exists(), failure
            target.mkdir()
            marker = target / "package.json"
            marker.write_text('{"name":"keep"}', encoding="utf-8")
            assert "new driver prefix" in run(*install, ok=False)
            assert list(target.iterdir()) == [marker] and json.loads(marker.read_text()) == {"name": "keep"}
        if cached:
            dest = root / "fake host"
            result = run("install", "--source=npm", "@appium/fake-driver@7.1.1",
                         "--prefix", dest, "--offline")
            item = result["drivers"]["fake"]
            assert item["version"] == "7.1.1" and item["automationName"] == "Fake"
            assert Path(item["installPath"]) == dest / "node_modules" / "@appium" / "fake-driver"
            assert (dest / "package-lock.json").is_file()
            assert run("list", "--prefix", dest)[0]["pkgName"] == item["pkgName"]
            assert run("doctor", "fake", "--prefix", dest)["ok"]
            assert not run("doctor", "missing", "--prefix", dest)["ok"]
            refreshed = run("update", "fake@7.1.1", "--prefix", dest, "--offline")
            assert refreshed["drivers"]["fake"]["installPath"] == item["installPath"]
            assert run("list", "--prefix", dest)[0]["version"] == "7.1.1"
            assert run("uninstall", "fake", "--prefix", dest)["uninstalled"] == "fake"
            assert not dest.exists() and not Path(str(dest) + ".hemium-stage").exists()
            print("Offline installation, refresh and removal of the published Fake driver passed")
    print("Driver installation preview and directory checks passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--cached", action="store_true", help="install the pinned Fake driver from npm's cache")
    opts = parser.parse_args()
    check(opts.binary.resolve(strict=True), opts.cached)

"""Check the operator CLI with isolated npm prefixes. All installs stay offline."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


def check(binary, cached):
    def run(*args, ok=True, **env):
        result = subprocess.run(
            [binary, "driver", *args],
            env={**os.environ, "npm_config_update_notifier": "false", **env},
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
            print("Offline installation and inspection of the published Fake driver passed")
    print("Driver installation preview and directory checks passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--cached", action="store_true", help="install the pinned Fake driver from npm's cache")
    opts = parser.parse_args()
    check(opts.binary.resolve(strict=True), opts.cached)

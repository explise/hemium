"""Exercise the compiled server over loopback with Python's standard library."""

import contextlib
import http.client
import json
from pathlib import Path
import socket
import subprocess
import sys
import time

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"


@contextlib.contextmanager
def running(binary, *flags):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen([str(binary), "--port", str(port), *flags])
    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError(f"server exited with {process.returncode}")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.03)
        else:
            raise RuntimeError("server startup timed out")
        yield port
    finally:
        if process.poll() is None:
            process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def call(port, method, path, body=None, *, status=200, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, json.dumps(body) if body is not None else None,
                     {"Content-Type": "application/json", **(headers or {})})
        res = conn.getresponse()
        raw = res.read()
        assert res.status == status, (method, path, res.status, raw[:500])
        assert res.getheader("Content-Type", "").startswith("application/json")
        return json.loads(raw)["value"]
    finally:
        conn.close()


def smoke(binary):
    with running(binary, "--base-path", "/wd/hub", "--use-plugins", "fake,storage") as port:
        def request(method, path, *args, **kwargs):
            return call(port, method, "/wd/hub" + path, *args, **kwargs)

        assert request("GET", "/status")["ready"]
        call(port, "GET", "/status", status=404)
        request("POST", "/session", {}, status=400)
        caps = {"capabilities": {"alwaysMatch": {"platformName": "Fake", "appium:automationName": "Fake"}}}
        headers = {"X-Idempotency-Key": "create-1"}
        first = request("POST", "/session", caps, headers=headers)
        assert first == request("POST", "/session", caps, headers=headers)
        other = request("POST", "/session", caps)
        assert first["sessionId"] != other["sessionId"]
        base = "/session/" + first["sessionId"]
        peer = "/session/" + other["sessionId"]
        query = {"using": "id", "value": "input"}
        el = request("POST", base + "/element", query)[ELEMENT]
        target = base + "/element/" + el
        request("POST", target + "/click", {})
        request("POST", target + "/value", {"text": "Hello β & <world>"})
        assert request("GET", target + "/text") == "Hello β & <world>"
        assert request("GET", peer + "/element/" + request("POST", peer + "/element", query)[ELEMENT] + "/text") == ""
        request("POST", target + "/clear", {})
        assert request("GET", target + "/text") == ""
        request("POST", base + "/timeouts", {"implicit": 100})
        assert request("GET", base + "/timeouts")["implicit"] == 100
        request("POST", base + "/appium/settings", {"settings": {"demo": True}})
        assert request("GET", base + "/appium/settings") == {"demo": True}
        request("POST", base + "/fake_data", {"data": [1, 2]})
        assert request("GET", base + "/fake_data") == [1, 2]
        assert request("GET", base + "/appium/commands")["rest"]["base"]["/status"]["GET"]["command"] == "getStatus"
        assert request("POST", base + "/appium/events", {})["commands"]
        request("DELETE", base)
        request("GET", base + "/source", status=404)
        request("DELETE", peer)
        print("WebDriver smoke passed")


if __name__ == "__main__":
    smoke(Path(sys.argv[1] if len(sys.argv) > 1 else "./hemium").resolve())

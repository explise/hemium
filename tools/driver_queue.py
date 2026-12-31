"""Exercise WebDriver scheduling without depending on a platform SDK."""
from contextlib import ExitStack
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading

from smoke import call, running


def check(binary):
    started = threading.Event()
    release = threading.Event()
    expired = threading.Event()
    deleting = threading.Event()
    finish_delete = threading.Event()
    history = []

    class Endpoint(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def dispatch(self):
            incoming = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            history.append((self.command, self.path))
            if self.path == "/session":
                sid = "remote-" + str(history.count(("POST", "/session")))
                value = {"sessionId": sid, "capabilities": {"platformName": "Fixture"}}
            elif self.command == "DELETE" and self.path == "/session/remote-1":
                deleting.set()
                if not finish_delete.wait(10):
                    expired.set()
                value = None
            elif self.path.endswith("/element"):
                assert json.loads(incoming)["value"] == "wait"
                started.set()
                if not release.wait(10):
                    expired.set()
                value = {"element-6066-11e4-a52e-4f735466cecf": "done"}
            else:
                value = self.path
            body = json.dumps({"value": value}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        do_POST = do_GET = do_DELETE = dispatch

    with ThreadingHTTPServer(("127.0.0.1", 0), Endpoint) as driver:
        thread = threading.Thread(target=driver.serve_forever, kwargs={"poll_interval": 0.05})
        thread.start()
        try:
            port_map = json.dumps({"Fixture": driver.server_port})
            prefix = "/wd/hub"
            env = {**os.environ, "BLOOD_THREADS": "2"}
            with running(binary, "--base-path", prefix, "--driver-ports", port_map,
                         "--allow-insecure", "*:session_discovery", env=env) as port, ExitStack() as stack:
                def create():
                    caps = {"platformName": "Fixture", "appium:automationName": "Fixture"}
                    result = call(port, "POST", prefix + "/session", {"capabilities": {"alwaysMatch": caps}})
                    return prefix + "/session/" + result["sessionId"]

                def start(method, path, body=None):
                    client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                    stack.callback(client.close)
                    headers = {"Content-Type": "application/json", "X-Idempotency-Key": "command-retry"}
                    client.request(method, path, json.dumps(body) if body else None, headers)
                    return client

                def receive(client):
                    reply = client.getresponse()
                    assert reply.status == 200, (reply.status, reply.read()[:300])
                    return json.loads(reply.read())["value"]

                first, second = create(), create()
                body = {"using": "id", "value": "wait"}
                try:
                    slow = start("POST", first + "/element", body)
                    assert started.wait(3), history
                    retry = start("POST", first + "/element", body)
                    later = start("GET", first + "/url?order=2")
                    assert call(port, "GET", prefix + "/status")["ready"]
                    assert call(port, "GET", second + "/title") == "/session/remote-2/title"
                    assert ("GET", "/session/remote-1/url?order=2") not in history, history
                    assert not expired.is_set(), "The fast request waited for the slow one"
                finally:
                    release.set()
                assert receive(slow) == receive(retry) == {"element-6066-11e4-a52e-4f735466cecf": "done"}
                assert receive(later) == "/session/remote-1/url?order=2"
                assert history.count(("POST", "/session/remote-1/element")) == 1, history
                try:
                    teardown = start("DELETE", first)
                    assert deleting.wait(3), history
                    sessions = call(port, "GET", prefix + "/appium/sessions")
                    assert [s["id"] for s in sessions] == [second.rsplit("/", 1)[1]]
                    for method, path in [("GET", first + "/source"), ("DELETE", first)]:
                        result = call(port, method, path, status=404)
                        assert result["error"] == "invalid session id"
                    assert not expired.is_set(), "Requests waited for a session already being deleted"
                finally:
                    finish_delete.set()
                assert receive(teardown) is None
                call(port, "DELETE", second)
        finally:
            release.set()
            finish_delete.set()
            driver.shutdown()
            thread.join()
    assert history.count(("DELETE", "/session/remote-1")) == 1
    assert history.count(("DELETE", "/session/remote-2")) == 1
    print("WebDriver scheduling passed for independent sessions, queued commands, retries and pending deletion")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve())

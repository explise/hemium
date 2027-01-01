"""Exercise the compiled server over loopback with Python's standard library."""

import base64
import contextlib
import gzip
import hashlib
import http.client
import http.server
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
import zlib

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"


@contextlib.contextmanager
def running(binary, *flags, output=None, env=None, startup_seconds=3):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen([str(binary), "--port", str(port), "--log-level", "silent", *flags],
                               stdout=output, stderr=output, env=env)
    try:
        deadline = time.monotonic() + startup_seconds
        while time.monotonic() < deadline:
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


def call(port, method, path, body=None, *, status=200, headers=None, tls=None):
    conn = (http.client.HTTPSConnection("127.0.0.1", port, timeout=5, context=tls)
            if tls else http.client.HTTPConnection("127.0.0.1", port, timeout=5))
    try:
        payload = json.dumps(body) if body is not None and not isinstance(body, bytes) else body
        conn.request(method, path, payload,
                     {"Content-Type": "application/json", **(headers or {})})
        res = conn.getresponse()
        raw = res.read()
        assert res.status == status, (method, path, res.status, raw[:500])
        assert res.getheader("Content-Type", "").startswith("application/json")
        return json.loads(raw)["value"]
    finally:
        conn.close()


@contextlib.contextmanager
def websocket(port, path, *, tls=None):
    """Minimal RFC 6455 client, with frame boundaries exposed for the checks."""
    with contextlib.ExitStack() as stack:
        sock = stack.enter_context(socket.create_connection(("127.0.0.1", port), timeout=4))
        if tls:
            sock = stack.enter_context(tls.wrap_socket(sock, server_hostname="127.0.0.1"))
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        sock.sendall((
            f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
            f"Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        ).encode("ascii"))
        with sock.makefile("rb") as reader:
            status = reader.readline()
            assert b" 101 " in status, status
            headers = http.client.parse_headers(reader)
            nonce = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")
            assert headers["Sec-WebSocket-Accept"] == base64.b64encode(hashlib.sha1(nonce).digest()).decode()

            def send(data, opcode=1, final=True):
                mask = os.urandom(4)
                size = len(data)
                length = bytes([128 + size]) if size < 126 else b"\xfe" + size.to_bytes(2, "big")
                masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
                sock.sendall(bytes([opcode | (128 if final else 0)]) + length + mask + masked)

            def receive(expected=1, *, raw=False):
                header = reader.read(2)
                assert len(header) == 2 and header[0] == 128 | expected, header
                size = header[1]
                assert size < 128
                if size in (126, 127):
                    size = int.from_bytes(reader.read(2 if size == 126 else 8), "big")
                data = reader.read(size)
                assert len(data) == size
                return json.loads(data) if expected == 1 and not raw else data

            def command(seq, method, params=None, **extra):
                raw = {"id": seq, "method": method, "params": params or {}, **extra}
                send(json.dumps(raw).encode())
                result = receive()
                assert result["id"] == seq and result["type"] == "success", result
                if "channel" in extra:
                    assert result["channel"] == extra["channel"]
                return result["result"]

            yield send, receive, command


def check_bidi(port, first, caps):
    endpoint = "/wd/hub/bidi/" + first["sessionId"]
    assert first["capabilities"]["webSocketUrl"] == f"ws://127.0.0.1:{port}{endpoint}"
    with websocket(port, endpoint) as (send, receive, command):
        send(b'{"id":0,"method":', final=False)
        send(b"ping", opcode=9)
        send(b'"session.status","params":{}}', opcode=0)
        assert receive(10) == b"ping"
        assert receive()["result"]["ready"]
        send(b"malformed")
        assert receive()["error"] == "invalid argument"
        assert command(1, "appium:fake.doSomeMath", {"num1": 2, "num2": 3}) == 11
        topic = "appium:fake.pluginThingRetrieved"
        sub = command(2, "session.subscribe", {"events": [topic]}, channel="A")["subscription"]
        value = {"entry": "unicode β / " * 18}
        command(3, "appium:fake.setPluginThing", {"thing": value})
        assert command(4, "appium:fake.getPluginThing") == value
        event = receive()
        assert event["type"] == "event" and event["method"] == topic and event["channel"] == "A"
        command(5, "session.unsubscribe", {"subscriptions": [sub]}, channel="A")
        assert command(6, "appium:fake.getPluginThing") == value
        assert command(7, "session.status")["ready"]
        with websocket(port, endpoint) as (_, watch, subscribe):
            subscribe(20, "session.subscribe", {"events": ["browsingContext.contextCreated"]}, channel="observer")
            tab = command(21, "browsingContext.create", {"type": "tab"})["context"]
            notice = watch()
            assert notice["channel"] == "observer" and notice["method"] == "browsingContext.contextCreated"
            assert notice["params"]["context"] == tab
            url = "https://example.test/page"
            assert command(22, "browsingContext.navigate", {"context": tab, "url": url})["url"] == url
            assert call(port, "GET", "/wd/hub/session/" + first["sessionId"] + "/url") == url
            command(23, "browsingContext.close", {"context": tab})
            assert all(item["context"] != tab for item in command(24, "browsingContext.getTree")["contexts"])
        send(b"\x03\xe8", opcode=8)
        assert receive(8) == b"\x03\xe8"
    with websocket(port, "/wd/hub/bidi") as (_, receive, command):
        created = command(8, "session.new", caps)
        assert created["sessionId"] != first["sessionId"]
        command(9, "session.end")
        assert receive(8) == b"\x03\xe8"
        call(port, "GET", "/wd/hub/session/" + created["sessionId"] + "/source", status=404)
    print("WebDriver BiDi smoke passed")


def check_storage(port):
    prefix = "/wd/hub/appium/storage"
    data = b"\x00a\xff" + bytes(range(256)) * 3
    options = {"name": "example.apk", "sha1": hashlib.sha1(data).hexdigest()}
    prepared = call(port, "POST", prefix + "/add", options)
    paths = prepared["ws"]
    assert prepared["ttlMs"] == 300_000
    assert call(port, "POST", prefix + "/add", options) == prepared
    with websocket(port, paths["events"]) as (_, status, _):
        with websocket(port, paths["stream"]) as (send, closed, _):
            send(data[:19], opcode=2)
            send(data[19:], opcode=2)
            assert status()["value"] == {"success": True, **options}
            assert closed(8) == b"\x03\xe8"
    items = call(port, "GET", prefix + "/list")
    assert len(items) == 1 and items[0]["size"] == len(data)
    item = call(port, "POST", prefix + "/read", {"name": "example.apk"})
    assert base64.b64decode(item["data"]) == data
    assert call(port, "POST", prefix + "/delete", {"name": "example.apk"})
    assert call(port, "GET", prefix + "/list") == []
    print("Storage WebSocket smoke passed")


def driver_socket(handler):
    """Tiny downstream RFC 6455 server. Reply out of order, then emit an event."""
    handler.connection.settimeout(4)
    key = handler.headers["Sec-WebSocket-Key"]
    nonce = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")
    handler.protocol_version = "HTTP/1.1"
    handler.send_response_only(101, "Switching Protocols")
    handler.send_header("Upgrade", "websocket")
    handler.send_header("Connection", "Upgrade")
    handler.send_header("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1(nonce).digest()).decode())
    handler.end_headers()

    def receive():
        opcode, size = handler.rfile.read(2)
        assert opcode == 0x81 and size & 128
        size &= 127
        if size in (126, 127):
            size = int.from_bytes(handler.rfile.read(2 if size == 126 else 8), "big")
        assert size < 1024
        mask = handler.rfile.read(4)
        return json.loads(bytes(c ^ mask[i % 4] for i, c in enumerate(handler.rfile.read(size))))

    def send(message):
        data = json.dumps(message, separators=(",", ":")).encode()
        assert len(data) < 126
        handler.wfile.write(bytes([0x81, len(data)]) + data)

    first = receive()
    if first["method"] == "session.subscribe":
        assert first["params"] == {"events": ["log.entryAdded"]} and first["channel"] == "both"
        send({"type": "success", "id": first["id"], "result": {"subscription": "remote-id"}})
        send({"type": "event", "method": "log.entryAdded", "channel": "both", "params": {"text": "driver"}})
        end = receive()
        assert end["method"] == "session.unsubscribe" and end["params"] == {"subscriptions": ["remote-id"]}
        send({"type": "success", "id": end["id"], "result": {}})
        handler.wfile.write(b"\x88\x02\x03\xe8")
        return
    requests = [first, receive()]
    assert [item["method"] for item in requests] == ["script.getRealms", "browsingContext.getTree"]
    for item in reversed(requests):
        send({"type": "success", "id": item["id"], "channel": item["channel"], "result": item["params"]})
    send({"type": "event", "method": "log.entryAdded", "params": {"text": "downstream"}})
    handler.wfile.write(b"\x88\x02\x03\xe8")


def check_driver_socket(port, endpoint, caps=None):
    with websocket(port, endpoint) as (send, receive, command):
        if caps:
            created = command(1, "session.new", {"capabilities": {"alwaysMatch": caps}})
            assert created["sessionId"] != "remote-1"
        for seq, method in [(10, "script.getRealms"), (11, "browsingContext.getTree")]:
            send(json.dumps({"id": seq, "method": method, "params": {"key": seq}, "channel": f"ch{seq}"}).encode())
        for seq in [11, 10]:
            assert receive() == {"type": "success", "id": seq, "channel": f"ch{seq}", "result": {"key": seq}}
        assert receive() == {"type": "event", "method": "log.entryAdded", "params": {"text": "downstream"}}
        assert receive(8) == b"\x03\xe8"
    if caps:
        call(port, "DELETE", "/session/" + created["sessionId"])


def check_mixed_socket(binary, driver_port):
    with running(binary, "--driver-port", str(driver_port), "--use-plugins", "fake") as port:
        caps = {"platformName": "Android", "appium:automationName": "UiAutomator2", "webSocketUrl": True}
        session = call(port, "POST", "/session", {"capabilities": {"alwaysMatch": caps}})
        sid = session["sessionId"]
        with websocket(port, "/bidi/" + sid) as (_, receive, command):
            method = "appium:fake.pluginThingRetrieved"
            result = command(8, "session.subscribe", {"events": [method, "log.entryAdded"]}, channel="both")
            assert result["subscription"] and result["subscription"] != "remote-id"
            assert receive() == {"type": "event", "method": "log.entryAdded", "channel": "both",
                                 "params": {"text": "driver"}}
            command(9, "appium:fake.setPluginThing", {"thing": "local"})
            assert command(10, "appium:fake.getPluginThing") == "local"
            assert receive() == {"type": "event", "method": method, "channel": "both", "params": {}}
            command(11, "session.unsubscribe", {"subscriptions": [result["subscription"]]}, channel="both")
            assert receive(8) == b"\x03\xe8"
        call(port, "DELETE", "/session/" + sid)
    print("Mixed driver and plugin subscriptions smoke passed")


def check_backend(binary):
    """Act as a separate WebDriver and inspect the actual downstream wire protocol."""
    seen = []
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    white = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC"
    frame_ready = threading.Event()
    frame_ready.set()
    awaiting_frame = threading.Event()
    source = "<hierarchy index='0'><android.widget.Button text='OK' resource-id='demo:id/ok'/></hierarchy>"

    class Driver(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def respond(self):
            if self.path == "/socket/remote-1?v=1":
                return driver_socket(self)
            size = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(size)) if size else None
            seen.append((self.command, self.path, payload))
            responses = {
                ("POST", "/session"): {"sessionId": "remote-1", "capabilities": {
                    "platformName": "Android",
                    "webSocketUrl": f"ws://127.0.0.1:{self.server.server_port}/socket/remote-1?v=1"}},
                ("GET", "/session/remote-1/title"): "Driver title",
                ("GET", "/session/remote-1/source"): source,
                ("GET", "/session/remote-1/screenshot"): png if frame_ready.is_set() else white,
                ("POST", "/session/remote-1/timeouts"): None,
                ("GET", "/session/remote-1/window/rect"): {"width": 1, "height": 1},
                ("GET", "/session/remote-1/element/button-1/rect"): {"x": 0, "y": 0, "width": 1, "height": 1},
                ("GET", "/session/remote-1/appium/settings"): {},
                ("POST", "/session/remote-1/actions"): None,
                ("GET", "/session/remote-1/appium/context"): "NATIVE_APP",
                ("POST", "/session/remote-1/element"): {ELEMENT: "button-1"},
                ("POST", "/session/remote-1/custom/echo"): payload,
                ("GET", "/session/remote-1/custom/list?q=a%2Fb&n=2"): ["a/b", 2],
                ("DELETE", "/session/remote-1"): None,
            }
            key = (self.command, self.path)
            value = responses.get(key, {"error": "no such element", "message": "gone", "stacktrace": ""})
            raw = json.dumps({"value": value}).encode()
            self.send_response(200 if key in responses else 404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            if key == ("GET", "/session/remote-1/screenshot") and value == white:
                awaiting_frame.set()

        do_GET = do_POST = do_DELETE = respond

    with http.server.HTTPServer(("127.0.0.1", 0), Driver) as upstream:
        thread = threading.Thread(target=upstream.serve_forever, kwargs={"poll_interval": 0.05})
        thread.start()
        try:
            with running(binary, "--driver-ports", json.dumps({"UiAutomator2": upstream.server_port}),
                         "--default-capabilities", '{"noReset":true}', "--allow-insecure", "*:session_discovery",
                         "--use-plugins", "universal-xml,relaxed-caps,images") as port:
                caps = {"platformName": "Android", "automationName": "UiAutomator2", "demo:flag": 5}
                session = call(port, "POST", "/session", {"capabilities": {"alwaysMatch": {**caps, "webSocketUrl": True}}})
                sid = session["sessionId"]
                assert sid != "remote-1" and sid
                sent = seen[0][2]["capabilities"]["alwaysMatch"]
                assert sent == {"platformName": "Android", "appium:automationName": "UiAutomator2",
                                "demo:flag": 5, "appium:noReset": True, "webSocketUrl": True}, sent
                assert session["capabilities"]["webSocketUrl"] == f"ws://127.0.0.1:{port}/bidi/{sid}"
                check_driver_socket(port, "/bidi/" + sid)
                base = "/session/" + sid
                assert call(port, "GET", "/appium/sessions")[0]["id"] == sid
                assert call(port, "GET", base + "/title") == "Driver title"
                assert "<Button" in call(port, "GET", base + "/source")
                query = {"using": "xpath", "value": "//Button"}
                assert call(port, "POST", base + "/element", query)[ELEMENT] == "button-1"
                assert seen[-1][2] == {"using": "xpath", "value": "/*[1]/*[1]"}, seen[-1]
                missing = {"using": "xpath", "value": "//Missing"}
                assert call(port, "POST", base + "/elements", missing) == []
                assert call(port, "POST", base + "/element", missing, status=404)["error"] == "no such element"
                assert seen[-1][:2] == ("GET", "/session/remote-1/source")
                template = {"using": "-image", "value": png}
                found = call(port, "POST", base + "/element/button-1/element", template)
                assert found[ELEMENT].startswith("appium-image-element-")
                image_path = base + "/element/" + found[ELEMENT]
                rect = {"x": 0, "y": 0, "width": 1, "height": 1}
                assert call(port, "GET", image_path + "/rect") == rect
                assert call(port, "POST", image_path + "/click", {}) is None
                action = seen[-1]
                assert action[:2] == ("POST", "/session/remote-1/actions")
                steps = action[2]["actions"][0]["actions"]
                assert steps[0] == {"type": "pointerMove", "duration": 0, "x": 0.5, "y": 0.5}
                assert [step["type"] for step in steps[1:]] == ["pointerDown", "pause", "pointerUp"]
                steps = [{"type": "pointerMove", "origin": found, "x": 2, "y": 3}]
                actions = {"actions": [{"type": "pointer", "id": "finger", "actions": steps}]}
                call(port, "POST", base + "/actions", actions)
                assert seen[-1][2]["actions"][0]["actions"] == [{"type": "pointerMove", "x": 2.5, "y": 3.5}]
                compare = {"mode": "getSimilarity", "firstImage": png, "secondImage": png}
                assert call(port, "POST", base + "/appium/compare_images", compare)["score"] == 1
                assert not any("appium-image-element-" in str(row) for row in seen)
                print("Downstream image search and actions smoke passed")
                # Neither request can complete until a different connection
                # answers /status. Duplicate keys must return the same handle.
                call(port, "POST", base + "/timeouts", {"implicit": 1500})
                frame_ready.clear()
                headers = {"Content-Type": "application/json", "X-Idempotency-Key": "waiting"}
                with contextlib.ExitStack() as stack:
                    clients = [stack.enter_context(contextlib.closing(
                        http.client.HTTPConnection("127.0.0.1", port, timeout=4))) for _ in range(2)]
                    for client in clients:
                        client.request("POST", base + "/element", json.dumps(template), headers)
                    assert awaiting_frame.wait(2), "driver never received the first image search"
                    assert call(port, "GET", "/status")["ready"]
                    frame_ready.set()
                    handles = []
                    for client in clients:
                        result = client.getresponse()
                        data = json.loads(result.read())["value"]
                        assert result.status == 200, data
                        handles.append(data[ELEMENT])
                assert handles[0] == handles[1] and handles[0] != found[ELEMENT]
                again = call(port, "POST", base + "/element", template, headers=headers)
                assert again[ELEMENT] == handles[0]
                print("Nonblocking image wait and idempotent retry smoke passed")
                change = {"script": "universalXml: setEnabled", "args": [{"enabled": False}]}
                call(port, "POST", base + "/execute/sync", change)
                assert call(port, "GET", base + "/source") == source
                assert call(port, "POST", base + "/custom/echo", {"a": 2}) == {"a": 2}
                assert call(port, "GET", base + "/custom/list?q=a%2Fb&n=2") == ["a/b", 2]
                error = call(port, "GET", base + "/element/lost/text", status=404)
                assert error["error"] == "no such element" and error["message"] == "gone"
                call(port, "DELETE", base)
                assert seen[-1][:2] == ("DELETE", "/session/remote-1")
                assert not call(port, "GET", "/appium/sessions")
                check_driver_socket(port, "/bidi", caps)
                assert not call(port, "GET", "/appium/sessions")
                print("Downstream BiDi smoke passed")
                active = call(port, "POST", "/session", {"capabilities": {"alwaysMatch": caps}})
                assert active["sessionId"] and seen[-1][:2] == ("POST", "/session")
            assert seen[-1][:2] == ("DELETE", "/session/remote-1"), "shutdown did not release the driver"
            print("Graceful downstream session shutdown smoke passed")
            check_mixed_socket(binary, upstream.server_port)
        finally:
            upstream.shutdown()
            thread.join(timeout=3)
            assert not thread.is_alive()
    print("Downstream WebDriver smoke passed")


def check_configuration(binary):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        config = root / "server.yaml"
        config.write_text("server:\n  base-path: /test\n  log-format: json\n", encoding="utf-8")
        caps = root / "caps.json"
        caps.write_text(json.dumps({"platformName": "Fake", "appium:options": {"automationName": "Fake"}}))
        features = root / "features.csv"
        features.write_bytes(b"*:session_discovery\r\n*:cors\r\n")
        archive = root / "archive.zip"
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            bundle.writestr("__MACOSX/empty.xml", "<skip/>")
            bundle.writestr("folder/app.xml", '<app><MockInputField id="from-zip"/></app>')
        fixture = root / "second.xml"
        fixture.write_text('<app><MockButton id="from-xml"/></app>')
        catalog = root / "fixtures.json"
        catalog.write_text(json.dumps({"first": str(archive), "second": str(fixture)}))
        request_log = root / "hemium.log"
        request_log.write_text('{"message":"existing"}\n')
        args = ["--log", str(request_log), "-c", str(config), "-dc", str(caps), "--allow-insecure", str(features),
                "--fixtures", str(catalog), "--log-level", "debug"]
        merged = json.loads(subprocess.check_output([str(binary), *args, "--show-config"], timeout=5))
        assert merged["allowInsecure"] == ["*:session_discovery", "*:cors"] and merged["basePath"] == "/test"
        assert merged["logFormat"] == "json" and merged["fixtures"]["first"] == str(archive)
        with tempfile.TemporaryFile() as log:
            with running(binary, *args, output=log) as port:
                with contextlib.closing(http.client.HTTPConnection("127.0.0.1", port, timeout=4)) as client:
                    client.request("OPTIONS", "/test/session", headers={"Origin": "https://example.com"})
                    response = client.getresponse()
                    assert response.status == 200 and response.getheader("Access-Control-Allow-Origin") == "*"
                    assert "POST" in response.getheader("Access-Control-Allow-Methods")
                    response.read()
                sessions = []
                for name, element_id in (("first", "from-zip"), ("second", "from-xml")):
                    body = {"capabilities": {"alwaysMatch": {"appium:app": name}}}
                    created = call(port, "POST", "/test/session", body)
                    sid = created["sessionId"]
                    sessions.append(sid)
                    response = call(port, "POST", f"/test/session/{sid}/element",
                                    {"using": "id", "value": element_id})
                    assert response[ELEMENT]
                unknown = {"capabilities": {"alwaysMatch": {"appium:app": "unknown"}}}
                call(port, "POST", "/test/session", unknown, status=400)
                assert {row["id"] for row in call(port, "GET", "/test/appium/sessions")} == set(sessions)
                for sid in sessions:
                    call(port, "DELETE", f"/test/session/{sid}")
            log.seek(0)
            records = [json.loads(line) for line in log if line.strip()]
            assert records[0]["level"] == "info" and "Hemium" in records[0]["message"]
            assert any("createSession" in row["message"] for row in records)
            assert all("from-zip" not in row["message"] for row in records)
        saved = [json.loads(line) for line in request_log.read_text().splitlines()]
        assert saved[0] == {"message": "existing"} and saved[1:] == records
        broken = root / "invalid.zip"
        broken.write_bytes(b"invalid")
        result = subprocess.run([str(binary), "--fixture", str(broken)], capture_output=True, timeout=5)
        assert result.returncode != 0 and b"Cannot load XML fixture" in result.stderr
    print("Configuration, logging and fixtures smoke passed")


def smoke(binary):
    info = json.loads(subprocess.check_output([str(binary), "--show-build-info"], timeout=5))
    assert info["appium"]["version"] == "4.2.0"
    plan = json.loads(subprocess.check_output(
        [str(binary), "setup", "desktop", "--platform=linux", "--dry-run"], timeout=5))
    assert plan["dryRun"] and plan["actions"][0] == {"action": "install", "kind": "driver", "name": "linux"}
    check_configuration(binary)
    with running(binary, "--base-path", "/wd/hub", "--use-plugins", "fake,storage,images",
                 "--bidi-heartbeat-interval", "1", "--driver-fake-silly-web-server-port=1234",
                 "--plugin-fake-host", "example") as port:
        def request(method, path, *args, **kwargs):
            return call(port, method, "/wd/hub" + path, *args, **kwargs)

        status = request("GET", "/status")
        assert status["ready"] and status["build"] == info
        with contextlib.closing(http.client.HTTPConnection("127.0.0.1", port, timeout=4)) as client:
            client.request("GET", "/wd/hub/fake")
            reply = client.getresponse()
            assert reply.getheader("x-fake-plugin-pre-server") == "true"
            assert json.loads(reply.read()) == {"fake": "fakeResponse"}
        with contextlib.closing(http.client.HTTPConnection("127.0.0.1", port, timeout=4)) as client:
            client.request("HEAD", "/wd/hub/session/missing/url")
            head = client.getresponse()
            assert head.status == 405 and head.read() == b"" and head.getheader("Allow") == "GET, POST"
            client.request("GET", "/wd/hub/fakedriver")
            assert json.load(client.getresponse()) == {"fakedriver": "fakeResponse"}
        call(port, "GET", "/status", status=404)
        request("POST", "/session", {}, status=400)
        caps = {"capabilities": {"alwaysMatch": {"platformName": "Fake", "appium:automationName": "Fake", "webSocketUrl": True}}}
        for encoding, compress in (("gzip", gzip.compress), ("deflate", zlib.compress)):
            encoded = compress(json.dumps(caps).encode())
            compressed = request("POST", "/session", encoded, headers={"Content-Encoding": encoding})
            request("DELETE", "/session/" + compressed["sessionId"])
        request("POST", "/session", b"invalid", headers={"Content-Encoding": "gzip"}, status=400)
        request("POST", "/session", b"invalid", headers={"Content-Encoding": "other"}, status=415)
        headers = {"X-Idempotency-Key": "create-1"}
        first = request("POST", "/session", caps, headers=headers)
        assert first == request("POST", "/session", caps, headers=headers)
        check_bidi(port, first, caps)
        check_storage(port)
        idle_caps = {**caps["capabilities"]["alwaysMatch"], "appium:newCommandTimeout": 1}
        idle = request("POST", "/session", {"capabilities": {"alwaysMatch": idle_caps}})
        with websocket(port, "/wd/hub/bidi") as (send, receive, command):
            assert receive(9) == b""
            send(b"", opcode=10)
            assert command(1, "session.status")["ready"]
        request("GET", "/session/" + idle["sessionId"] + "/source", status=404)
        other = request("POST", "/session", caps)
        assert first["sessionId"] != other["sessionId"]
        base = "/session/" + first["sessionId"]
        peer = "/session/" + other["sessionId"]
        assert request("GET", base + "/fakedriverargs") == {
            "sillyWebServerPort": 1234}
        assert request("GET", base + "/fakepluginargs") == {"host": "example"}
        png = request("GET", base + "/screenshot")
        assert base64.b64decode(png).startswith(b"\x89PNG")
        image = request("POST", base + "/element", {"using": "-image", "value": png})
        assert image[ELEMENT].startswith("appium-image-element-")
        image_path = base + "/element/" + image[ELEMENT]
        assert request("GET", image_path + "/rect") == {"x": 0, "y": 0, "width": 1, "height": 1}
        assert request("GET", image_path + "/screenshot").startswith("iVBOR")
        compare = {"mode": "getSimilarity", "firstImage": png, "secondImage": png}
        assert request("POST", base + "/appium/compare_images", compare)["score"] == 1
        request("POST", base + "/element", {"using": "-image", "value": "bad"}, status=400)
        query = {"using": "id", "value": "input"}
        found = request("POST", base + "/element", query)
        assert found["fake"] is True
        assert request("GET", base + "/window") == "<<1>>"
        assert request("GET", base + "/source").startswith("<Fake>")
        script = {"script": "fake: plugMeIn", "args": [{"socket": "USB"}]}
        assert request("POST", base + "/execute/sync", script) == "Plugged in to USB"
        el = found[ELEMENT]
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
        commands = request("GET", base + "/appium/commands")
        assert commands["rest"]["base"]["/status"]["GET"]["command"] == "getStatus"
        assert "ImageElementPlugin" in commands["rest"]["plugins"]
        assert "getPluginThing" in commands["bidi"]["plugins"]["FakePlugin"]["appium:fake"]
        assert "fake: plugMeIn" in request("GET", base + "/appium/extensions")["rest"]["plugins"]["FakePlugin"]
        assert request("POST", base + "/appium/events", {})["commands"]
        request("DELETE", base)
        request("GET", base + "/source", status=404)
        request("DELETE", peer)
        print("WebDriver smoke passed")
    check_backend(binary)


if __name__ == "__main__":
    smoke(Path(sys.argv[1] if len(sys.argv) > 1 else "./hemium").resolve())

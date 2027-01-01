"""Linux/macOS loopback checks. The WDA peer here is a test double."""
import base64
import contextlib
import json
import sys
import re
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from ios_client import Batch, BUNDLE, ELEMENT
from smoke import running, call

UDID = "12345678-1234-1234-1234-123456789ABC"
SESSION = "/session/wda-42"
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="


class Peer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def request_handler(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        self.server.history.append((self.command, self.path, body))
        status, value = 200, None
        if self.path == "/session" and self.server.service:
            value = {"sessionId": "svc", "capabilities": {"platformName": "iOS", "hemium:wdaId": "wda-42"}}
        elif self.server.service and self.path.startswith("/session/svc"):
            value = body.get("script")
        elif self.path == "/session":
            value = {"sessionId": "wda-42", "capabilities": {"platformName": "iOS"}}
        elif self.path == SESSION + "/appium/settings" and self.server.fail_settings:
            value = {"error": "invalid argument", "message": "settings rejected"}
            status = 400
        elif self.path == SESSION + "/element":
            if body.get("value") in ("missing", "XCUIElementTypeKeyboard"):
                status = 404
                value = {"error": "no such element", "message": "No match"}
            else:
                value = {ELEMENT: "button"}
        elif self.path == SESSION + "/wda/device/info":
            value = {"userInterfaceStyle": "light"}
        elif self.path == SESSION + "/wda/screen":
            value = {"scale": 2, "screenSize": {"width": 320, "height": 600}, "statusBarSize": {"height": self.server.top}}
        elif self.path == SESSION + "/wda/screens":
            value = [{"displayId": 1, "isMain": True, "scale": 2, "bounds": {"width": 640, "height": 1200}}]
        elif self.path == SESSION + "/element/button/rect":
            value = {"x": 1, "y": 2, "width": 3, "height": 4}
        elif self.path == SESSION + "/screenshot":
            value = PNG
        elif self.path == SESSION + "/wda/getPasteboard":
            value = base64.b64encode("Hello".encode()).decode()
        elif not (self.path == SESSION or self.path.startswith(SESSION + "/") or
                  self.path in ("/wda/device/appearance", "/wda/homescreen")):
            status, value = 404, {"error": "invalid session id", "message": self.path}
        data = json.dumps({"value": value}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_DELETE = request_handler


@contextlib.contextmanager
def peer(service=False):
    with HTTPServer(("127.0.0.1", 0), Peer) as server:
        server.service = service
        server.history, server.fail_settings, server.top = [], False, 20
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def check_routes(client, wda, prefix):
    """Exercise each WDA-backed extension and match verbs and paths to FBRoute."""
    directory = prefix / "node_modules/appium-webdriveragent/WebDriverAgentLib/Commands"
    routes = set()
    for source in directory.glob("*.m"):
        for method, path, mode in re.findall(r'FBRoute (GET|POST|DELETE):@"([^"]*)"\](\.withoutSession)?', source.read_text()):
            if path != "/*":
                routes.add((method, path, bool(mode)))
    assert len(routes) > 80, "WDA reference source missing or changed"
    text = (Path(__file__).resolve().parents[1] / "src/ios_registry.blood").read_text()
    scripts, groups, _ = [json.loads(raw) for raw in text.split('"""')[1::2]]
    sample = dict(action="accept", angle=45, bundleId=BUNDLE, content="YQ==", delta=1, direction="up",
                  duration=1, durationSeconds=1, elementId="button", fromX=10, fromY=12, holdDuration=1,
                  keys=["a"], latitude=12, longitude=24, name="home", order="next", page=1, pressDuration=1,
                  rotation=1, scale=2, service="camera", style="dark", text="Hello", toX=100, toY=120,
                  url="https://example.org", usage=2, velocity=3, x=1, y=2)
    wda.top = 0
    tested = set()
    for script, spec in scripts.items():
        name = script.removeprefix("mobile: ")
        if groups[name].startswith("mac-"):
            continue
        if groups[name] in ("simulator", "catalog") and name not in ("getPasteboard", "setPasteboard"):
            continue
        args = {key:sample[key] for key in spec.get("params", {}).get("required", [])}
        if name == "scroll":
            args["direction"] = "up"
        if name == "dragFromToWithVelocity":
            args.update(fromElementId="button", toElementId="other")
        if name in ("doubleTap", "touchAndHold", "forcePress"):
            args["elementId"] = "button"
        before = len(wda.history)
        client.mobile(name, **args)
        assert len(wda.history) > before, name
        tested.add(name)
    client.post("/actions", {"actions": [{"type":"pointer","id":"p", "parameters":{"pointerType":"mouse"},
                "actions":[{"type":"pause","duration":0},{"type":"pointerDown","button":0}]}]})
    sequence = wda.history[-1][2]["actions"][0]
    assert sequence["parameters"] == {"pointerType":"touch"} and len(sequence["actions"]) == 1
    for method, target, _ in wda.history:
        path = target.split("?")[0]
        standalone = not path.startswith(SESSION)
        path = path.removeprefix(SESSION)
        if path == "/session":
            continue
        path = re.sub(r"/(element|pickerwheel)/(button|0)(?=/)", r"/\1/:uuid", path)
        assert (method, path, standalone) in routes, (method, target, path, standalone)
    print(f"{len(tested)} mobile commands sent to a test double with routes checked against WDA source")


def check_services(binary):
    text = (Path(__file__).resolve().parents[1] / "src/ios_registry.blood").read_text()
    scripts, groups, _ = [json.loads(raw) for raw in text.split('"""')[1::2]]
    with peer() as wda, peer(True) as svc, running(binary, "--ios-wda-port", str(wda.server_port),
            "--ios-services-port", str(svc.server_port), "--ios-simulator", UDID,
            "--ios-apps", json.dumps({BUNDLE: "/test/Fixture.app"})) as port:
        client = Batch(port, "service", [])
        client.start(UDID)
        try:
            assert svc.history[0][2]["capabilities"]["alwaysMatch"]["hemium:wdaPort"] == wda.server_port
            assert client.inspect()["scripts"] == 122
            client.mobile("tap", x=1, y=2)
            assert wda.history[-1][1].startswith(SESSION + "/")
            sample = dict(preferences={}, payload="YQ==", content="YQ==", bundleId=BUNDLE, service="camera")
            tested = 0
            for name, group in groups.items():
                if not group.startswith("mac-"):
                    continue
                spec = scripts["mobile: " + name]
                args = {key: sample.get(key, "test") for key in spec.get("params", {}).get("required", [])}
                if name == "pushNotification":
                    args["payload"] = {"aps": {}}
                assert client.mobile(name, **args) == "hemium: " + name, name
                assert svc.history[-1][1:] == ("/session/svc/execute/sync", {"script": "hemium: "+name,"args":[args]})
                tested += 1
            assert tested == 51
            for verb, route, args, name in [
                ("POST", "/element/button/submit", {}, "submit"),
                ("POST", "/appium/device/shake", {}, "shake"),
                ("POST", "/appium/start_recording_screen", {"options":{"timeLimit":10}}, "startScreenRecording"),
                ("POST", "/appium/stop_recording_screen", {}, "stopScreenRecording"),
                ("POST", "/appium/simulator/toggle_touch_id_enrollment", {"enabled": False}, "enrollBiometric"),
                ("POST", "/appium/app/strings", {}, "getAppStrings"),
                ("GET", "/log/types", None, "getLogTypes"),
                ("POST", "/log", {"type":"syslog"}, "getLog"),
            ]:
                assert client.call(verb,route,args) == "hemium: " + name, route
            client.post("/context", {"name":"WEBVIEW_1"})
            client.get("/source")
            assert svc.history[-1][1] == "/session/svc/source"
            client.post("/context", {"name":"NATIVE_APP"})
            client.get("/source")
            assert wda.history[-1][1].startswith(SESSION + "/source")
        finally:
            client.call("DELETE","")
        assert svc.history[-1][:2] == ("DELETE", "/session/svc")
        print("51 macOS commands and eight HTTP routes reached the service double, session IDs and contexts isolated")


def check(binary):
    check_services(binary)
    with peer() as wda, running(binary, "--ios-wda-port", str(wda.server_port), "--ios-simulator", UDID) as port:
        client = Batch(port, "contract", [])
        assert client.start(UDID) == "iOS" and client.session != SESSION
        cap = wda.history[0][2]["capabilities"]["firstMatch"][0]
        assert cap["bundleId"] == BUNDLE and cap["forceAppLaunch"] and cap["shouldTerminateApp"]
        assert wda.history[1][1:] == (SESSION + "/appium/settings", {"settings": {"screenshotQuality": 0}})
        assert client.inspect()["scripts"] == 68
        print("WDA session negotiation, settings and Inspector verified")
        creation = {"capabilities": {"alwaysMatch": {"platformName": "iOS", "appium:automationName": "XCUITest"}}}
        call(port, "POST", "/session", creation, status=500)
        assert len(wda.history) == 2
        move = {"type": "pointerMove", "x": 12, "y": 15, "duration": 20}
        client.post("/actions", {"actions": [{"type": "pointer", "id": "finger",
                    "actions": [{"type": "pause", "duration": 0}, move]}]})
        assert wda.history[-1][:2] == ("POST", SESSION + "/actions")
        pointer = wda.history[-1][2]["actions"][0]
        assert pointer["parameters"] == {"pointerType": "touch"} and pointer["actions"] == [move]
        client.post("/timeouts", {"implicit": 110})
        assert client.get("/timeouts")["implicit"] == 110
        client.call("POST", "/element", {"using": "id", "value": "missing"}, status=404)
        assert len(wda.history) >= 4
        assert client.find("-ios predicate string", "name == 'Save'") == "button"
        assert wda.history[-1][2]["using"] == "predicate string"
        client.find("-ios class chain", "**/XCUIElementTypeButton")
        assert wda.history[-1][2]["using"] == "class chain"
        assert client.get("/element/button/size") == {"width": 3, "height": 4}
        assert client.get("/element/button/location") == {"x": 1, "y": 2}
        assert client.get("/contexts") == ["NATIVE_APP"]
        assert client.mobile("isKeyboardShown") is False
        print("Locator aliases, retries, keyboard, contexts and geometry verified")
        for name, args, target, expected in [
            ("tap", dict(elementId="button", x=5, y=3), "/wda/element/button/tap", dict(x=5,y=3)),
            ("pressButton", dict(name="home",durationSeconds=2), "/wda/pressButton", dict(name="home",duration=2)),
            ("alert", dict(action="accept",buttonLabel="OK"), "/alert/accept", dict(name="OK")),
            ("keys", dict(keys=["a"]), "/wda/element/0/keyboardInput", dict(keys=["a"])),
            ("launchApp", dict(bundleId=BUNDLE), "/wda/apps/launch", dict(bundleId=BUNDLE)),
            ("resetPermission", dict(service="camera"), "/wda/resetAppAuth", dict(resource=6)),
            ("expectNotification", dict(name="done"), "/wda/expectNotification", dict(name="done", timeout=60,type="plain")),
        ]:
            client.mobile(name, **args)
            assert wda.history[-1] == ("POST", SESSION + target, expected), wda.history[-1]
        assert client.mobile("viewportRect") == {"left": 0, "top": 40, "width": 640, "height": 1160}
        assert client.mobile("getAppearance") == {"style": "light"}
        assert client.mobile("getPasteboard") == "Hello"
        assert client.mobile("listDisplays")[0]["metrics"]["heightPixels"] == 1200
        client.mobile("source", format="xml", excludedAttributes="visible,label")
        assert wda.history[-1][1] == SESSION + "/source?format=xml&scope=AppiumAUT&excluded_attributes=visible%2Clabel"
        print("Gesture, input, app, alert, display and device payloads verified")
        if len(sys.argv) > 2:
            check_routes(client, wda, Path(sys.argv[2]))
        count = len(wda.history)
        for script, args, status in [("tap", [{}], 400), ("tap", [1], 400), ("shell", [{}], 405),
                                     ("simctl", [{"command":"spawn","args":["sh"]}],400)]:
            client.call("POST", "/execute/sync", {"script":"mobile: " + script,"args":args}, status)
        assert len(wda.history) == count
        client.call("DELETE", "")
        assert wda.history[-1][:2] == ("DELETE", SESSION)
        wda.fail_settings = True
        creation["capabilities"]["alwaysMatch"]["appium:settings[screenshotQuality]"] = 0
        call(port, "POST", "/session", creation, status=400)
        assert wda.history[-2][1] == SESSION + "/appium/settings" and wda.history[-1][:2] == ("DELETE",SESSION)
        print("Invalid commands, exclusive access, session teardown and failed setup rollback verified")

    with peer() as wda, running(binary, "--ios-wda-port", str(wda.server_port), "--ios-simulator", UDID,
                                "--ios-apps", json.dumps({BUNDLE: "/test/Fixture.app"})) as port:
        client = Batch(port, "catalog", [])
        client.start(UDID)
        try:
            assert client.inspect()["scripts"] == 71
            count = len(wda.history)
            for name, args in [("installApp", {"app": "/test/Fixture.app"}),
                               ("removeApp", {"bundleId": "org.other"}),
                               ("setPermission", {"bundleId": BUNDLE, "access": {"unknown": "yes"}})]:
                client.call("POST", "/execute/sync", {"script": "mobile: " + name, "args": [args]}, 400)
            assert len(wda.history) == count
            print("Catalog restrictions and touch action conversion verified")
        finally:
            client.call("DELETE", "")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Enable assertions")
    check(Path(sys.argv[1]).resolve())

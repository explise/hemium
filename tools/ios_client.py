"""Run independent iOS checks against Hemium or the pinned Appium driver."""
import argparse
import base64
import http.client
import json
import traceback
from pathlib import Path
import sys
import time

from smoke import ELEMENT, running

BUNDLE = "org.hemium.fixture"


class Batch:
    def __init__(self, port, name, report):
        self.port = port
        self.name = name
        self.report = report
        self.session = ""
        self.last = ""

    def call(self, method, path, body=None, status=200):
        self.last = f"{method} {path}"
        if path == "/execute/sync" and body:
            self.last += " " + body.get("script", "")
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=90)
        try:
            conn.request(method, self.session + path, None if body is None else json.dumps(body),
                         {"Content-Type": "application/json"})
            response = conn.getresponse()
            raw = response.read()
            value = json.loads(raw)["value"]
            if response.status != status:
                raise AssertionError(f"{response.status} expected {status} {str(value)[:500]}")
            return value
        finally:
            conn.close()

    def run(self, group, test):
        before = time.monotonic()
        result = {"driver": self.name, "case": group}
        try:
            result["result"] = test()
            result["status"] = "pass"
        except Exception as error:
            frame = traceback.extract_tb(error.__traceback__)[-1]
            result.update(status="fail", request=self.last, error=f"{type(error).__name__} {error}",
                          source=Path(frame.filename).name, line=frame.lineno, statement=frame.line)
        result["ms"] = round(1000 * (time.monotonic() - before))
        self.report.append(result)
        print(json.dumps(result, ensure_ascii=False), flush=True)
        return result["status"] == "pass"

    def get(self, path):
        return self.call("GET", path)

    def post(self, path, body=None):
        return self.call("POST", path, {} if body is None else body)

    def mobile(self, action, /, **args):
        self.last = "mobile: " + action
        return self.post("/execute/sync", {"script": self.last, "args": [args]})

    def find(self, strategy, selector):
        return self.post("/element", {"using": strategy, "value": selector})[ELEMENT]

    def element(self, name):
        return "/element/" + self.find("accessibility id", "fixture." + name)

    def start(self, udid, wda=None):
        caps = {"platformName": "iOS", "appium:automationName": "XCUITest", "appium:udid": udid,
                "appium:bundleId": BUNDLE, "appium:noReset": True, "appium:forceAppLaunch": True,
                "appium:shouldTerminateApp": True, "appium:settings[screenshotQuality]": 0}
        if wda:
            caps["appium:webDriverAgentUrl"] = f"http://127.0.0.1:{wda}"
        session = self.post("/session", {"capabilities": {"alwaysMatch": caps}})
        self.session = "/session/" + session["sessionId"]
        self.metadata = session["capabilities"].get("hemium:driverMetadata")
        return session["capabilities"].get("platformName")

    def inspect(self):
        if self.name == "upstream" and self.metadata:
            scripts = self.metadata["executeMethodMap"]
            assert "mobile: tap" in scripts and "mobile: deviceInfo" in scripts
            return {"scripts": len(scripts), "paths": len(self.metadata["newMethodMap"])}
        scripts = self.get("/appium/extensions")["rest"]["driver"]
        routes = self.get("/appium/commands")["rest"]["driver"]
        assert "mobile: tap" in scripts and "mobile: deviceInfo" in scripts
        return {"scripts": len(scripts), "routes": sum(map(len, routes.values()))}

    def selectors(self):
        self.post("/timeouts", {"implicit": 2000})
        assert self.get("/timeouts")["implicit"] == 2000
        for strategy, value in [
            ("accessibility id", "fixture.submit"), ("class name", "XCUIElementTypeButton"),
            ("-ios predicate string", "name == 'fixture.submit'"),
            ("-ios class chain", "**/XCUIElementTypeButton[`name == 'fixture.submit'`]"),
            ("xpath", "//XCUIElementTypeButton[@name='fixture.submit']"),
        ]:
            assert self.find(strategy, value)
        return 5

    def form(self):
        text = self.element("textfield")
        self.post(text + "/click")
        self.post(text + "/clear")
        self.post(text + "/value", {"text": "Hemium"})
        assert self.get(text + "/attribute/value") == "Hemium"
        button = self.element("submit")
        assert self.get(button + "/enabled") and self.get(button + "/displayed")
        assert self.get(button + "/rect")["width"] > 0
        self.post(button + "/click")
        try:
            assert "Fixture Alert" in self.get("/alert/text")
            assert "OK" in self.mobile("alert", action="getButtons")
            self.mobile("alert", action="accept", buttonLabel="OK")
        finally:
            try:
                self.post("/alert/dismiss")
            except AssertionError:
                pass
        actual = self.get(self.element("status") + "/text")
        assert actual == "submitted: Hemium", actual
        return actual

    def gestures(self):
        button = self.element("submit")
        rect = self.get(button + "/rect")
        self.mobile("tap", x=rect["x"] + rect["width"] / 2, y=rect["y"] + rect["height"] / 2)
        self.post("/alert/dismiss")
        assert self.get(self.element("status") + "/text") == "cancelled"
        self.mobile("swipe", direction="up", elementId=self.element("scroll").split("/")[-1])
        return "tap, dismiss, swipe"

    def display(self):
        assert self.get("/window/rect")["width"] > 0
        rect = self.mobile("viewportRect")
        assert rect["height"] > 0
        assert self.mobile("deviceScreenInfo")["scale"] > 0
        assert self.mobile("listDisplays")[0]["metrics"]["widthPixels"] > 0
        return rect

    def capture(self):
        for data in [self.get("/screenshot"), self.get(self.element("submit") + "/screenshot"),
                     self.mobile("viewportScreenshot")]:
            assert base64.b64decode(data).startswith(b"\x89PNG")
        return "PNG"

    def source(self):
        for xml in [self.get("/source"), self.mobile("source", format="xml")]:
            assert "fixture.submit" in xml
        return "fixture.submit"

    def apps(self):
        assert self.mobile("queryAppState", bundleId=BUNDLE) == 4
        assert self.mobile("isAppInstalled", bundleId=BUNDLE)
        assert self.mobile("activeAppInfo")["bundleId"] == BUNDLE
        return BUNDLE

    def device(self):
        assert self.mobile("deviceInfo")
        assert self.mobile("getAppearance")["style"].lower() in ("light", "dark")
        assert self.mobile("isLocked") is False
        return self.get("/orientation")

    def service_files(self):
        folder = "@" + BUNDLE + "/Documents/hemium-review/"
        path = folder + "sample.txt"
        payload = base64.b64encode(b"Hemium file round trip").decode()
        self.mobile("pushFile", remotePath=path, payload=payload)
        try:
            assert self.mobile("pullFile", remotePath=path) == payload
            assert base64.b64decode(self.mobile("pullFolder", remotePath=folder)).startswith(b"PK")
            self.mobile("deleteFile", remotePath=path)
        finally:
            self.mobile("deleteFolder", remotePath=folder)
        return "file and archive"

    def service_biometrics(self):
        original = self.mobile("isBiometricEnrolled")
        try:
            self.mobile("enrollBiometric", isEnabled=True)
            assert self.mobile("isBiometricEnrolled") is True
            self.mobile("sendBiometricMatch", type="faceId", match=False)
        finally:
            self.mobile("enrollBiometric", isEnabled=original)
        return "enrollment and match"

    def service_contexts(self):
        contexts = self.mobile("getContexts", waitForWebviewMs=0)
        assert any(row.get("id") == "NATIVE_APP" for row in contexts), contexts
        return "native context"

    def service_logs(self):
        assert "syslog" in self.get("/log/types")
        self.mobile("startLogsBroadcast")
        try:
            assert isinstance(self.post("/log", {"type":"syslog"}), list)
        finally:
            self.mobile("stopLogsBroadcast")
        return "syslog"

    def service_media(self):
        assert isinstance(self.mobile("getMediaStreamCapabilities")["supported"], bool)
        assert self.mobile("getXCTestScreenRecordingInfo") is None
        return "media capabilities"

    def suite(self, udid, wda=None):
        try:
            if not self.run("session", lambda: self.start(udid, wda)):
                return
            for name in ("inspect", "selectors", "form", "source", "display", "capture", "apps", "device", "gestures"):
                self.run(name, getattr(self, name))
            if self.name != "hemium":
                for name in ("files", "contexts", "logs", "media", "biometrics"):
                    self.run("services/" + name, getattr(self, "service_" + name))
        finally:
            if self.session:
                self.run("quit", lambda: self.call("DELETE", ""))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("binary", type=Path)
    parser.add_argument("udid")
    parser.add_argument("--wda", type=int, default=8100)
    parser.add_argument("--reference", type=int)
    args = parser.parse_args()
    if not __debug__:
        parser.error("Python assertions must be enabled")
    results = []
    if args.reference:
        Batch(args.reference, "upstream", results).suite(args.udid, args.wda)
    else:
        with running(args.binary.resolve(), "--ios-wda-port", str(args.wda), "--ios-simulator", args.udid) as port:
            Batch(port, "hemium", results).suite(args.udid)
    return int(any(row["status"] != "pass" for row in results))


if __name__ == "__main__":
    sys.exit(main())

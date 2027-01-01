"""Optional end-to-end check against a disposable, booted Android emulator.

Use --native for the built-in host or --driver-port for the npm driver host.
The script starts Hemium, exercises Android Settings and ends its own session.
"""
import argparse
import base64
from datetime import datetime
import io
import json
from pathlib import Path
import re
import shutil
import socket
import struct
import subprocess
import time
import zipfile
from xml.etree import ElementTree

from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy
from selenium.common.exceptions import InvalidArgumentException, InvalidSessionIdException, SessionNotCreatedException, WebDriverException
from selenium.webdriver.common.actions import interaction
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.common.actions.pointer_input import PointerInput
from selenium.webdriver.support.ui import WebDriverWait

from smoke import call, running, websocket


class AndroidClient(webdriver.Remote):
    """Record only mobile extensions for which the real server returned success."""
    def __init__(self, *args, **kwargs):
        self.mobile_methods = set()
        self.unavailable = set()
        super().__init__(*args, **kwargs)

    def execute_script(self, script, *args):
        result = super().execute_script(script, *args)
        if script.startswith("mobile: "):
            self.mobile_methods.add(script)
        return result


def exercise_device_status(driver):
    package = "org.hemium.fixture"
    def mobile(name, **kwargs):
        return driver.execute_script("mobile: " + name, kwargs)

    assert mobile("isLocked") is False
    assert isinstance(mobile("isGpsEnabled"), bool)
    radio = mobile("getConnectivity")
    assert set(radio) == {"wifi", "data", "airplaneMode"} and all(isinstance(v, bool) for v in radio.values())
    assert mobile("getConnectivity", services="wifi") == {"wifi": radio["wifi"]}
    assert isinstance(mobile("statusBar", command="getStatusIcons"), str)
    # Use a disposable emulator with a stock on/off/auto night setting.
    original = mobile("getUiMode", mode="night")
    assert original in {"no", "yes", "auto"}, original
    other = "no" if original == "yes" else "yes"
    try:
        mobile("setUiMode", mode="night", value=other)
        assert mobile("getUiMode", mode="night") == other
    finally:
        mobile("setUiMode", mode="night", value=original)
    assert mobile("getUiMode", mode="night") == original
    print("Lock, location and radio state, status icons and night mode round trip verified", flush=True)

    images = mobile("screenshots")
    primary = next(info for info in images.values() if info["isDefault"])
    assert primary["id"] in images
    selected = mobile("screenshots", displayId=primary["id"])
    assert set(selected) == {primary["id"]}
    for frame in (primary, selected[primary["id"]]):
        image = base64.b64decode(frame["payload"], validate=True)
        assert image.startswith(b"\x89PNG\r\n\x1a\n")
        assert struct.unpack(">II", image[16:24]) == struct.unpack(">II", driver.get_screenshot_as_png()[16:24])
    print("Display enumeration and display-specific screenshot dimensions verified", flush=True)

    strings = mobile("getAppStrings")
    assert strings["submit"] == "Submit", strings
    assert mobile("getAppStrings", language="fr")["submit"] == "Envoyer"
    assert mobile("getAppStrings", language="it") == {}
    print("Default, French and absent language resources verified", flush=True)

    kinds = mobile("getPerformanceDataTypes")
    assert set(kinds) == {"cpuinfo", "batteryinfo", "memoryinfo", "networkinfo"}
    memory = mobile("getPerformanceData", packageName=package, dataType="memoryinfo")
    assert int(memory[1][memory[0].index("totalPss")]) > 0
    battery = mobile("getPerformanceData", packageName=package, dataType="batteryinfo")
    assert battery[0] == ["power"] and 0 <= int(battery[1][0]) <= 100
    # A newly launched app can be absent from Android's most recent CPU
    # accounting interval. Check the continuously running Android service.
    cpu = mobile("getPerformanceData", packageName="system_server", dataType="cpuinfo")
    assert cpu[0] == ["user", "kernel"] and len(cpu[1]) == 2 and all(float(n) >= 0 for n in cpu[1])
    network = mobile("getPerformanceData", packageName=package, dataType="networkinfo")
    # An unused emulator may not have any completed network buckets.
    assert network == [] or (network[0][-1] == "bucketDuration" and all(len(row) == 8 for row in network))
    print("App memory, system_server CPU, battery and aggregate network tables verified", flush=True)


def exercise_activities(driver):
    package = "org.hemium.fixture"
    wait = WebDriverWait(driver, 5, poll_frequency=.2)
    driver.execute_script("mobile: deepLink", {
        "package": package, "url": "hemium://receipt?source=check&order=Hemium%2042", "waitForLaunch": True,
    })
    receipt = wait.until(lambda current: current.find_element(AppiumBy.ACCESSIBILITY_ID, "Receipt"))
    assert receipt.text == "Hemium 42", receipt.text
    response = driver.execute_script("mobile: startActivity", {
        "component": package + "/.MainActivity", "wait": True, "stop": True,
    })
    assert "Status: ok" in response, response
    wait.until(lambda current: current.find_element(AppiumBy.ACCESSIBILITY_ID, "Input").is_displayed())
    print("Deep link receipt and explicit native activity start verified", flush=True)


def exercise_reset(driver):
    package = "org.hemium.fixture"
    for method in ["clearApp", "removeApp"]:
        try:
            driver.execute_script("mobile: " + method, {"appId": "org.hemium.unmapped"})
        except InvalidArgumentException:
            pass
        else:
            raise AssertionError("Expected refusal outside the selected test package")
    driver.execute_script("mobile: clearApp", {"appId": package})
    assert driver.query_app_state(package) == 1
    assert driver.execute_script("mobile: isAppInstalled", {"appId": package, "user": "current"})
    driver.remove_app(package, timeout=30000)
    assert not driver.is_app_installed(package) and driver.query_app_state(package) == 0
    driver.install_app("form", timeout=30000, noIncremental=True, allowTestPackages=True, replace=True)
    assert driver.is_app_installed(package)
    driver.activate_app(package)
    assert driver.current_package == package
    print("Catalog-scoped clear, uninstall, reinstall and relaunch verified", flush=True)


def exercise_full_reset(port, args):
    package = "org.hemium.fixture"
    options = UiAutomator2Options().load_capabilities({
        "platformName": "Android", "appium:automationName": "UiAutomator2",
        "appium:udid": args.serial, "appium:app": "form", "appium:fullReset": True,
    })
    with AndroidClient(f"http://127.0.0.1:{port}", options=options) as driver:
        assert driver.current_package == package and driver.is_app_installed(package)
    assert_released(args)
    rows = subprocess.check_output(["adb", "-P", str(args.adb_port), "-s", args.serial, "shell",
                                    "pm", "list", "packages", package], text=True, timeout=5)
    assert "package:" + package not in rows.splitlines(), rows
    print("Full reset launched the named APK and uninstalled it at quit", flush=True)


def exercise_emulator(driver, check, args):
    """Only run on a disposable emulator with Appium Settings installed."""
    pkg = "org.hemium.fixture"
    wait = WebDriverWait(driver, 8, poll_frequency=.25)

    def adb(*command):
        return subprocess.check_output(["adb", "-P", str(args.adb_port), "-s", args.serial, "shell", *command],
                                       text=True, timeout=5)

    def mobile(name, **opts):
        return driver.execute_script("mobile: " + name, opts)

    def legacy(path, **opts):
        return check("/appium/device/" + path, opts)

    def power(level, plugged):
        wait.until(lambda _: round(mobile("batteryInfo")["level"] * 100) == level)
        assert ("AC powered: " + str(plugged).lower()) in adb("dumpsys", "battery")

    initial = mobile("batteryInfo")
    was_plugged = "AC powered: true" in adb("dumpsys", "battery")
    try:
        mobile("powerAc", state="off")
        mobile("powerCapacity", percent=61)
        power(61, False)
        legacy("power_ac", state="on")
        legacy("power_capacity", percent=76)
        power(76, True)
    finally:
        mobile("powerAc", state="on" if was_plugged else "off")
        mobile("powerCapacity", percent=round(initial["level"] * 100))
    print("Battery changes and readback verified", flush=True)

    def sensor():
        return mobile("sensorGet", sensorType="acceleration")

    original = sensor()
    try:
        mobile("sensorSet", sensorType="acceleration", value="0:9.5:1")
        assert sensor() == [0, 9.5, 1]
        mobile("shake", durationMs=600)
        assert sensor() == [0, 9.5, 1]
    finally:
        mobile("sensorSet", sensorType="acceleration", value=":".join(map(str, original)))
    mobile("fingerprint", fingerprintId=17)
    legacy("finger_print", fingerprintId=18)
    print("Sensor readback, shake restoration and virtual finger commands verified", flush=True)

    engine = check("/ime/active_engine")
    engines = check("/ime/available_engines")
    assert engine in engines and check("/ime/activated") is True
    helper = "io.appium.settings/.AppiumIME"
    assert helper in engines, engines
    try:
        check("/ime/activate", {"engine": helper})
        assert check("/ime/active_engine") == helper
        check("/ime/deactivate", {})
    finally:
        check("/ime/activate", {"engine": engine})
    driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Input").click()
    mobile("performEditorAction", action="done")
    content = base64.b64encode(b"Hemium clipboard").decode()
    mobile("setClipboard", content=content, contentType="plaintext", label="fixture")
    assert mobile("getClipboard") == content
    assert legacy("get_clipboard", contentType="plaintext") == content
    assert check("/ime/active_engine") == engine
    print("Input methods, editor action and plaintext clipboard round trip verified", flush=True)

    permission = "android.permission.POST_NOTIFICATIONS"
    assert permission in mobile("getPermissions", type="requested", appPackage=pkg)
    try:
        mobile("changePermissions", permissions=[permission], action="grant", target="pm")
        assert permission in mobile("getPermissions", type="granted")
    finally:
        mobile("changePermissions", permissions=permission, action="revoke")
    assert permission in mobile("getPermissions", type="denied")
    mobile("installMultipleApks", apks=["form"], options={"replace": True})
    driver.activate_app(pkg)
    wait.until(lambda _: driver.current_package == pkg)
    assert check("/log/types") == ["logcat"]
    logs = check("/log", {"type": "logcat"})
    assert logs and all(isinstance(row["timestamp"], int) and row["message"] for row in logs)
    mobile("sendTrimMemory", pkg=pkg, level="RUNNING_LOW")
    mobile("deviceidle", action="whitelistAdd", packages=pkg)
    mobile("deviceidle", action="whitelistRemove", packages=[pkg])
    bluetooth = adb("settings", "get", "global", "bluetooth_on").strip()
    mobile("bluetooth", action="enable" if bluetooth in ("1", "2") else "disable")
    if "feature:android.hardware.nfc" in adb("pm", "list", "features").splitlines():
        enabled = "enabled" in adb("cmd", "nfc", "status").lower()
        mobile("nfc", action="enable" if enabled else "disable")
    else:
        driver.unavailable.add("mobile: nfc")
    print("Test app permissions, install-multiple, logcat and device state commands verified", flush=True)

    mobile("lock")
    wait.until(lambda _: mobile("isLocked"))
    mobile("unlock")
    assert not mobile("isLocked")
    legacy("lock")
    wait.until(lambda _: mobile("isLocked"))
    legacy("unlock")
    assert not mobile("isLocked")
    print("Simple emulator sleep and wake verified", flush=True)

    gps = mobile("isGpsEnabled")
    mobile("toggleGps")
    wait.until(lambda _: mobile("isGpsEnabled") != gps)
    legacy("toggle_location_services")
    wait.until(lambda _: mobile("isGpsEnabled") == gps)
    folder = driver.capabilities["hemium:transferDirectory"]
    path = folder + "/test.bin"
    payload = b"Hemium\0\xff"
    encoded = base64.b64encode(payload).decode()
    mobile("pushFile", remotePath=path, payload=encoded)
    assert mobile("pullFile", remotePath=path) == encoded
    zipped = mobile("pullFolder", remotePath=folder)
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(zipped, validate=True))) as archive:
        assert archive.namelist() == ["test.bin"] and archive.read("test.bin") == payload
    assert mobile("deleteFile", remotePath=path) is True
    assert mobile("deleteFile", remotePath=path) is False
    driver.push_file(path, base64data=encoded)
    assert driver.pull_file(path) == encoded
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(driver.pull_folder(folder), validate=True))) as archive:
        assert archive.read("test.bin") == payload
    assert mobile("deleteFile", remotePath=path) is True
    print("Session file, ZIP folder and deletion verified", flush=True)

    response = mobile("broadcast", action=pkg + ".PROBE", component=pkg + "/.ProbeReceiver",
                      mimeType="text/plain", identifier="check-1",
                      extras=[["i", "count", "42"], ["s", "message", "Hello Android"], ["z", "ready", "true"]])
    assert "result=42" in response, response
    component = pkg + "/.ProbeService"
    assert "Starting service" in mobile("startService", intent=component)
    assert "Service stopped" in mobile("stopService", component=component)
    print("Explicit broadcast, typed extras and service lifecycle verified", flush=True)

    assert check("/appium/start_recording_screen", {"options": {
        "timeLimit": 8, "bitRate": 1500000, "videoSize": "360x640"
    }}) == ""
    try:
        driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Input").click()
        time.sleep(1)
    finally:
        recording = check("/appium/stop_recording_screen", {})
    mp4 = base64.b64decode(recording, validate=True)
    assert mp4[4:8] == b"ftyp" and b"moov" in mp4 and b"mdat" in mp4 and len(mp4) > 1024
    if shutil.which("ffprobe"):
        result = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                 "stream=width,height,codec_name", "-of", "json", "-i", "pipe:0"],
                                input=mp4, capture_output=True, check=True, timeout=8)
        stream = json.loads(result.stdout)["streams"][0]
        assert (stream["width"], stream["height"], stream["codec_name"]) == (360, 640, "h264")
    assert check("/appium/stop_recording_screen", {}) == ""
    print("Screen recording returned an inline MP4 and released the file", flush=True)

    position = {"latitude": 37.31234, "longitude": -122.16123, "altitude": 12}
    mobile("setGeolocation", **position, satellites=8, speed=0)
    mobile("refreshGpsCache", timeoutMs=8000)

    def close_to(fix):
        return all(abs(fix[key] - value) < .0001 for key, value in position.items())

    wait.until(lambda _: close_to(mobile("getGeolocation")))
    position["latitude"] = 37.22
    assert isinstance(check("/location", {"location": position}), dict)
    wait.until(lambda _: close_to(check("/location")))
    print("GPS fixes verified by mobile and legacy readback", flush=True)

    previous = mobile("getConnectivity")
    mask = check("/network_connection")
    try:
        for route, key in [("toggle_wifi", "wifi"), ("toggle_data", "data"), ("toggle_airplane_mode", "airplaneMode")]:
            before = mobile("getConnectivity")[key]
            legacy(route)
            wait.until(lambda _: mobile("getConnectivity")[key] != before)
            legacy(route)
            wait.until(lambda _: mobile("getConnectivity")[key] == before)
    finally:
        mobile("setConnectivity", **previous)
    wait.until(lambda _: mobile("getConnectivity") == previous)
    assert check("/network_connection", {"parameters": {"type": mask}}) == mask
    print("Network mask and reversible Wi-Fi, mobile data, airplane mode and GPS changes verified", flush=True)

    mobile("networkSpeed", speed="lte")
    legacy("network_speed", netspeed="full")
    mobile("gsmSignal", strength=3)
    legacy("gsm_signal", signalStrength=4)
    mobile("gsmVoice", state="roaming")
    legacy("gsm_voice", state="home")
    phone = "5550100"
    mobile("sendSms", phoneNumber=phone, message="Fixture A")
    legacy("send_sms", phoneNumber=phone, message="Fixture B")
    mobile("gsmCall", phoneNumber=phone, action="call")
    legacy("gsm_call", phoneNumber=phone, action="cancel")
    driver.activate_app(pkg)
    wait.until(lambda _: driver.current_package == pkg)
    print("Emulator modem accepted synthetic SMS, call, signal and network commands", flush=True)


def exercise_legacy(port, driver, args):
    """Exercise the extra HTTP routes still advertised for older clients."""
    base = f"/session/{driver.session_id}"
    advertised = call(port, "GET", base + "/appium/commands")["rest"]["driver"]
    seen = set()
    field = driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Input")

    def check(tail, body=None):
        method = "GET" if body is None else "POST"
        path = tail.replace(":elementId", field.id).replace(":windowhandle", "current")
        value = call(port, method, base + path, body)
        seen.add(("/session/:sessionId" + tail, method))
        return value

    assert check("/window/:windowhandle/size") == driver.get_window_size()
    rect = field.rect
    for action in ["location", "location_in_view"]:
        point = check("/element/:elementId/" + action)
        assert point == {"x": rect["x"], "y": rect["y"]}, (point, rect)
    assert check("/element/:elementId/size") == {"width": rect["width"], "height": rect["height"]}
    assert check("/appium/device/current_activity") == driver.current_activity
    assert check("/appium/device/current_package") == driver.current_package
    assert check("/appium/device/system_bars") == driver.execute_script("mobile: getSystemBars")
    assert check("/appium/device/display_density") == driver.capabilities["deviceScreenDensity"]

    field.click()
    field.clear()
    check("/keys", {"value": ["f", "o", "o"]})
    assert field.text == "foo", field.text
    check("/appium/element/:elementId/value", {"text": "2"})
    assert field.text == "foo2", field.text
    check("/appium/element/:elementId/replace_value", {"text": "3"})
    assert field.text == "3", field.text
    for route, code, letter in [("keyevent", 29, "a"), ("press_keycode", 30, "b"), ("long_press_keycode", 31, "c")]:
        field.clear()
        check("/appium/device/" + route, {"keycode": code})
        assert letter in field.text.lower(), (route, field.text)
    field.clear()
    check("/appium/device/open_notifications", {})
    wait = WebDriverWait(driver, 5, poll_frequency=.2)
    wait.until(lambda current: "com.android.systemui" in current.page_source)
    driver.back()
    wait.until(lambda current: current.find_element(AppiumBy.ACCESSIBILITY_ID, "Input").is_displayed())
    assert check("/appium/app/background", {"seconds": .25}) is True
    wait.until(lambda current: current.current_package == "org.hemium.fixture")
    assert check("/appium/device/is_locked", {}) is False
    assert check("/appium/app/strings", {"language": "fr"})["submit"] == "Envoyer"
    assert "batteryinfo" in check("/appium/performanceData/types", {})
    assert check("/appium/getPerformanceData", {
        "packageName":"org.hemium.fixture", "dataType":"batteryinfo", "dataReadTimeout":1,
    })[0] == ["power"]
    check("/appium/device/start_activity", {"appPackage":"org.hemium.fixture", "appActivity":".MainActivity"})
    wait.until(lambda current: current.find_element(AppiumBy.ACCESSIBILITY_ID, "Input").is_displayed())
    exercise_emulator(driver, check, args)
    expected = {(path, method) for path, methods in advertised.items() for method in methods}
    assert seen == expected, (expected - seen, seen - expected)
    print(f"All {len(seen)} advertised additional Android HTTP routes verified", flush=True)


def exercise_scheduled_action(driver):
    name = "fixture-source"
    driver.execute_script("mobile: scheduleAction", {
        "name": name, "times": 1, "intervalMs": 100, "maxHistoryItems": 1,
        "steps": [{"name": "tree", "type": "source", "payload": {"subtype": "xml"}}],
    })
    try:
        def get_history(current):
            history = current.execute_script("mobile: getActionHistory", {"name": name})
            return history if history["repeats"] else None

        history = WebDriverWait(driver, 5, poll_frequency=.2).until(get_history)
        step, = history["stepResults"][0]
        assert step["passed"] and step["name"] == "tree"
        root = ElementTree.fromstring(step["result"])
        assert any(view.get("content-desc") == "Submit" for view in root.iter())
    finally:
        removed = driver.execute_script("mobile: unscheduleAction", {"name": name})
    assert removed == history
    print("Scheduled source capture, recorded XML and unscheduling verified", flush=True)


def exercise_gestures(driver):
    wait = WebDriverWait(driver, 5, poll_frequency=.2)

    def view(name):
        return driver.find_element(AppiumBy.ACCESSIBILITY_ID, name)

    view("Gestures").click()
    view("Keyboard").click()
    wait.until(lambda current: current.is_keyboard_shown())
    driver.hide_keyboard()
    wait.until_not(lambda current: current.is_keyboard_shown())
    print("Soft keyboard shown and dismissed", flush=True)
    pad = view("Touch pad")
    rect = pad.rect
    end_x = rect["x"] + rect["width"] * 4 // 5
    end_y = rect["y"] + rect["height"] // 2
    for action, kwargs, expected in [
        ("doubleClickGesture", {}, "Taps 2"),
        ("dragGesture", {"endX": end_x, "endY": end_y}, "Right"),
        ("swipeGesture", {"direction": "left", "percent": .7}, "Left"),
        ("pinchOpenGesture", {"percent": .75}, "Spread"),
        ("pinchCloseGesture", {"percent": .75}, "Pinch"),
    ]:
        driver.execute_script("mobile: " + action, {"elementId": pad.id, **kwargs})
        wait.until(lambda _: view("Touch pad").text == expected, message=action)
    print("Double tap, drag, swipe and two-finger pinch in both directions verified", flush=True)

    container = view("List")
    first = view("Row 0")
    assert first.is_displayed()
    driver.execute_script("mobile: scroll", {
        "elementId": container.id, "strategy": "accessibility id", "selector": "Row 21",
        "direction": "down", "maxSwipes": 10,
    })
    assert view("Row 21").is_displayed()
    driver.execute_script("mobile: scrollBackTo", {"elementId": container.id, "elementToId": first.id})
    assert view("Row 0").is_displayed()
    can_scroll = driver.execute_script("mobile: scrollGesture", {
        "elementId": container.id, "direction": "down", "percent": 1.1,
    })
    assert can_scroll is True and not driver.find_elements(AppiumBy.ACCESSIBILITY_ID, "Row 0")
    further = driver.execute_script("mobile: flingGesture", {
        "elementId": container.id, "direction": "up", "speed": 8000,
    })
    assert isinstance(further, bool)
    wait.until(lambda _: view("Row 0").is_displayed())
    print("Scroll to row, return to prior element, scroll and fling verified", flush=True)

    driver.execute_script("mobile: resetAccessibilityCache")
    assert view("Row 0").is_displayed()
    driver.execute_script("mobile: openNotifications")

    def system_panel(current):
        tree = ElementTree.fromstring(current.page_source)
        return any(node.get("package") == "com.android.systemui" for node in tree.iter())

    wait.until(system_panel)
    driver.back()
    wait.until(lambda _: view("Touch pad").is_displayed())
    print("Accessibility refresh, opening notifications and Android Back verified", flush=True)


def exercise(driver):
    assert driver.session_id
    assert driver.capabilities["platformName"].lower() == "android"
    print("Android session started", driver.capabilities.get("platformVersion"), flush=True)
    assert driver.current_package == "com.android.settings", driver.current_package
    tree = ElementTree.fromstring(driver.page_source)
    assert tree.tag == "hierarchy" and len(tree) > 0
    labels = driver.find_elements(AppiumBy.CLASS_NAME, "android.widget.TextView")
    label = next(item for item in labels if item.is_displayed() and item.text)
    bounds = label.rect
    assert bounds["width"] > 0 and bounds["height"] > 0
    print("Android Settings source and visible native element verified", flush=True)
    screenshot = driver.get_screenshot_as_png()
    assert screenshot[:8] == b"\x89PNG\r\n\x1a\n"
    width, height = struct.unpack(">II", screenshot[16:24])
    assert width > 0 and height > 0
    print(f"Android screenshot verified ({width}x{height})", flush=True)
    # Use the native driver's own element crop, independently locate it in a
    # fresh screenshot in Blood, then verify both coordinate systems agree.
    template = label.screenshot_as_base64
    assert driver.get_images_similarity(template, template)["score"] == 1
    found = driver.find_element(AppiumBy.IMAGE, template)
    match = found.rect
    assert found.id.startswith("appium-image-element-")
    assert all(abs(match[k] - bounds[k]) <= 2 for k in ("x", "y", "width", "height")), (bounds, match)
    print("Native label and Hemium image locator coordinates agree", flush=True)
    window = driver.get_window_size()
    assert window["width"] > 0 and window["height"] > 0
    can_scroll = driver.execute_script("mobile: scrollGesture", {
        "left": window["width"] // 4, "top": window["height"] // 4,
        "width": window["width"] // 2, "height": window["height"] // 2,
        "direction": "down", "percent": 0.8,
    })
    assert isinstance(can_scroll, bool)
    assert driver.current_package == "com.android.settings"
    print("UiAutomator2 mobile scroll command verified", flush=True)


def exercise_controls(driver):
    """Use different selectors to access the same views and confirm the UI effect."""
    content = driver.find_element(AppiumBy.ID, "android:id/content")
    field = content.find_element(AppiumBy.CLASS_NAME, "android.widget.EditText")
    assert driver.find_element(AppiumBy.CSS_SELECTOR, '[content-desc="Input"]').rect == field.rect
    for by, value in [
        (AppiumBy.ANDROID_PREDICATE, "content-desc == 'Input'"),
        (AppiumBy.ANDROID_CLASS_CHAIN, "**/android.widget.EditText"),
    ]:
        assert driver.find_element(by, value).rect == field.rect
    ui_selector = 'new UiSelector().description("Input")'
    # Keep exercising the legacy protocol string even as the client deprecates its alias.
    assert driver.find_element("-android uiautomator", ui_selector).rect == field.rect
    button = content.find_element(AppiumBy.ACCESSIBILITY_ID, "Submit")
    field.click()
    assert driver.switch_to.active_element.get_attribute("className") == "android.widget.EditText"
    assert isinstance(driver.is_keyboard_shown(), bool)
    driver.press_keycode(29)
    assert field.text.lower() == "a"
    field.clear()
    assert driver.execute_script("mobile: type", {"text": "Touch"})
    actions = ActionBuilder(driver, mouse=PointerInput(interaction.POINTER_TOUCH, "finger"), duration=100)
    actions.pointer_action.move_to(button).pointer_down().pause(.1).pointer_up()
    actions.perform()
    actions.clear_actions()
    assert driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Result").text == "Touch"
    print("CSS, UiSelector, nested elements, keyboard and W3C touch verified", flush=True)
    for action, expected in [("accept", "Accepted"), ("dismiss", "Dismissed"),
                             ("acceptAlert", "Accepted"), ("dismissAlert", "Dismissed")]:
        button = driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Submit")
        driver.execute_script("mobile: longClickGesture", {"elementId": button.id, "duration": 700})
        alert = driver.switch_to.alert
        assert "Submit this form?" in alert.text
        if action.endswith("Alert"):
            driver.execute_script("mobile: " + action)
        else:
            getattr(alert, action)()
        WebDriverWait(driver, 3).until(
            lambda current: current.find_element(AppiumBy.ACCESSIBILITY_ID, "Result").text == expected)
    original = driver.orientation
    other = "LANDSCAPE" if original == "PORTRAIT" else "PORTRAIT"
    try:
        driver.orientation = other
        assert driver.orientation == other
    finally:
        driver.orientation = original
    assert driver.orientation == original
    driver.log_event("fixture", "done")
    history = driver.get_events()
    assert history["fixture:done"] and any(item["cmd"] == "performActions" for item in history["commands"])
    print("Long press, alert acceptance and dismissal, orientation and event history verified", flush=True)


def assert_released(args):
    def adb(*command):
        result = subprocess.run(["adb", "-P", str(args.adb_port), "-s", args.serial, *command],
                                text=True, capture_output=True, timeout=5)
        if result.returncode and not (command[1:2] == ("pidof",) and result.returncode == 1
                                      and not result.stderr.strip()):
            raise RuntimeError(result.stderr or result.stdout or f"adb failed with {result.returncode}")
        return result.stdout.strip()

    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        forwards = adb("forward", "--list").splitlines()
        if (not any(row.split()[:2] == [args.serial, f"tcp:{args.system_port}"] for row in forwards)
                and not adb("shell", "pidof", "io.appium.uiautomator2.server")):
            return
        time.sleep(.15)
    raise AssertionError("An Android runner or port forward survived session teardown")


def exercise_teardown(port, args):
    # Let the timeout and process shutdown own the two DELETEs. Close each
    # client's HTTP pool separately so it cannot perform the cleanup itself.
    address = f"http://127.0.0.1:{port}"
    options = UiAutomator2Options().load_capabilities({
        "platformName": "Android", "appium:automationName": "UiAutomator2",
        "appium:udid": args.serial, "appium:newCommandTimeout": 1,
    })
    idle = webdriver.Remote(address, options=options)
    try:
        assert_released(args)
        try:
            idle.get_window_size()
        except InvalidSessionIdException:
            pass
        else:
            raise AssertionError("The expired session is still valid")
    finally:
        idle.command_executor.close()
    options.set_capability("appium:newCommandTimeout", 0)
    live = webdriver.Remote(address, options=options)
    try:
        assert live.get_window_size()["width"] > 0
    finally:
        live.command_executor.close()


TEST_FEATURES = ",".join("uiautomator2:" + feature for feature in (
    "adb_shell", "emulator_console", "set_stylus_handwriting", "test_messages",
    "test_notifications", "test_projection", "test_camera"))


def exercise_streams(driver, port):
    def mobile(name, **options):
        return driver.execute_script("mobile: " + name, options)

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        screen_port = probe.getsockname()[1]
    mobile("startScreenStreaming", host="127.0.0.1", port=screen_port)
    try:
        with socket.create_connection(("127.0.0.1", screen_port), timeout=5) as stream:
            stream.sendall(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            data = bytearray()
            while len(data) < 2_000_000 and b"\xff\xd9" not in data:
                chunk = stream.recv(65536)
                assert chunk
                data.extend(chunk)
            assert b"multipart" in data and b"\xff\xd8" in data and b"\xff\xd9" in data
    finally:
        mobile("stopScreenStreaming")
    print("Live MJPEG verified", flush=True)
    path = f"/bidi/{driver.session_id}"
    assert driver.capabilities["webSocketUrl"].endswith(path)
    with websocket(port, path) as (_, receive, command):
        command(1, "session.subscribe", {"events": ["appium:mediaStream"]})
        for kind, options in [("jpeg", {"quality": 65}), ("video", {"resolution": "360x640", "codec": "h264"})]:
            info = mobile("startMediaStream", kind=kind, fps=5, **options)
            try:
                assert info["kind"] == kind and info["tracks"] == [kind]
                started = receive()
                assert started["method"] == "appium:mediaStream.started" and started["params"] == info
                event = receive()
                assert event["method"] == "appium:mediaStream.units"
                assert event["params"]["streamId"] == info["streamId"]
                unit = event["params"]["units"][0]
                assert unit["track"] == kind and unit["key"]
                frame = base64.b64decode(unit["data"], validate=True)
                if kind == "jpeg":
                    assert frame.startswith(b"\xff\xd8") and frame.endswith(b"\xff\xd9")
                else:
                    assert frame.startswith(b"\x00\x00\x00\x01")
                if shutil.which("ffmpeg"):
                    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-threads", "1", "-f",
                                    "mjpeg" if kind == "jpeg" else "h264", "-i", "pipe:0",
                                    "-frames:v", "1", "-f", "null", "-"], input=frame, check=True, timeout=15)
            finally:
                mobile("stopMediaStream", streamId=info["streamId"])
            for _ in range(100):
                end = receive()
                if end["method"] == "appium:mediaStream.ended":
                    break
            assert end["method"] == "appium:mediaStream.ended" and end["params"]["streamId"] == info["streamId"]
            print(f"BiDi {kind} stream start, frame and end verified", flush=True)


def exercise_helpers(driver, port, chrome_port):
    """Opt-in checks for a disposable emulator with Appium Settings installed."""
    def mobile(name, **options):
        return driver.execute_script("mobile: " + name, options)

    sdk = mobile("shell", command="getprop", args=["ro.build.version.sdk"], includeStderr=True)
    assert int(sdk["stdout"]) >= 29 and not sdk["stderr"]
    assert mobile("execEmuConsoleCommand", command="avd name").strip()
    mobile("setStylusHandwriting", enabled=False)
    mobile("setStylusHandwriting", enabled=True)
    assert any("Fixture" in item["body"] for item in mobile("listSms", max=5)["items"])
    assert isinstance(mobile("getNotifications")["statusBarNotifications"], list)
    try:
        mobile("resetGeolocation")
    except WebDriverException as exc:
        assert "Geolocation reset does not work on emulators" in str(exc)
        driver.unavailable.add("mobile: resetGeolocation")
    else:
        raise AssertionError("Emulator should reject geolocation reset")
    print("Emulator diagnostics, stylus, SMS, notifications and location error verified", flush=True)
    assert mobile("getContexts", waitForWebviewMs=150) == []
    package = "org.hemium.fixture"
    mobile("deepLink", package=package, url="hemium://web", waitForLaunch=True)
    def fixture_page(current):
        views = mobile("getContexts", waitForWebviewMs=500)
        return next((view for view in views if view["webviewName"] == "WEBVIEW_" + package
                     and any(page["title"] == "Hemium fixture" for page in view["pages"])), None)
    assert WebDriverWait(driver, 10).until(fixture_page)["info"]["Browser"]
    if chrome_port:
        context = "WEBVIEW_" + package
        assert context in driver.contexts
        driver.switch_to.context(context)
        try:
            assert driver.current_context == context
            assert mobile("getChromeCapabilities")["browserName"] == "chrome"
            button = driver.find_element(AppiumBy.CSS_SELECTOR, "button")
            assert button.text == "Submit"
            rect = mobile("viewportElementRect", elementId=button.id)
            assert rect["width"] > 0 and rect["height"] > 0
            button.click()
        finally:
            driver.switch_to.context("NATIVE_APP")
        assert driver.current_context == "NATIVE_APP"
        print("ChromeDriver context, capabilities, web element, viewport and native return verified", flush=True)
    else:
        driver.unavailable.update({"mobile: getChromeCapabilities", "mobile: viewportElementRect"})
    mobile("startActivity", component=package + "/.MainActivity", wait=True, stop=True)
    mobile("injectEmulatorCameraImage", payload=driver.get_screenshot_as_base64())
    mobile("startLogsBroadcast")
    try:
        with websocket(port, f"/ws/session/{driver.session_id}/appium/device/logcat") as (_, receive, _):
            assert receive(raw=True).strip()
    finally:
        mobile("stopLogsBroadcast")
    print("Native context discovery, virtual camera command and log socket verified", flush=True)
    capabilities = mobile("getMediaStreamCapabilities")
    assert capabilities["supported"] and "jpeg" in capabilities["kinds"]
    assert not mobile("isMediaProjectionRecordingRunning")
    assert mobile("startMediaProjectionRecording", resolution="360x640", maxDurationSec=30)
    assert mobile("isMediaProjectionRecordingRunning")
    driver.activate_app("org.hemium.fixture")
    time.sleep(2)
    video = base64.b64decode(mobile("stopMediaProjectionRecording"), validate=True)
    assert video[4:8] == b"ftyp" and b"moov" in video and b"mdat" in video
    if shutil.which("ffmpeg"):
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-threads", "1", "-i", "pipe:0",
                        "-frames:v", "1", "-f", "null", "-"], input=video, check=True, timeout=15)
    assert not mobile("isMediaProjectionRecordingRunning")
    print("Media capabilities and MP4 projection lifecycle verified", flush=True)


def exercise_fixture(port, args):
    """Check an installed form, a catalog install and cleanup on the same server."""
    package = "org.hemium.fixture"
    address = f"http://127.0.0.1:{port}"
    options = UiAutomator2Options().load_capabilities({
        "platformName": "Android", "appium:automationName": "UiAutomator2",
        "appium:udid": args.serial, "appium:adbPort": args.adb_port,
        "appium:systemPort": args.system_port, "appium:app": "form",
        "appium:noReset": True, "appium:forceAppLaunch": True,
        "appium:enforceAppInstall": True, "appium:shouldTerminateApp": True,
        "appium:settings[waitForIdleTimeout]": 250,
    })
    options.set_capability("webSocketUrl", True)
    with AndroidClient(address, options=options) as driver:
        caps = driver.capabilities
        assert caps["appPackage"] == package and caps["appActivity"].endswith(".MainActivity")
        assert driver.current_package == package and driver.current_activity.endswith("MainActivity")
        assert driver.is_app_installed(package) and driver.query_app_state(package) == 4
        packages = driver.execute_script("mobile: listApps", {"user": "current"})
        assert packages[package]["packageName"] == package
        assert isinstance(packages["com.android.settings"]["versionCode"], int)
        default_time = datetime.fromisoformat(driver.device_time)
        assert default_time.tzinfo is not None
        custom = driver.get_device_time("[Android] YYYY/MM/DD HH:mm:ss ZZ")
        clock = datetime.strptime(custom, "Android %Y/%m/%d %H:%M:%S %z")
        assert abs((clock - default_time).total_seconds()) < 10
        driver.background_app(-1)
        wait = WebDriverWait(driver, 5, poll_frequency=.2)
        wait.until(lambda current: current.query_app_state(package) == 3)
        driver.activate_app(package)
        wait.until(lambda current: current.query_app_state(package) == 4)
        start = time.monotonic()
        driver.execute_script("mobile: backgroundApp", {"seconds": .25})
        assert time.monotonic() - start >= .24
        wait.until(lambda current: current.query_app_state(package) == 4)
        print("Installed package versions, local device time and timed app restore verified", flush=True)
        assert driver.contexts == ["NATIVE_APP"] and driver.current_context == "NATIVE_APP"
        info = driver.execute_script("mobile: deviceInfo")
        assert caps["deviceApiLevel"] == int(info["apiVersion"])
        assert caps["deviceModel"] == info["model"]
        assert caps["deviceScreenDensity"] == info["displayDensity"]
        assert driver.execute_script("mobile: getDisplayDensity") == info["displayDensity"]
        assert driver.execute_script("mobile: getSystemBars")["statusBar"] == caps["statBarHeight"]
        assert {"level", "state"} <= driver.execute_script("mobile: batteryInfo").keys()
        assert driver.execute_script("mobile: getDeclaredOrientation")
        assert driver.execute_script("mobile: listDisplays")
        assert driver.execute_script("mobile: listWindows", {"skipScreenshots": True})
        assert caps["pixelRatio"] > 0
        viewport = driver.execute_script("mobile: viewportRect")
        assert viewport == caps["viewportRect"]
        image = base64.b64decode(driver.execute_script("mobile: viewportScreenshot"), validate=True)
        assert struct.unpack(">II", image[16:24]) == (viewport["width"], viewport["height"])
        extensions = call(port, "GET", f"/session/{driver.session_id}/appium/extensions")
        assert "mobile: clickGesture" in extensions["rest"]["driver"]
        assert driver.get_settings()["waitForIdleTimeout"] == 250
        driver.update_settings({"waitForIdleTimeout": 200})
        assert driver.get_settings()["waitForIdleTimeout"] == 200
        print("Android device details, viewport, settings and Inspector verified", flush=True)
        try:
            with webdriver.Remote(address, options=options):
                raise AssertionError("An occupied device accepted a second session")
        except SessionNotCreatedException:
            pass
        try:
            driver.install_app("not-in-the-catalog")
            raise AssertionError("An unmapped APK should be rejected")
        except InvalidArgumentException:
            pass
        driver.implicitly_wait(.35)
        start = time.monotonic()
        assert driver.find_elements(AppiumBy.ACCESSIBILITY_ID, "Missing") == []
        assert time.monotonic() - start >= .3
        field = driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Input")
        field.click()
        field.send_keys("First")
        assert field.text == "First" and field.is_enabled()
        driver.execute_script("mobile: replaceElementValue", {"elementId": field.id, "text": "Second"})
        assert field.text == "Second"
        button = driver.find_element(AppiumBy.XPATH, "//*[@content-desc='Submit']")
        driver.execute_script("mobile: clickGesture", {"elementId": button.id})
        assert driver.find_element(AppiumBy.ACCESSIBILITY_ID, "Result").text == "Second"
        field.clear()
        assert not field.text
        exercise_controls(driver)
        exercise_scheduled_action(driver)
        exercise_gestures(driver)
        assert driver.terminate_app(package)
        assert driver.query_app_state(package) == 1
        driver.install_app("form")
        driver.activate_app(package)
        assert driver.current_package == package
        print("APK selection, exclusive session, typing, gesture and app lifecycle verified", flush=True)
        exercise_device_status(driver)
        exercise_activities(driver)
        exercise_legacy(port, driver, args)
        exercise_helpers(driver, port, args.chrome_port)
        exercise_streams(driver, port)
        exercise_reset(driver)
        assert datetime.fromisoformat(call(port, "GET", f"/session/{driver.session_id}/appium/device/system_time")).tzinfo is not None
        year = call(port, "POST", f"/session/{driver.session_id}/appium/device/system_time", {"format": "YYYY"})
        assert year == driver.get_device_time("YYYY")
        advertised = {name for name in extensions["rest"]["driver"] if name.startswith("mobile: ")}
        registry = (Path(__file__).resolve().parents[1] / "src/android_inspector.blood").read_text()
        scripts, routes = (json.loads(part) for part in registry.split('"""')[1::2])
        assert advertised == set(scripts)
        live = call(port, "GET", f"/session/{driver.session_id}/appium/commands")["rest"]["driver"]
        assert {path: set(mapping) for path, mapping in live.items()} == {
            path: set(mapping) for path, mapping in routes.items()}
        assert advertised and driver.unavailable.isdisjoint(driver.mobile_methods)
        assert advertised == driver.mobile_methods | driver.unavailable, (
            sorted(advertised - driver.mobile_methods), sorted(driver.mobile_methods - advertised))
        print(f"{len(driver.mobile_methods)}/{len(advertised)} advertised mobile methods succeeded. "
              f"Expected emulator exclusions for {sorted(driver.unavailable)}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("serial", help="serial of a disposable emulator, for example emulator-5554")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--driver-port", type=int)
    mode.add_argument("--native", action="store_true")
    parser.add_argument("--apks", type=Path, help="UiAutomator2 APK directory for --native")
    parser.add_argument("--fixture-apk", type=Path, help="APK built by tools/android-fixture/build.sh")
    parser.add_argument("--adb-port", type=int, default=5037)
    parser.add_argument("--chrome-port", type=int, help="Matching local ChromeDriver for the fixture")
    parser.add_argument("--system-port", type=int, default=8200)
    args = parser.parse_args()
    if not __debug__ or not re.fullmatch(r"emulator-\d+", args.serial):
        parser.error("This check is intended for a disposable Android emulator")
    if not all(0 < port < 65536 for port in [args.adb_port, args.driver_port if not args.native else 1, args.system_port]):
        parser.error("Expected ports from 1 to 65535")
    opts = UiAutomator2Options().load_capabilities({
        "platformName": "Android", "appium:automationName": "UiAutomator2",
        "appium:udid": args.serial, "appium:adbPort": args.adb_port,
        "appium:systemPort": args.system_port, "appium:deviceName": args.serial,
        "appium:appPackage": "com.android.settings", "appium:appActivity": ".Settings",
        "appium:noReset": True, "appium:forceAppLaunch": True,
        "appium:shouldTerminateApp": True, "appium:skipUnlock": True,
        "appium:allowDelayAdb": False, "appium:suppressKillServer": True,
    })
    if args.native:
        flags = ["--android-device", args.serial, "--android-adb-port", str(args.adb_port),
                 "--android-system-port", str(args.system_port)]
        if args.fixture_apk:
            if args.chrome_port:
                flags.extend(["--android-chrome-port", str(args.chrome_port)])
            flags.extend(["--allow-insecure", TEST_FEATURES])
            flags.extend(["--android-apps", json.dumps({"form": str(args.fixture_apk.resolve(strict=True))})])
        if args.apks:
            server, = args.apks.glob("appium-uiautomator2-server-v*.apk")
            test = args.apks / "appium-uiautomator2-server-debug-androidTest.apk"
            flags.extend(["--android-server-apk", str(server), "--android-test-apk", str(test)])
    else:
        if args.apks or args.fixture_apk:
            parser.error("--apks and --fixture-apk require --native")
        flags = ["--driver-port", str(args.driver_port)]
    with running(args.binary.resolve(), *flags, "--use-plugins", "images", startup_seconds=260) as port:
        client = webdriver.Remote(f"http://127.0.0.1:{port}", options=opts)
        try:
            if not args.native:
                assert "hemium:driverMetadata" not in client.capabilities
                base = f"/session/{client.session_id}/appium/"
                scripts = call(port, "GET", base + "extensions")["rest"]["driver"]
                commands = call(port, "GET", base + "commands")["rest"]["driver"]
                assert "mobile: viewportElementRect" in scripts and "mobile: clickGesture" in scripts
                assert "POST" in commands["/session/:sessionId/appium/start_recording_screen"]
                count = sum(name.startswith("mobile: ") for name in scripts)
                print(f"Installed driver advertises {count} mobile methods and "
                      f"{sum(map(len, commands.values()))} HTTP mappings including base overlaps", flush=True)
            exercise(client)
        finally:
            client.quit()
        if args.fixture_apk:
            exercise_fixture(port, args)
            assert_released(args)
            exercise_full_reset(port, args)
            exercise_teardown(port, args)
    if args.native:
        assert_released(args)
        if args.fixture_apk:
            print("Explicit quit, idle timeout, session reuse and server shutdown verified", flush=True)
    print("Android session closed", flush=True)


if __name__ == "__main__":
    main()

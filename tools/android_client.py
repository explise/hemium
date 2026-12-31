"""Optional end-to-end check against a disposable, booted Android emulator.

Use --native for the built-in host or --driver-port for the npm driver host.
The script starts Hemium, exercises Android Settings and ends its own session.
"""
import argparse
import base64
from datetime import datetime
import json
from pathlib import Path
import re
import struct
import subprocess
import time
from xml.etree import ElementTree

from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy
from selenium.common.exceptions import InvalidArgumentException, InvalidSessionIdException, SessionNotCreatedException
from selenium.webdriver.common.actions import interaction
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.common.actions.pointer_input import PointerInput
from selenium.webdriver.support.ui import WebDriverWait

from smoke import call, running


class AndroidClient(webdriver.Remote):
    """Record only mobile extensions for which the real server returned success."""
    def __init__(self, *args, **kwargs):
        self.mobile_methods = set()
        super().__init__(*args, **kwargs)

    def execute_script(self, script, *args):
        result = super().execute_script(script, *args)
        if script.startswith("mobile: "):
            self.mobile_methods.add(script)
        return result


def exercise_legacy(port, driver):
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
        exercise_legacy(port, driver)
        assert datetime.fromisoformat(call(port, "GET", f"/session/{driver.session_id}/appium/device/system_time")).tzinfo is not None
        year = call(port, "POST", f"/session/{driver.session_id}/appium/device/system_time", {"format": "YYYY"})
        assert year == driver.get_device_time("YYYY")
        advertised = {name for name in extensions["rest"]["driver"] if name.startswith("mobile: ")}
        assert advertised and advertised == driver.mobile_methods, (
            sorted(advertised - driver.mobile_methods), sorted(driver.mobile_methods - advertised))
        print(f"All {len(advertised)} advertised mobile methods succeeded on Android", flush=True)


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
            exercise(client)
        finally:
            client.quit()
        if args.fixture_apk:
            exercise_fixture(port, args)
            assert_released(args)
            exercise_teardown(port, args)
    if args.native:
        assert_released(args)
        if args.fixture_apk:
            print("Explicit quit, idle timeout, session reuse and server shutdown verified", flush=True)
    print("Android session closed", flush=True)


if __name__ == "__main__":
    main()

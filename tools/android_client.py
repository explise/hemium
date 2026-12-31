"""Optional end-to-end check against a disposable, booted Android emulator.

The operator starts the installed UiAutomator2 driver and emulator separately.
The script starts Hemium, exercises Android Settings and ends its own session.
"""
import argparse
from pathlib import Path
import re
import struct
from xml.etree import ElementTree

from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy

from smoke import running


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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("serial", help="serial of a disposable emulator, for example emulator-5554")
    parser.add_argument("--driver-port", type=int, required=True)
    parser.add_argument("--adb-port", type=int, default=5037)
    parser.add_argument("--system-port", type=int, default=8200)
    args = parser.parse_args()
    if not re.fullmatch(r"emulator-\d+", args.serial):
        parser.error("This check is intended for a disposable Android emulator")
    if not all(0 < port < 65536 for port in [args.adb_port, args.driver_port, args.system_port]):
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
    with running(args.binary.resolve(), "--driver-port", str(args.driver_port), "--use-plugins", "images") as port:
        client = webdriver.Remote(f"http://127.0.0.1:{port}", options=opts)
        try:
            exercise(client)
        finally:
            client.quit()
    print("Android session closed", flush=True)


if __name__ == "__main__":
    main()

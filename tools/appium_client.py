"""Optional client integration checks adapted from fake-driver/test/e2e.

Install Appium-Python-Client in a separate virtual environment to run this.
The core build and the standard-library smoke tests do not depend on it.
"""

from importlib.metadata import version
from pathlib import Path
import sys

from appium import webdriver
from appium.options.common import AppiumOptions
from appium.webdriver.common.appiumby import AppiumBy
from selenium.webdriver.remote.command import Command
from selenium.common.exceptions import (
    InvalidElementStateException,
    NoAlertPresentException,
    NoSuchElementException,
    NoSuchFrameException,
)

from smoke import running


def expect_error(error, operation):
    try:
        operation()
    except error:
        return
    raise AssertionError(f"expected {error.__name__}")


def check_inputs(driver):
    expect_error(NoSuchElementException, lambda: driver.find_element(AppiumBy.ID, "missing"))
    field = driver.find_element(AppiumBy.ID, "input")
    assert field.tag_name == "MockInputField"
    field.click()
    field.send_keys("Hello, Blood β")
    assert field.text == "Hello, Blood β"
    field.clear()
    assert field.text == ""
    items = driver.find_elements(AppiumBy.XPATH, "//MockListItem")
    assert len(items) == 3 and items[0] != items[1]
    expect_error(InvalidElementStateException, items[0].clear)
    invisible = driver.find_element(AppiumBy.ID, "Button1")
    assert not invisible.is_enabled() and not invisible.is_displayed() and not invisible.is_selected()
    expect_error(InvalidElementStateException, invisible.click)
    button = driver.find_element(AppiumBy.ID, "Button2")
    assert button.is_enabled() and button.is_displayed() and button.is_selected()
    for _ in range(3):
        button.click()
    assert button.get_attribute("clicks") == "3"
    assert driver.find_element(AppiumBy.ID, "nav").rect == {"x": 1, "y": 1, "width": 100, "height": 100}
    assert driver.find_element(AppiumBy.ID, "lv").rect == {"x": 20.8, "y": 15.3, "height": 2, "width": 30.5}
    print("Client element interaction passed")


def check_alerts(driver):
    expect_error(NoAlertPresentException, lambda: driver.switch_to.alert)
    driver.find_element(AppiumBy.ID, "AlertButton").click()
    prompt = driver.switch_to.alert
    assert prompt.text == "Fake Alert"
    prompt.send_keys("a prompt")
    assert prompt.text == "a prompt"
    prompt.accept()
    expect_error(NoAlertPresentException, lambda: driver.switch_to.alert)
    driver.find_element(AppiumBy.ID, "AlertButton2").click()
    driver.switch_to.alert.dismiss()
    print("Client alerts passed")


def check_contexts(driver):
    assert driver.current_context == "NATIVE_APP"
    assert driver.contexts == ["NATIVE_APP", "PROXY", "WEBVIEW_1"]
    driver.switch_to.context("WEBVIEW_1")
    assert driver.current_context == "WEBVIEW_1"
    assert driver.find_element(AppiumBy.XPATH, "//*").tag_name == "html"
    assert driver.title == "Test Webview"
    expect_error(NoSuchFrameException, lambda: driver.switch_to.frame(2))
    # The Fake driver addresses iframes by the numeric id in its XML.
    driver.switch_to.frame(1)
    assert driver.title == "Test iFrame"
    driver.switch_to.default_content()
    assert driver.title == "Test Webview"
    driver.switch_to.context("NATIVE_APP")
    assert driver.find_element(AppiumBy.XPATH, "//*").tag_name == "AppiumAUT"
    print("Client contexts and frames passed")


def check_general(driver):
    assert driver.session_id and driver.capabilities["platformName"].lower() == "fake"
    assert "MockInputField" in driver.page_source
    assert driver.orientation == "PORTRAIT"
    driver.orientation = "LANDSCAPE"
    assert driver.orientation == "LANDSCAPE"
    driver.orientation = "PORTRAIT"
    assert driver.get_screenshot_as_png().startswith(b"\x89PNG")
    assert driver.get_window_size() == {"width": 400, "height": 852}
    driver.implicitly_wait(0.1)
    # Appium returns a fourth "command" field. Selenium's three-field
    # Timeouts class rejects it, so inspect the actual Appium response.
    timeouts = driver.execute(Command.GET_TIMEOUTS)["value"]
    assert timeouts["implicit"] == 100 and timeouts["command"] == 60_000
    driver.update_settings({"demo": True})
    assert driver.get_settings()["demo"] is True
    print("Client session, settings and timeouts passed")


def check_alert_isolation(url, options):
    # The original alerts suite ends with a prompt still open. Cover that
    # condition with both an overlapping session and a replacement session.
    first = webdriver.Remote(url, options=options)
    try:
        first.find_element(AppiumBy.ID, "AlertButton").click()
        assert first.switch_to.alert.text == "Fake Alert"
        peer = webdriver.Remote(url, options=options)
        try:
            assert peer.session_id != first.session_id
            expect_error(NoAlertPresentException, lambda: peer.switch_to.alert)
            peer.find_element(AppiumBy.ID, "Button2").click()
            assert first.switch_to.alert.text == "Fake Alert"
        finally:
            peer.quit()
    finally:
        first.quit()
    replacement = webdriver.Remote(url, options=options)
    try:
        expect_error(NoAlertPresentException, lambda: replacement.switch_to.alert)
        replacement.find_element(AppiumBy.ID, "Button2").click()
    finally:
        replacement.quit()
    print("Client concurrent and replacement session alert isolation passed")


def smoke(binary):
    print(f"Appium-Python-Client {version('Appium-Python-Client')}, Selenium {version('selenium')}")
    with running(binary, "--base-path", "/wd/hub") as port:
        options = AppiumOptions().load_capabilities({
            "platformName": "Fake", "automationName": "Fake", "deviceName": "Commodore 64",
        })
        url = f"http://127.0.0.1:{port}/wd/hub"
        driver = webdriver.Remote(url, options=options)
        try:
            check_general(driver)
            check_inputs(driver)
            check_alerts(driver)
            check_contexts(driver)
        finally:
            driver.quit()
        check_alert_isolation(url, options)


if __name__ == "__main__":
    smoke(Path(sys.argv[1] if len(sys.argv) > 1 else "./hemium").resolve())

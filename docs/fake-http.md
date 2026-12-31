# HTTP comparison with Appium 4.2.0

The [comparison runner](../tools/compare-http.mjs) sends one scenario per entry to each server in order, using the same [Fake application](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/fixtures/app.xml). Both servers run locally, one at a time. The reference uses Appium 4.2.0 with @appium/fake-driver 7.1.1. Hemium runs its native Fake driver. [Reproduce this comparison](../CONTRIBUTING.md#client-integration).

| Scope | Cases | Matching successes | Both unsupported | Other matching errors | Different |
| --- | ---: | ---: | ---: | ---: | ---: |
| core | 131 | 52 | 72 | 4 | 3 |
| fake | 5 | 5 | 0 | 0 | 0 |

A matching result applies to the sampled input and session state only. A shared unsupported response does not demonstrate a working command. No device driver, plugin or other configuration is measured here.

Success requires the same HTTP status and normalized JSON value. The runner checks readiness and the presence of build and message strings on the status endpoint. It maps opaque session and element IDs, validates and normalizes creation times and replaces log timestamps. Errors compare the HTTP status and WebDriver error code. Error text and stack traces vary by implementation. The virtual credential creation sample uses an incomplete request and exercises parameter validation only.

Hemium supports local URL changes, parent frames and active element lookup. The upstream Fake driver reports those methods as unimplemented. In a native context without focus or a parent frame, the two implementations can therefore report different errors.

## Core HTTP

| Request | Appium | Hemium | Comparison |
| --- | --- | --- | --- |
| `POST /session` | 200 success | 200 success | Same value |
| `DELETE /session/:sessionId` | 200 success | 200 success | Same value |
| `GET /status` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/timeouts` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/timeouts` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/url` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/url` | 405 unknown method | 200 success | **Different** |
| `POST /session/:sessionId/forward` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/back` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/refresh` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/title` | 500 unknown error | 500 unknown error | Same error |
| `GET /session/:sessionId/window` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/window` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/window` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/window/handles` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/window/new` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/frame` | 500 unknown error | 500 unknown error | Same error |
| `POST /session/:sessionId/frame/parent` | 405 unknown method | 500 unknown error | **Different** |
| `GET /session/:sessionId/window/rect` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/window/rect` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/window/maximize` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/window/minimize` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/window/fullscreen` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/element/active` | 405 unknown method | 404 no such element | **Different** |
| `GET /session/:sessionId/element/:elementId/shadow` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/element` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/elements` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/element/:elementId/element` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/element/:elementId/elements` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/shadow/:shadowId/element` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/shadow/:shadowId/elements` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/element/:elementId/selected` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/displayed` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/attribute/:name` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/property/:name` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/element/:elementId/css/:propertyName` | 500 unknown error | 500 unknown error | Same error |
| `GET /session/:sessionId/element/:elementId/text` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/name` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/rect` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/enabled` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/computedrole` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/element/:elementId/computedlabel` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/element/:elementId/click` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/element/:elementId/clear` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/element/:elementId/value` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/source` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/execute/sync` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/execute/async` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/cookie` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/cookie` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/cookie` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/cookie/:name` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/cookie/:name` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/actions` | 200 success | 200 success | Same value |
| `DELETE /session/:sessionId/actions` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/alert/dismiss` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/alert/accept` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/alert/text` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/alert/text` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/screenshot` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/element/:elementId/screenshot` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/print` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/orientation` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/orientation` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/rotation` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/rotation` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/context` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/context` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/contexts` | 200 success | 200 success | Same value |
| `GET /appium/sessions` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/context` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/appium/context` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/contexts` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/capabilities` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/appium/settings` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/settings` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/commands` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/extensions` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/appium/events` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/appium/log_event` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/device/rotation` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/rotation` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/appium/device/orientation` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/appium/device/orientation` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/appium/device/system_time` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/system_time` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/activate_app` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/terminate_app` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/app_state` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/install_app` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/remove_app` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/app_installed` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/hide_keyboard` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/appium/device/is_keyboard_shown` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/push_file` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/pull_file` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/appium/device/pull_folder` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/permissions` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/deviceposture` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/deviceposture` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/sensor` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/sensor/:sensorType` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/sensor/:sensorType` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/sensor/:sensorType` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/webauthn/authenticator` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/webauthn/authenticator/:authenticatorId` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/webauthn/authenticator/:authenticatorId/credential` | 400 invalid argument | 400 invalid argument | Same error |
| `GET /session/:sessionId/webauthn/authenticator/:authenticatorId/credentials` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/webauthn/authenticator/:authenticatorId/credentials` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/webauthn/authenticator/:authenticatorId/credentials/:credentialId` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/webauthn/authenticator/:authenticatorId/uv` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/secure-payment-confirmation/set-mode` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/fedcm/canceldialog` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/fedcm/selectaccount` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/fedcm/clickdialogbutton` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/fedcm/accountlist` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/fedcm/gettitle` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/fedcm/getdialogtype` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/fedcm/setdelayenabled` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/fedcm/resetcooldown` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/pressuresource` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/pressuresource/:pressureSourceType` | 405 unknown method | 405 unknown method | Both unsupported |
| `DELETE /session/:sessionId/pressuresource/:pressureSourceType` | 405 unknown method | 405 unknown method | Both unsupported |
| `GET /session/:sessionId/privacy` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/privacy` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/reporting/generate_test_report` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/se/log` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/se/log/types` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/:vendor/cdp/execute` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/custom-handlers/set-mode` | 405 unknown method | 405 unknown method | Both unsupported |
| `POST /session/:sessionId/storageaccess` | 405 unknown method | 405 unknown method | Both unsupported |

## Fake driver HTTP

| Request | Appium | Hemium | Comparison |
| --- | --- | --- | --- |
| `GET /session/:sessionId/fakedriver` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/fakedriver` | 200 success | 200 success | Same value |
| `GET /session/:sessionId/fakedriverargs` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/deprecated` | 200 success | 200 success | Same value |
| `POST /session/:sessionId/doubleclick` | 200 success | 200 success | Same value |

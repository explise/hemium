# Android automation with Hemium

Hemium runs the WebDriver listener, session logic, command translation, and ADB orchestration in Blood. The Android device still runs Appium's UiAutomator2 instrumentation. This mode needs no Node process or separate Appium listener. For broader browser support or additional driver features, use the [external driver host](../README.md#use-an-installed-appium-driver).

## Start a server

Build [Hemium](../README.md#run-a-session) and start a disposable, unlocked test emulator. Add the Android SDK platform tools to your path. Use the serial listed by `adb devices`. The examples use `emulator-5554`.

Obtain the matching server and instrumentation APKs from [appium-uiautomator2-server 11.10.10](https://www.npmjs.com/package/appium-uiautomator2-server/v/11.10.10). One way to unpack them is to run npm once. It isn't required on the machine running Hemium if you already have the APKs.

```sh
export PATH="$ANDROID_HOME/platform-tools:$PATH"
adb devices
npm install --prefix ./android-tools --no-save --ignore-scripts --no-fund --no-audit appium-uiautomator2-server@11.10.10
apks=./android-tools/node_modules/appium-uiautomator2-server/apks
./hemium --android-device emulator-5554 \
  --android-server-apk "$apks/appium-uiautomator2-server-v11.10.10.apk" \
  --android-test-apk "$apks/appium-uiautomator2-server-debug-androidTest.apk"
```

This installs the two helper packages. On subsequent starts, use `./hemium --android-device emulator-5554`. The helpers remain installed after the server exits. Hemium checks for an installed instrumentation runner at startup. Keep the two packages at matching versions.

## Drive an installed app

Install `Appium-Python-Client==6.8.8` and `selenium==4.55.0` in a virtual environment. The following example opens Android Settings and reads a visible label.

```python
from appium import webdriver
from appium.options.android import UiAutomator2Options
from appium.webdriver.common.appiumby import AppiumBy

options = UiAutomator2Options().load_capabilities({
    "platformName": "Android",
    "appium:automationName": "UiAutomator2",
    "appium:udid": "emulator-5554",
    "appium:appPackage": "com.android.settings",
    "appium:appActivity": ".Settings",
    "appium:noReset": True,
    "appium:forceAppLaunch": True,
    "appium:shouldTerminateApp": True,
})
with webdriver.Remote("http://127.0.0.1:4723", options=options) as driver:
    assert driver.current_package == "com.android.settings"
    labels = driver.find_elements(AppiumBy.CLASS_NAME, "android.widget.TextView")
    print(next(label.text for label in labels if label.is_displayed() and label.text))
```

Without an app package or APK name the session attaches to the current native UI. With a package and no activity, Hemium asks Android to resolve its launcher activity. Use `appium:autoLaunch: false` to suppress launch. `appium:noReset: true` preserves a running app unless `forceAppLaunch` is true. `shouldTerminateApp: true` stops the selected package at the end. An ordinary launch leaves app data intact.

## Use a local APK

Add the directory containing `aapt2` to the server's path and map a name to a trusted APK. The server inspects its manifest at startup. Choose a single signed APK with a launchable activity.

```sh
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
./hemium --android-device emulator-5554 --android-apps '{"form":"./form.apk"}'
```

In the example above, replace `appium:appPackage` and `appium:appActivity` with `"appium:app": "form"`. Hemium installs the selected APK at session creation and infers the package and launcher activity. `appium:otherApps` accepts an array of names for supporting packages. With `noReset` true, an already installed package is reused unless `appium:enforceAppInstall` is true. The Python client's `driver.install_app("form")` can reinstall an entry while a session is open. Names must match the catalog. A client cannot supply an arbitrary host path or download URL. Keep the mapped files unchanged while the server runs.

**Use only disposable test packages in the catalog.** A client can clear or uninstall the APK selected with `appium:app`. This removes its data. `appium:fullReset` removes the selected package before installation and at teardown. It requires a named APK and cannot be combined with `appium:noReset`. A session started with a package name alone cannot request these operations.

## Common app and device commands

With an open Appium Python client session, these commands use the device's package manager, clock and current foreground app.

```python
packages = driver.execute_script("mobile: listApps", {"user": "current"})
print(packages["com.android.settings"]["versionCode"])
print(driver.get_device_time("YYYY-MM-DD HH:mm:ss Z"))
driver.background_app(1)
```

`mobile: listApps` returns a map keyed by package name. Version codes can be null. Omit `user` for the package manager's default or pass `current` or a numeric ID. `mobile: getDeviceTime` reads Android local time with its UTC offset. Its default is ISO 8601. The formatter supports common Day.js date, time, English weekday, month, zone and bracketed literal tokens. Resolution is one second. `mobile: backgroundApp` sends the foreground app to the background. A nonnegative delay up to 180 seconds restores it using the launcher. Omit the delay or pass a negative value to leave it in the background.

`mobile: getAppStrings` reads scalar strings from the selected APK using `aapt2`. Without a language it reads the default resources. `mobile: startActivity` accepts structured launch arguments. `mobile: deepLink` expects an encoded URL. The status bar command supports expanding notifications or settings, collapsing the panel and reading status icons. Android can omit CPU samples for recently launched apps.

## Emulator controls

Use a disposable emulator. An automation client can change radio state, the active keyboard, test app permissions, location and battery levels. SMS and calls simulate incoming events through the emulator console. They never use a carrier. The server validates each command and does not expose a general console or shell.

The following commands have narrower limits than the [installed Android driver](../README.md#use-an-installed-appium-driver).

- Install [Appium Settings 9.2.39](https://www.npmjs.com/package/io.appium.settings/v/9.2.39) for clipboard reads, editor actions and GPS cache refresh. See the [emulator setup](../CONTRIBUTING.md#android-emulator). The clipboard is plaintext encoded as base64. Editor actions and clipboard reads temporarily select the helper IME, then restore the previous input method.
- Location injection uses emulator GPS fixes. Readback requires a recent GPS fix and enabled location services. Sleep and wake support a simple screen without credentials. Bluetooth and NFC accept enable and disable on images with the corresponding adapter.
- Select a named APK for permission inspection and changes, explicit service and broadcast components, and logcat. Permission changes accept explicit names requested by that APK with the package manager grant or revoke action. Logcat returns a snapshot of up to 250 entries for the app's main process. It does not clear the device log.
- For activities, services and broadcasts, use a component such as `org.example/.Main` in `intent` or `component`. The supported extra types are `s`, `sn`, `i`, `l`, `f`, `u` and `z`. For example, `"extras": [["i","count","42"],["z","ready","true"]]` sends an integer and a boolean.
- `installMultipleApks` accepts up to 32 distinct APK names from the operator catalog for a single package. The emulator check uses one APK. The unit tests cover planning a base APK and a split together.
- File commands use the session folder in `driver.capabilities["hemium:transferDirectory"]`. Use simple filenames with ASCII letters, digits, dots, hyphens and underscores. Push accepts up to 48 KiB of binary content encoded as base64. Pull accepts up to 1 MiB per file. Pulling the flat folder returns a base64 ZIP of up to 64 files and 4 MiB of input. Delete test files before quitting. Teardown removes the empty folder.
- Screen recording returns an inline base64 MP4 when stopped. The default is 30 seconds at 2 Mbps. Set `timeLimit`, `bitRate`, `videoSize`, `bugReport` or `forceRestart` inside `options`. The limit is 180 seconds with a total budget of 96 megabits. Teardown discards a remaining session recording. Remote uploads are unsupported.

## WebViews and opt-in emulator commands

For a debug-enabled WebView in the main process of a named test APK, run a matching ChromeDriver on loopback, then add `--android-chrome-port 9515` to Hemium. Both servers must use the same ADB port. Use `mobile: getContexts` for DevTools page details. Switch to `WEBVIEW_<package>` to use CSS locators, web element commands and JavaScript. Switching to `NATIVE_APP` ends that ChromeDriver session. Viewport conversion targets the first native WebView and supports same-origin frames. Discovery does not cover WebViews hosted in another app process. Multiple WebViews and cross-origin frames remain unverified.

Use a **disposable emulator with no personal data** for the following options. Enable only the features your test needs. For example, `--allow-insecure uiautomator2:test_projection,uiautomator2:test_camera` grants screen access and camera injection to local clients. Appium Settings needs the [test permissions](../CONTRIBUTING.md#android-emulator). Anyone with access to the local listener can use enabled features.

| Feature under `uiautomator2:` | Scope |
| --- | --- |
| `adb_shell` | Read-only diagnostics such as `getprop ro.build.version.sdk`, `wm size` and `dumpsys battery`. The server rejects arbitrary shell input. |
| `emulator_console` | Status queries such as `avd name`, `power display` and `sensor get light`. |
| `test_messages`, `test_notifications` | Read emulator messages and notification data through Appium Settings. |
| `set_stylus_handwriting` | Toggle the emulator's secure handwriting setting. |
| `test_camera` | Send a PNG to the virtual scene table. Uses a driver worker, a private temporary directory and up to 4 MiB of base64 data. |
| `test_projection` | Record an inline MP4 up to 16 MiB or run a screen stream. |

For MJPEG, call `startScreenStreaming` with a free loopback port (default 8093). Hemium forwards that port to the UiAutomator2 MJPEG server until stop or session end. For Appium Settings streams request `webSocketUrl: true`, subscribe to `appium:mediaStream` on the returned socket, then call `startMediaStream` with `kind` set to `jpeg` or `video`. Pass the returned `streamId` to `stopMediaStream`. Use one subscriber and one stream at a time. This implementation sends individual units up to 720,000 bytes and has no audio, batching, idle replay or format-change events. The BiDi test decoded JPEG and H.264. HEVC remains unverified. The native Android BiDi endpoint supports media subscriptions only.

The legacy log socket at `/ws/session/<id>/appium/device/logcat` polls up to 250 recent records from the selected emulator app process. Bursts and same-millisecond records can be missed. The physical-device option `uiautomator2:reset_mock_location` revokes mock location for Appium Settings only. It has no hardware verification.

## What ran on the emulator

The [release check](../tools/android_client.py) used the standard Appium Python client on an Android 15 AOSP x86-64 emulator, API 35, 720 × 1280 at 320 dpi, with UiAutomator2 11.10.10. It ran Android Settings and a [test app with a notification permission](../tools/android-fixture). The client records each successful `mobile:` call and compares the set with both the live Inspector response and the source registry. Hardware exclusions and expected errors are tracked separately. It also compares the additional HTTP routes it used with the advertised route and verb pairs.

**109 of 111 mobile methods and all 49 additional HTTP routes succeeded.** The AOSP image lacked NFC. The test also confirmed that `resetGeolocation` returns the upstream emulator error. Each success covers at least one set of inputs. The [pinned comparison](android-scope.md) lists omitted parameters and counts only routes outside the base map.

| Area | Methods after `mobile:` | Observable checks |
| --- | --- | --- |
| Diagnostics | `shell`, `execEmuConsoleCommand`, `setStylusHandwriting`, `listSms`, `getNotifications` | Read the API level and AVD name, toggled handwriting, found a synthetic SMS and checked the notification array. |
| WebViews | `getContexts`, `getChromeCapabilities`, `viewportElementRect` | Discovered the fixture page, switched to ChromeDriver, checked a web button's dimensions, clicked it and returned to native mode. |
| Virtual scene and logs | `injectEmulatorCameraImage`, `startLogsBroadcast`, `stopLogsBroadcast` | The emulator acknowledged the PNG command. The test did not inspect camera pixels. Read a log message over WebSocket. |
| Projection | `startMediaProjectionRecording`, `isMediaProjectionRecordingRunning`, `stopMediaProjectionRecording` | Checked service transitions and decoded an MP4 frame. |
| Streaming | `getMediaStreamCapabilities`, `startMediaStream`, `stopMediaStream`, `startScreenStreaming`, `stopScreenStreaming` | Read multipart MJPEG, decoded JPEG and H.264 frames from BiDi and checked stream end events. |
| App lifecycle | `installApp`, `isAppInstalled`, `listApps`, `activateApp`, `terminateApp`, `queryAppState`, `backgroundApp`, `getCurrentActivity`, `getCurrentPackage` | Installed the named APK, checked package versions and the current activity, observed background, foreground and stopped states, then reinstalled and reopened the form. |
| Test app data | `clearApp`, `removeApp` | Refused other package IDs. Cleared, removed, reinstalled and reopened the named test APK. A full-reset session removed the APK on quit. |
| Activities and resources | `deepLink`, `startActivity`, `getAppStrings` | Opened a receipt using a URL with two query parameters, checked the decoded order, restarted the form activity and compared default and French strings. |
| Display capture | `screenshots` | Enumerated physical displays, requested a display by its reported ID and checked the PNG dimensions against the ordinary screenshot. |
| Device status | `isLocked`, `isGpsEnabled`, `getConnectivity`, `statusBar`, `getUiMode`, `setUiMode` | Read lock, location and radio states and status icons. Changed night mode and restored its previous value. |
| Performance data | `getPerformanceDataTypes`, `getPerformanceData` | Read fixture memory, Android system_server CPU, battery and aggregate network statistics. The CPU report can predate a newly launched app. |
| Text and keyboard | `type`, `replaceElementValue`, `pressKey`, `isKeyboardShown`, `hideKeyboard` | Typed, replaced and cleared text, read the result of a keypress and showed and dismissed the on-screen keyboard. |
| Taps and movement | `clickGesture`, `longClickGesture`, `doubleClickGesture`, `dragGesture`, `swipeGesture`, `pinchOpenGesture`, `pinchCloseGesture` | Submitted form text, opened a native dialog and checked the direction, tap count and two-pointer span reported by the Android view. |
| Scrolling | `scroll`, `scrollBackTo`, `scrollGesture`, `flingGesture` | Located row 21, returned to the original element, scrolled away and flung back to row 0. |
| Dialogs and system controls | `acceptAlert`, `dismissAlert`, `openNotifications`, `resetAccessibilityCache` | Checked both dialog outcomes, found the notification shade, returned with Back and located a row after resetting the cache. |
| Screen and device | `deviceInfo`, `batteryInfo`, `getDeviceTime`, `getDeclaredOrientation`, `getDisplayDensity`, `getSystemBars`, `listDisplays`, `listWindows`, `viewportRect`, `viewportScreenshot` | Checked the device model, API level, battery fields, local time and offset, window and display lists, system bars, screen density and the dimensions of the cropped PNG. |
| Scheduled actions | `scheduleAction`, `getActionHistory`, `unscheduleAction` | Captured one XML tree, found the Submit button in the recorded result and checked the history returned on removal. |
| Emulator controls | `powerAc`, `powerCapacity`, `sensorSet`, `sensorGet`, `shake`, `fingerprint`, `lock`, `unlock` | Read back battery level, AC state and accelerometer values. Checked restoration after shaking, issued a virtual fingerprint touch, and confirmed sleep and wake. |
| Radio and location | `setConnectivity`, `toggleGps`, `setGeolocation`, `refreshGpsCache`, `getGeolocation`, `bluetooth` | Checked reversible switches and coordinates after two GPS fixes. Issued a Bluetooth state command. |
| Modem | `networkSpeed`, `gsmSignal`, `gsmVoice`, `gsmCall`, `sendSms` | Confirmed emulator console acceptance of simulated network settings, SMS and an incoming call followed by cancellation. |
| Input methods | `performEditorAction`, `setClipboard`, `getClipboard` | Issued an editor action, checked clipboard bytes and confirmed restoration of the original keyboard. |
| Test package | `getPermissions`, `changePermissions`, `installMultipleApks`, `deviceidle`, `sendTrimMemory` | Granted and revoked the fixture notification permission, reinstalled it, and issued idle and memory trim commands. |
| Intents | `startService`, `stopService`, `broadcast` | Checked the service responses and a receiver result that depends on the MIME type and typed extras. |
| Transfers | `pushFile`, `pullFile`, `pullFolder`, `deleteFile` | Compared binary bytes and ZIP contents, then checked successful and repeated deletion. |

The driver-specific HTTP routes cover window and element dimensions, two location endpoints, focused keys, immediate and replacement text, three key-event endpoints, current package and activity, system bars, density, notifications, backgrounding, activity launch, lock status, app strings and two performance endpoints. Additional checks cover IME selection, logcat, location, network masks and toggles, modem controls, battery, virtual fingerprint, clipboard, sleep, wake and MP4 recording. FFprobe identified a 360 × 640 H.264 video stream in the returned MP4. See the [exact route list](../src/android_inspector.blood).

The same check covers W3C touch and release, alerts, rotation and restoration, context, implicit waits, event history, session settings, XML source and screenshots. It searches by ID, accessibility ID, class, XPath, CSS, UiSelector, Android predicate and class chain, including a nested search. The image plugin finds an element crop in a fresh Settings screenshot within two pixels of the native bounds.

The server rejected an unknown APK name and a second session on the occupied device. Explicit quit, idle expiry and orderly server shutdown left no UiAutomator2 process or ADB forward on the configured port.

## Device ownership and limits

- One Hemium listener owns one configured Android serial and serves one native Android session at a time. An external driver or another Hemium process can use a different device and different ports.
- The server binds on IPv4 loopback at port 4723. `--android-adb-port` defaults to 5037. `--android-system-port` defaults to 8200 and forwards to instrumentation port 6790 on the device. Set matching `appium:adbPort` and `appium:systemPort` if your client sends those capabilities.
- Hemium refuses to replace an existing forward or a running UiAutomator2 process. Explicit quit, idle expiry and orderly shutdown stop the runner and remove the forward. Keep ADB and the device connected through shutdown.
- The native context supports element searches, element actions, source, screenshots, settings, W3C pointer actions, device information, app lifecycle commands, and a subset of mobile gestures. Query `GET /session/{id}/appium/extensions` for the native mobile methods and `GET /session/{id}/appium/commands` for route metadata. The base registry can include methods a device does not implement.
- Standalone browser automation, general Android BiDi commands, arbitrary shell commands, automatic permission grants and remote ADB hosts are outside this mode. Some optional capabilities may be ignored. CSS translation covers a subset of selectors. The focused text command uses the UiAutomator2 keys endpoint.
- The [emulator check](../CONTRIBUTING.md#android-emulator) uses the standard Python client and a disposable test app. Physical Android phones remain unverified. See the separate [iPhone Simulator results](ios.md#iphone-simulator-results).

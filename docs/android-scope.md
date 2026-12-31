# Native Android coverage by command name

Compared with the exported maps of [UiAutomator2 10.13.4](https://www.npmjs.com/package/appium-uiautomator2-driver/v/10.13.4) and [Android driver 17.0.24](https://www.npmjs.com/package/appium-android-driver/v/17.0.24). The comparison uses exact method names and HTTP verb and path pairs. See [the emulator checks](android.md#what-ran-on-the-emulator) for actual behavior.

| Registry | Native Hemium | Pinned driver |
| --- | ---: | ---: |
| `mobile:` methods | 56 | 111 |
| Additional HTTP routes outside the Appium base map | 21 | 49 |

The driver registers 57 HTTP verb and path pairs. Of these, 8 overlap Appium’s base map and are excluded here. HTTP and mobile entries can expose the same operation. A shared name does not establish support for every argument, device model, Android version or error response.

## Options omitted from the native Inspector

| Command | Unadvertised parameters |
| --- | --- |
| `POST /session/:sessionId/appium/app/strings` | `stringFile` |
| `POST /session/:sessionId/appium/device/start_activity` | `appWaitPackage`, `appWaitActivity`, `optionalIntentArguments` |
| `mobile: getAppStrings` | `stringFile` |
| `mobile: installApp` | `checkVersion`, `useSdcard`, `grantPermissions` |
| `mobile: startActivity` | `intent`, `mimeType`, `identifier`, `extras` |
| `mobile: statusBar` | `component` |

## Mobile methods outside the native registry

Names below omit the `mobile:` prefix. Use the optional [external driver](../README.md#use-an-installed-appium-driver) when a test needs other UiAutomator2 features. Device setup and driver restrictions still apply.

- `bluetooth`
- `broadcast`
- `changePermissions`
- `deleteFile`
- `deviceidle`
- `execEmuConsoleCommand`
- `fingerprint`
- `getChromeCapabilities`
- `getClipboard`
- `getContexts`
- `getGeolocation`
- `getMediaStreamCapabilities`
- `getNotifications`
- `getPermissions`
- `gsmCall`
- `gsmSignal`
- `gsmVoice`
- `injectEmulatorCameraImage`
- `installMultipleApks`
- `isMediaProjectionRecordingRunning`
- `listSms`
- `lock`
- `networkSpeed`
- `nfc`
- `performEditorAction`
- `powerAc`
- `powerCapacity`
- `pullFile`
- `pullFolder`
- `pushFile`
- `refreshGpsCache`
- `resetGeolocation`
- `sendSms`
- `sendTrimMemory`
- `sensorGet`
- `sensorSet`
- `setClipboard`
- `setConnectivity`
- `setGeolocation`
- `setStylusHandwriting`
- `shake`
- `shell`
- `startLogsBroadcast`
- `startMediaProjectionRecording`
- `startMediaStream`
- `startScreenStreaming`
- `startService`
- `stopLogsBroadcast`
- `stopMediaProjectionRecording`
- `stopMediaStream`
- `stopScreenStreaming`
- `stopService`
- `toggleGps`
- `unlock`
- `viewportElementRect`

## Additional HTTP routes outside the native registry

- `GET /session/:sessionId/ime/activated`
- `GET /session/:sessionId/ime/active_engine`
- `GET /session/:sessionId/ime/available_engines`
- `GET /session/:sessionId/location`
- `GET /session/:sessionId/log/types`
- `GET /session/:sessionId/network_connection`
- `POST /session/:sessionId/appium/device/finger_print`
- `POST /session/:sessionId/appium/device/get_clipboard`
- `POST /session/:sessionId/appium/device/gsm_call`
- `POST /session/:sessionId/appium/device/gsm_signal`
- `POST /session/:sessionId/appium/device/gsm_voice`
- `POST /session/:sessionId/appium/device/lock`
- `POST /session/:sessionId/appium/device/network_speed`
- `POST /session/:sessionId/appium/device/power_ac`
- `POST /session/:sessionId/appium/device/power_capacity`
- `POST /session/:sessionId/appium/device/send_sms`
- `POST /session/:sessionId/appium/device/toggle_airplane_mode`
- `POST /session/:sessionId/appium/device/toggle_data`
- `POST /session/:sessionId/appium/device/toggle_location_services`
- `POST /session/:sessionId/appium/device/toggle_wifi`
- `POST /session/:sessionId/appium/device/unlock`
- `POST /session/:sessionId/appium/start_recording_screen`
- `POST /session/:sessionId/appium/stop_recording_screen`
- `POST /session/:sessionId/ime/activate`
- `POST /session/:sessionId/ime/deactivate`
- `POST /session/:sessionId/location`
- `POST /session/:sessionId/log`
- `POST /session/:sessionId/network_connection`

[Reproduce the comparison](../CONTRIBUTING.md#android-emulator) with the [registry checker](../tools/android-scope.mjs).

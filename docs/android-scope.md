# Native Android coverage by command name

Compared with the exported maps of [UiAutomator2 10.13.4](https://www.npmjs.com/package/appium-uiautomator2-driver/v/10.13.4) and [Android driver 17.0.24](https://www.npmjs.com/package/appium-android-driver/v/17.0.24). The comparison uses exact method names and HTTP verb and path pairs. See [the emulator checks](android.md#what-ran-on-the-emulator) for actual behavior.

| Registry | Native Hemium | Pinned driver |
| --- | ---: | ---: |
| `mobile:` methods | 91 | 111 |
| Additional HTTP routes outside the Appium base map | 49 | 49 |

The driver registers 57 HTTP verb and path pairs. Of these, 8 overlap Appium’s base map and are excluded here. HTTP and mobile entries can expose the same operation. A shared name does not establish support for every argument, device model, Android version or error response.

## Options omitted from the native Inspector

| Command | Unadvertised parameters |
| --- | --- |
| `POST /session/:sessionId/appium/app/strings` | `stringFile` |
| `POST /session/:sessionId/appium/device/start_activity` | `appWaitPackage`, `appWaitActivity`, `optionalIntentArguments` |
| `mobile: broadcast` | `receiverPermission`, `allowBackgroundActivityStarts` |
| `mobile: getAppStrings` | `stringFile` |
| `mobile: installApp` | `checkVersion`, `useSdcard`, `grantPermissions` |
| `mobile: setGeolocation` | `bearing`, `accuracy` |
| `mobile: startService` | `foreground` |
| `mobile: statusBar` | `component` |
| `mobile: unlock` | `key`, `type`, `strategy`, `timeoutMs` |

## Mobile methods outside the native registry

Names below omit the `mobile:` prefix. Use the optional [external driver](../README.md#use-an-installed-appium-driver) when a test needs other UiAutomator2 features. Device setup and driver restrictions still apply.

- `execEmuConsoleCommand`
- `getChromeCapabilities`
- `getContexts`
- `getMediaStreamCapabilities`
- `getNotifications`
- `injectEmulatorCameraImage`
- `isMediaProjectionRecordingRunning`
- `listSms`
- `resetGeolocation`
- `setStylusHandwriting`
- `shell`
- `startLogsBroadcast`
- `startMediaProjectionRecording`
- `startMediaStream`
- `startScreenStreaming`
- `stopLogsBroadcast`
- `stopMediaProjectionRecording`
- `stopMediaStream`
- `stopScreenStreaming`
- `viewportElementRect`

## Additional HTTP routes outside the native registry

All additional route names are registered. See the emulator checks for supported options and limits.

[Reproduce the comparison](../CONTRIBUTING.md#android-emulator) with the [registry checker](../tools/android-scope.mjs).

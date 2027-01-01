# iOS reference inventory

Generated from [XCUITest 13.17.10](https://www.npmjs.com/package/appium-xcuitest-driver/v/13.17.10) with [WebDriverAgent 17.8.2](https://www.npmjs.com/package/appium-webdriveragent/v/17.8.2).

The adapter registers 122 of 122 mobile names and 30 of 30 driver HTTP verb and path pairs, including overlaps with the base driver. Registration does not establish behavioral parity or a simulator pass. See [iOS testing](ios.md) for limits.

The mac groups require the optional Hemium macOS service and its pinned XCUITest runtime. Other entries run without it. Simulator entries require an explicit simulator UDID. Catalog entries also require operator-selected test apps.

| Mobile method | Upstream handler | Implementation | Upstream required arguments | Upstream optional arguments |
| --- | --- | --- | --- | --- |
| `mobile: tap` | `mobileTap` | gesture | x, y | elementId |
| `mobile: scroll` | `mobileScroll` | gesture |  | name, direction, predicateString, toVisible, distance, elementId |
| `mobile: selectPickerWheelValue` | `mobileSelectPickerWheelValue` | gesture | elementId, order | offset, value, maxAttempts |
| `mobile: sendMemoryWarning` | `mobileSendMemoryWarning` | mac-apps | bundleId |  |
| `mobile: swipe` | `mobileSwipe` | gesture | direction | velocity, elementId |
| `mobile: pinch` | `mobilePinch` | gesture | scale, velocity | elementId |
| `mobile: doubleTap` | `mobileDoubleTap` | gesture |  | elementId, x, y |
| `mobile: twoFingerTap` | `mobileTwoFingerTap` | gesture |  | elementId |
| `mobile: tapWithNumberOfTaps` | `mobileTapWithNumberOfTaps` | gesture |  | numberOfTouches, numberOfTaps, elementId |
| `mobile: touchAndHold` | `mobileTouchAndHold` | gesture | duration | x, y, elementId |
| `mobile: dragFromToForDuration` | `mobileDragFromToForDuration` | gesture | duration, fromX, fromY, toX, toY | elementId |
| `mobile: rotateElement` | `mobileRotateElement` | gesture | rotation, velocity | elementId |
| `mobile: dragFromToWithVelocity` | `mobileDragFromToWithVelocity` | gesture | pressDuration, holdDuration, velocity | fromElementId, toElementId, fromX, fromY, toX, toY |
| `mobile: forcePress` | `mobileForcePress` | gesture |  | x, y, duration, pressure, elementId |
| `mobile: scrollToElement` | `mobileScrollToElement` | gesture | elementId |  |
| `mobile: alert` | `mobileHandleAlert` | input | action | buttonLabel |
| `mobile: setPasteboard` | `mobileSetPasteboard` | simulator | content | encoding |
| `mobile: getPasteboard` | `mobileGetPasteboard` | simulator |  | encoding |
| `mobile: source` | `mobileGetSource` | input |  | format, excludedAttributes |
| `mobile: getAppStrings` | `getStrings` | mac-apps |  | language, stringFile |
| `mobile: getContexts` | `mobileGetContexts` | mac-webkit |  | waitForWebviewMs |
| `mobile: startAutomationSession` | `mobileStartAutomationSession` | mac-webkit |  |  |
| `mobile: stopAutomationSession` | `mobileStopAutomationSession` | mac-webkit |  | closeAllWindows, restorePreviousContext |
| `mobile: installApp` | `mobileInstallApp` | catalog | app | timeoutMs, checkVersion |
| `mobile: isAppInstalled` | `mobileIsAppInstalled` | simulator | bundleId |  |
| `mobile: removeApp` | `mobileRemoveApp` | catalog | bundleId |  |
| `mobile: launchApp` | `mobileLaunchApp` | app | bundleId | arguments, environment, asAppUnderTest |
| `mobile: terminateApp` | `mobileTerminateApp` | app | bundleId |  |
| `mobile: killApp` | `mobileKillApp` | mac-apps | bundleId |  |
| `mobile: queryAppState` | `mobileQueryAppState` | app | bundleId |  |
| `mobile: activateApp` | `mobileActivateApp` | app | bundleId |  |
| `mobile: listApps` | `mobileListApps` | mac-apps |  | applicationType, returnAttributes |
| `mobile: clearApp` | `mobileClearApp` | mac-apps | bundleId |  |
| `mobile: viewportScreenshot` | `getViewportScreenshot` | input |  |  |
| `mobile: viewportRect` | `getViewportRect` | input |  |  |
| `mobile: startPerfRecord` | `mobileStartPerfRecord` | mac-capture |  | timeout, profileName, pid |
| `mobile: stopPerfRecord` | `mobileStopPerfRecord` | mac-capture |  | remotePath, user, pass, method, profileName, headers, fileFieldName, formFields, timeoutMs |
| `mobile: installCertificate` | `mobileInstallCertificate` | mac-testing | content | commonName, isRoot |
| `mobile: removeCertificate` | `mobileRemoveCertificate` | mac-testing | name |  |
| `mobile: listCertificates` | `mobileListCertificates` | mac-testing |  |  |
| `mobile: startLogsBroadcast` | `mobileStartLogsBroadcast` | mac-monitor |  |  |
| `mobile: stopLogsBroadcast` | `mobileStopLogsBroadcast` | mac-monitor |  |  |
| `mobile: batteryInfo` | `mobileGetBatteryInfo` | device |  |  |
| `mobile: performAccessibilityAudit` | `mobilePerformAccessibilityAudit` | device |  | auditTypes |
| `mobile: deviceInfo` | `mobileGetDeviceInfo` | device |  |  |
| `mobile: getDeviceTime` | `mobileGetDeviceTime` | simulator |  | format |
| `mobile: activeAppInfo` | `mobileGetActiveAppInfo` | device |  |  |
| `mobile: deviceScreenInfo` | `getScreenInfo` | device |  |  |
| `mobile: listDisplays` | `mobileListDisplays` | device |  |  |
| `mobile: getPressableButtons` | `mobileGetPressableButtons` | device |  |  |
| `mobile: pressButton` | `mobilePressButton` | device | name | durationSeconds |
| `mobile: rotateDigitalCrown` | `mobileRotateDigitalCrown` | device | delta | velocity |
| `mobile: performHandGesture` | `mobilePerformHandGesture` | device | name |  |
| `mobile: enrollBiometric` | `mobileEnrollBiometric` | mac-sim |  | isEnabled |
| `mobile: sendBiometricMatch` | `mobileSendBiometricMatch` | mac-sim |  | type, match |
| `mobile: isBiometricEnrolled` | `mobileIsBiometricEnrolled` | mac-sim |  |  |
| `mobile: clearKeychains` | `mobileClearKeychains` | mac-sim |  |  |
| `mobile: getPermission` | `mobileGetPermission` | mac-sim | bundleId, service |  |
| `mobile: setPermission` | `mobileSetPermissions` | catalog | access, bundleId |  |
| `mobile: resetPermission` | `mobileResetPermission` | device | service |  |
| `mobile: getAppearance` | `mobileGetAppearance` | device |  |  |
| `mobile: setAppearance` | `mobileSetAppearance` | device | style |  |
| `mobile: getIncreaseContrast` | `mobileGetIncreaseContrast` | simulator |  |  |
| `mobile: setIncreaseContrast` | `mobileSetIncreaseContrast` | simulator | increaseContrast |  |
| `mobile: contentSize` | `mobileGetContentSize` | simulator |  |  |
| `mobile: setContentSize` | `mobileSetContentSize` | simulator | size |  |
| `mobile: getClipboard` | `getClipboard` | input |  | contentType, mode |
| `mobile: setClipboard` | `setClipboard` | input | content | contentType, mode |
| `mobile: siriCommand` | `mobileSiriCommand` | app | text |  |
| `mobile: pushFile` | `mobilePushFile` | mac-files | remotePath, payload |  |
| `mobile: pullFile` | `mobilePullFile` | mac-files | remotePath |  |
| `mobile: pullFolder` | `mobilePullFolder` | mac-files | remotePath |  |
| `mobile: deleteFile` | `mobileDeleteFile` | mac-files | remotePath |  |
| `mobile: deleteFolder` | `mobileDeleteFolder` | mac-files | remotePath |  |
| `mobile: runXCTest` | `mobileRunXCTest` | mac-testing | testRunnerBundleId, appUnderTestBundleId, xctestBundleId | args, testType, env, timeout |
| `mobile: installXCTestBundle` | `mobileInstallXCTestBundle` | mac-testing | xctestApp |  |
| `mobile: listXCTestBundles` | `mobileListXCTestBundles` | mac-testing |  |  |
| `mobile: startXCTestScreenRecording` | `mobileStartXctestScreenRecording` | mac-media |  | fps, codec |
| `mobile: getXCTestScreenRecordingInfo` | `mobileGetXctestScreenRecordingInfo` | mac-media |  |  |
| `mobile: stopXCTestScreenRecording` | `mobileStopXctestScreenRecording` | mac-media |  | remotePath, user, pass, headers, fileFieldName, formFields, method |
| `mobile: pushNotification` | `mobilePushNotification` | mac-sim | bundleId, payload |  |
| `mobile: expectNotification` | `mobileExpectNotification` | device | name | type, timeoutSeconds |
| `mobile: performIoHidEvent` | `mobilePerformIoHidEvent` | device | page, usage, durationSeconds |  |
| `mobile: performIndigoHidEvent` | `mobilePerformIndigoHidEvent` | mac-sim |  | name, page, usage, durationSeconds, pressCount |
| `mobile: configureLocalization` | `mobileConfigureLocalization` | mac-sim |  | keyboard, language, locale |
| `mobile: resetLocationService` | `mobileResetLocationService` | app |  |  |
| `mobile: startNetworkMonitor` | `mobileStartNetworkMonitor` | mac-monitor |  |  |
| `mobile: stopNetworkMonitor` | `mobileStopNetworkMonitor` | mac-monitor |  |  |
| `mobile: startSystemMonitor` | `mobileStartSystemMonitor` | mac-monitor |  | intervalMs |
| `mobile: stopSystemMonitor` | `mobileStopSystemMonitor` | mac-monitor |  |  |
| `mobile: startMediaStream` | `mobileStartMediaStream` | mac-media | kind | codec, fps, bitrate, quality, scale, audio, displayId, batchMs, idleHeartbeatMs, keyFrameIntervalMs |
| `mobile: stopMediaStream` | `mobileStopMediaStream` | mac-media | streamId |  |
| `mobile: getMediaStreamCapabilities` | `mobileGetMediaStreamCapabilities` | mac-media |  |  |
| `mobile: listConditionInducers` | `listConditionInducers` | mac-monitor |  |  |
| `mobile: enableConditionInducer` | `enableConditionInducer` | mac-monitor | conditionID, profileID |  |
| `mobile: disableConditionInducer` | `disableConditionInducer` | mac-monitor |  |  |
| `mobile: updateSafariPreferences` | `mobileUpdateSafariPreferences` | mac-webkit | preferences |  |
| `mobile: calibrateWebToRealCoordinatesTranslation` | `mobileCalibrateWebToRealCoordinatesTranslation` | mac-webkit |  |  |
| `mobile: keys` | `mobileKeys` | input | keys | elementId |
| `mobile: deepLink` | `mobileDeepLink` | app | url | bundleId |
| `mobile: setSimulatedHingeAngle` | `mobileSetSimulatedHingeAngle` | device | angle |  |
| `mobile: getSimulatedHingeAngle` | `mobileGetSimulatedHingeAngle` | device |  |  |
| `mobile: setSimulatedLocation` | `mobileSetSimulatedLocation` | app | latitude, longitude |  |
| `mobile: getSimulatedLocation` | `mobileGetSimulatedLocation` | app |  |  |
| `mobile: resetSimulatedLocation` | `mobileResetSimulatedLocation` | app |  |  |
| `mobile: enableVoiceOver` | `mobileEnableVoiceOver` | device |  |  |
| `mobile: disableVoiceOver` | `mobileDisableVoiceOver` | device |  |  |
| `mobile: isVoiceOverEnabled` | `mobileIsVoiceOverEnabled` | device |  |  |
| `mobile: voiceOverMove` | `mobileVoiceOverMove` | device | direction |  |
| `mobile: voiceOverCurrentSpeech` | `mobileVoiceOverCurrentSpeech` | device |  |  |
| `mobile: shake` | `mobileShake` | mac-sim |  |  |
| `mobile: startScreenRecording` | `mobileStartScreenRecording` | mac-capture |  | videoType, videoQuality, videoFps, videoFilters, videoScale, pixelFormat, forceRestart, timeLimit, hardwareAcceleration, remotePath, user, pass, headers, fileFieldName, formFields, method |
| `mobile: stopScreenRecording` | `mobileStopScreenRecording` | mac-capture |  | remotePath, user, pass, headers, fileFieldName, formFields, method |
| `mobile: startAudioRecording` | `startAudioRecording` | mac-capture | audioInput | timeLimit, audioCodec, audioBitrate, audioChannels, audioRate, forceRestart |
| `mobile: stopAudioRecording` | `stopAudioRecording` | mac-capture |  |  |
| `mobile: hideKeyboard` | `mobileHideKeyboard` | input |  | keys |
| `mobile: isKeyboardShown` | `isKeyboardShown` | input |  |  |
| `mobile: lock` | `lock` | app |  | seconds |
| `mobile: unlock` | `unlock` | app |  |  |
| `mobile: isLocked` | `isLocked` | app |  |  |
| `mobile: backgroundApp` | `background` | app |  | seconds |
| `mobile: simctl` | `mobileSimctl` | simulator | command | args, timeout |

| Driver route | Upstream handler | Implementation |
| --- | --- | --- |
| `GET /session/:sessionId/window/:windowhandle/size` | `getWindowSize` | adapter |
| `POST /session/:sessionId/element/:elementId/submit` | `submit` | mac |
| `POST /session/:sessionId/keys` | `keys` | adapter |
| `GET /session/:sessionId/element/:elementId/location` | `getLocation` | adapter |
| `GET /session/:sessionId/element/:elementId/location_in_view` | `getLocationInView` | adapter |
| `GET /session/:sessionId/element/:elementId/size` | `getSize` | adapter |
| `POST /session/:sessionId/appium/device/shake` | `mobileShake` | mac |
| `POST /session/:sessionId/appium/device/hide_keyboard` | `hideKeyboard` | adapter |
| `POST /session/:sessionId/appium/device/lock` | `lock` | adapter |
| `POST /session/:sessionId/appium/device/unlock` | `unlock` | adapter |
| `POST /session/:sessionId/appium/device/is_locked` | `isLocked` | adapter |
| `POST /session/:sessionId/appium/start_recording_screen` | `startRecordingScreen` | mac |
| `POST /session/:sessionId/appium/stop_recording_screen` | `stopRecordingScreen` | mac |
| `POST /session/:sessionId/appium/device/app_state` | `queryAppState` | adapter |
| `POST /session/:sessionId/appium/simulator/touch_id` | `touchId` | adapter |
| `POST /session/:sessionId/appium/simulator/toggle_touch_id_enrollment` | `toggleEnrollTouchId` | mac |
| `POST /session/:sessionId/appium/app/background` | `background` | adapter |
| `POST /session/:sessionId/appium/app/strings` | `getStrings` | mac |
| `POST /session/:sessionId/appium/element/:elementId/value` | `setValueImmediate` | adapter |
| `POST /session/:sessionId/appium/device/get_clipboard` | `getClipboard` | adapter |
| `POST /session/:sessionId/appium/device/set_clipboard` | `setClipboard` | adapter |
| `POST /session/:sessionId/log` | `getLog` | mac |
| `GET /session/:sessionId/log/types` | `getLogTypes` | mac |
| `GET /session/:sessionId/location` | `getGeoLocation` | adapter |
| `POST /session/:sessionId/location` | `setGeoLocation` | adapter |
| `GET /session/:sessionId/context` | `getCurrentContext` | adapter |
| `POST /session/:sessionId/context` | `setContext` | adapter |
| `GET /session/:sessionId/contexts` | `getContexts` | adapter |
| `GET /session/:sessionId/rotation` | `getRotation` | adapter |
| `POST /session/:sessionId/rotation` | `setRotation` | adapter |

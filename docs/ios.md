# iOS automation

The experimental Blood adapter connects to a running Appium WebDriverAgent (WDA). It handles one native XCUITest session per listener. The operator starts WDA and owns its lifecycle. Keep both listeners on loopback and use a dedicated test device. Clients can control that device and read its screen.

[Review one macOS batch](ios-grok.md) · [Command inventory](ios-scope.md) · [Pinned upstream tests](ios-reference.md)

## Attach to WDA

Start a dedicated WDA runner, then launch Hemium. This example assumes WDA listens on port 8100 and the fixture is already installed.

```sh
./hemium --ios-wda-port 8100
```

From another terminal, create a session. Use your installed app's bundle ID.

```sh
curl -sS http://127.0.0.1:4723/session -H 'Content-Type: application/json' \
  -d '{"capabilities":{"alwaysMatch":{"platformName":"iOS","appium:automationName":"XCUITest","appium:bundleId":"org.hemium.fixture","appium:noReset":true}}}'
```

Use the returned value.sessionId for requests such as GET /session/{id}/source. End with DELETE /session/{id}. Direct WDA mode supports native contexts only. It does not provision WDA, download apps, manage signing or launch Safari.

## Optional simulator controls

On macOS, supply the exact UDID of the booted disposable simulator running WDA. Use the same UDID in client capabilities. Verify this pairing yourself before enabling app or permission changes.

```sh
./hemium --ios-wda-port 8100 --ios-simulator "$UDID" \
  --ios-apps '{"org.hemium.fixture":"/absolute/path/Fixture.app"}'
```

The simulator flag enables scoped simctl commands and plaintext pasteboard operations. The optional catalog enables three more commands. Pass the catalog bundle ID as `app` to `mobile: installApp` and as `bundleId` to `mobile: removeApp` and `mobile: setPermission`. Removal can delete app data. Permission changes support a subset of privacy services and can partially apply if simctl fails. See [the allowlist](../src/ios_simulator.blood). Never register personal apps.

## Enable the macOS device service

The [inventory](ios-scope.md) covers all 122 mobile names and 30 driver HTTP method/path pairs in XCUITest 13.17.10. These counts describe command implementations across configurations. Some commands require a physical device, some require a simulator, and some require a web context. They cannot all succeed on one device.

| Configuration | Mobile names | HTTP routes |
| --- | ---: | ---: |
| Blood and dedicated WDA | 59 | 22 |
| Add a simulator UDID | 68 | 22 |
| Add a simulator app catalog | 71 | 22 |
| Add the device service to the preceding configuration | 122 | 30 |

Blood handles the public API, validation, session isolation and routing. The 51 additional mobile commands and eight routes use [JavaScript handlers](../tools/ios-services) and the pinned XCUITest runtime. This mode requires Node. The service creates the WDA session and owns its cleanup. Blood sends native commands directly to the same WDA session. The service handles context changes and WebKit operations. It uses the upstream device libraries for simulator controls, RemoteXPC, XCTest, recording and media. Do not run another automation session on that WDA instance.

On a Mac with Node 24.19+ in the 24.x line, point PREFIX at a dedicated npm directory. This example assumes a disposable booted simulator, WDA on port 8100 and an installed test app.

```sh
npm install --prefix "$PREFIX" --no-save --ignore-scripts \
  appium@4.2.0 appium-xcuitest-driver@13.17.10 appium-webdriveragent@17.8.2
node tools/ios-services.mjs "$PREFIX" 4725 "$UDID" 8100
```

In another terminal with the same simulator UDID, start Hemium and use the session request above.

```sh
./hemium --ios-wda-port 8100 --ios-services-port 4725 --ios-simulator "$UDID" \
  --ios-apps '{"org.hemium.fixture":"/absolute/path/Fixture.app"}'
```

Use this mode only with trusted clients and isolated test devices. Clients can change device settings, read and delete device files, clear app data and keychains, and modify certificate trust. The simulator app catalog limits the three commands described above. Other service operations have broader device access. Never expose either port to a network. Shut down the session before stopping the helper.

- For real devices, omit the simulator flags and use the physical UDID in the helper. Supply a local WDA tunnel. Device-only features may require pairing, a RemoteXPC tunnel, Developer Mode and compatible OS versions. Certificate deployment uses the device client. The temporary browser installation fallback is limited to simulator loopback.
- For `installXCTestBundle`, supply the service with a final JSON argument mapping names to absolute local runner .app or .ipa paths. Use a catalog name as `xctestApp`. Client-selected host paths and downloaded runners are disabled.
- Audio, simulator profiling, legacy real-device recording access and server logs have separate opt-ins. Set only the required names in the helper's comma-separated `HEMIUM_IOS_FEATURES` environment variable. Supported names are `audio_record`, `perf_record`, `xctest_screen_record` and `get_server_logs`. Audio and screen capture may require FFmpeg and host permissions. Recording results use Base64. Remote uploads are disabled.
- Request `webSocketUrl: true` to use BiDi status and event subscriptions for media and monitors. This is a subset of BiDi. For syslog, call `mobile: startLogsBroadcast` and connect to `/ws/session/{id}/appium/device/syslog`. Stop the broadcast before deleting the session.
- Service sessions attach to installed apps with no reset. Full reset, browser startup, WDA provisioning and arbitrary upstream capabilities remain outside this mode. The [external driver mode](../README.md#connect-to-a-platform-driver) remains available for comparison.

## Portable verification

```sh
blood test --offline --frozen -k ios_
python3 -B tools/ios_contract.py ./hemium
node tools/ios-scope.mjs "$PREFIX" --check
python3 -B tools/ios_contract.py ./hemium "$PREFIX"
node tools/ios-services-test.mjs "$PREFIX" ./hemium
```

The loopback peer is a test double. With the npm prefix, the suite also checks emitted routes against Objective-C WDA declarations. The device-host test uses the actual XCUITest router with simulated Apple APIs. It includes expected rejections for unavailable hardware, unsupported contexts and disabled features. These checks cannot verify UI behavior, Xcode builds, simulator utilities or hardware. Use the macOS batch for simulator results.

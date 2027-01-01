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

Use the returned value.sessionId for requests such as GET /session/{id}/source. End with DELETE /session/{id}. The native adapter supports native contexts only. It does not provision WDA, download apps, manage signing or launch Safari.

## Optional simulator controls

On macOS, supply the exact UDID of the booted disposable simulator running WDA. Use the same UDID in client capabilities. Verify this pairing yourself before enabling app or permission changes.

```sh
./hemium --ios-wda-port 8100 --ios-simulator "$UDID" \
  --ios-apps '{"org.hemium.fixture":"/absolute/path/Fixture.app"}'
```

The simulator flag enables scoped simctl commands and plaintext pasteboard operations. The optional catalog enables three more commands. Pass the catalog bundle ID as `app` to `mobile: installApp` and as `bundleId` to `mobile: removeApp` and `mobile: setPermission`. Removal can delete app data. Permission changes support a subset of privacy services and can partially apply if simctl fails. See [the allowlist](../src/ios_simulator.blood). Never register personal apps.

## Coverage and fallback

The [inventory](ios-scope.md) tracks 122 mobile names and 30 additional HTTP method/path pairs from XCUITest 13.17.10. Hemium registers up to 71 and 22 respectively. Some options and errors differ. Hardware-specific commands still depend on WDA and device support. For WebKit contexts, real-device services, file transfer, recording and other external rows, start a separate server using the upstream driver for the entire session.

```sh
node tools/driver-host.mjs "$PREFIX" appium-xcuitest-driver 4724
# In another terminal
./hemium --driver-ports '{"XCUITest":4724}'
```

Use a trusted npm prefix containing the packages pinned in [the batch script](../tools/ios-batch.sh). Supply normal upstream capabilities. There is no mid-session switch.

## Portable verification

```sh
blood test --offline --frozen -k ios_
python3 -B tools/ios_contract.py ./hemium
node tools/ios-scope.mjs "$PREFIX" --check
python3 -B tools/ios_contract.py ./hemium "$PREFIX"
```

The loopback peer is a test double. With the npm prefix, the suite also checks emitted routes against Objective-C WDA declarations. These checks cannot verify UI behavior, Xcode builds, simulator utilities or hardware. Use the macOS batch for simulator results.

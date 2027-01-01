# Hemium

**Beta** · [Android setup](docs/android.md) · [iOS setup](docs/ios.md) · [Compatibility](docs/compatibility.md) · [Contributing](CONTRIBUTING.md)

Hemium is an Appium-compatible mobile automation server written in [Blood](https://github.com/anomalyco/blood). Point your WebDriver client at `http://127.0.0.1:4723` to automate Android and iOS apps.

## Benchmarks vs [Appium 4.2.0](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7)

Hemium used **under 10 MiB of server RAM** in both tests and started **22.4× faster on Android**. The iOS test used direct WebDriverAgent (WDA).

| Test environment | Metric | Hemium | Appium | Difference |
| --- | --- | ---: | ---: | ---: |
| Android 17 emulator | Server RAM | **9.58 MiB** | 187.85 MiB | **94.9% less** |
| | Server startup | **56 ms** | 1,265 ms | **22.4× faster** |
| iOS 27.2 Simulator · direct WDA | Server RAM | **7.55 MiB** | 253.76 MiB | **97.0% less** |
| | Server startup | **207 ms** | 693 ms | **3.3× faster** |

Medians from two launches per configuration. RAM is host server RSS after the test, excluding the emulator, Simulator and WDA. Enabling the [optional iOS device service](docs/ios.md#enable-the-macos-device-service) brought combined server and helper RSS to **255.88 MiB**.

Form tests took similar time on both servers.

[Android results](docs/benchmarks/android-17.md) · [iOS results](docs/benchmarks/ios-27-2.md) · [Run a session](#run-a-session)

## Beta coverage

Hemium implements **233 platform-specific `mobile:` command entries** across the two pinned drivers. A command shared by Android and iOS counts once per platform. Availability depends on the device and server configuration.

| Platform | Command inventory | Verified behavior |
| --- | --- | --- |
| Android · UiAutomator2 10.13.4 | [111/111 mobile commands](docs/android-scope.md) and 49 additional HTTP routes | [Android 15 emulator](docs/android.md#what-ran-on-the-emulator) succeeded on 109 commands and all 49 routes. The image lacked NFC and returned the expected geolocation reset error. |
| iOS · XCUITest 13.17.10 | [122/122 mobile commands](docs/ios-scope.md) and 30 driver HTTP routes | [iOS 27 Simulator](docs/ios.md#iphone-simulator-results) passed 59/59 cases across four modes, including 16 upstream baseline cases. The suite covers 16 distinct case groups. |

**Node.js is optional.** Android uses ADB and UiAutomator2. Direct iOS sessions use WebDriverAgent. Both run without a Node server. The [macOS device service](docs/ios.md#enable-the-macos-device-service) uses Node.js and the pinned XCUITest runtime for 51 more iOS commands and eight of the 30 routes.

Physical phones remain unverified. Check the [compatibility guide](docs/compatibility.md) for supported options, BiDi behavior and plugin limits before migrating a suite.

## Choose a session

| Goal | Start Hemium after setup |
| --- | --- |
| Try the built-in Fake app without a device | `./hemium` |
| [Automate an Android emulator](docs/android.md#start-a-server) with the matching instrumentation APKs | `./hemium --android-device emulator-5554` |
| [Attach to a running WebDriverAgent](docs/ios.md#attach-to-wda) on loopback | `./hemium --ios-wda-port 8100` |
| [Forward sessions to installed drivers](#connect-to-a-platform-driver) | `./hemium --driver-ports '{"UiAutomator2":4724,"XCUITest":4725}'` |

## Run a session

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang 16 or newer, and Git. The steps below build on Linux x86-64. The [iPhone Simulator batch](CONTRIBUTING.md#iphone-simulator) builds on Apple Silicon macOS. The package manifest pins the compiler and the lockfile pins all dependencies.

```sh
git clone https://github.com/explise/hemium.git
cd hemium
blood pkg fetch
git diff --exit-code -- package.lock
BLOOD_CPU=generic blood build --release --offline --frozen -o hemium
./hemium
```

The server listens on IPv4 loopback, port 4723. This example uses the built-in Fake app. Run it from another terminal with Python 3. It creates a session, finds a text input, writes a value, reads it back, and deletes the session even if an assertion fails.

```python
import json
from urllib.request import Request, urlopen

def call(method, path, data=None):
    body = None if data is None else json.dumps(data).encode()
    request = Request("http://127.0.0.1:4723" + path, data=body, method=method,
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=5) as response:
        return json.load(response)["value"]

caps = {"platformName": "Fake", "appium:automationName": "Fake", "webSocketUrl": True}
session = call("POST", "/session", {"capabilities": {"alwaysMatch": caps}})
path = "/session/" + session["sessionId"]
try:
    print(session["capabilities"]["webSocketUrl"])
    element = call("POST", path + "/element", {"using": "id", "value": "input"})
    target = path + "/element/" + element["element-6066-11e4-a52e-4f735466cecf"]
    call("POST", target + "/click", {})
    call("POST", target + "/value", {"text": "Hello, Blood"})
    assert call("GET", target + "/text") == "Hello, Blood"
finally:
    call("DELETE", path)
```

## Configure a test

The default [XML application](src/fixture.blood) and one-pixel screenshot are built in. To supply your own files, use `--fixture app.xml --screenshot screen.png`. For a collection, use `--fixtures '{"signup":"signup.xml","cart":"cart.zip"}'`. Select a named fixture with the `appium:app` capability. The server loads those files at startup. Set `appium:strictFake` to `true` to match the published Fake driver's responses more closely, including unsupported-command errors. The default simulator provides extra commands.

Save the following as `server.yaml` to mount the server at `/wd/hub` and enable two of the built-in plugins.

```yaml
server:
  base-path: /wd/hub
  use-plugins:
    - images
    - storage
  log-format: json
```

```sh
./hemium --config server.yaml --show-config
./hemium --config server.yaml
```

JSON configuration also works. Flags override file values. Use `./hemium --help` for the command list, `./hemium --show-build-info` for the target revision, and `./hemium plugin list` for built-in plugins.

## Connect to a platform driver

Start each external WebDriver on its own loopback port with the default `/` base path. To route sessions by `appium:automationName`, run the following command.

```sh
./hemium --driver-ports '{"UiAutomator2":4724,"XCUITest":4725}'
```

You can also use `--driver-port 4724` as a default for non-Fake sessions. Hemium maps session IDs, forwards custom commands, and relays compatible BiDi connections. The operator manages the downstream software and device access. `./hemium setup mobile --dry-run` prints a setup plan without installing packages.

### Use an installed Appium driver

The optional [driver host](tools/driver-host.mjs) loads one trusted Appium 4 driver with Node.js. The following example uses Node 24.22.1, a configured [Android SDK and JDK](https://github.com/appium/appium-uiautomator2-driver) and an Android emulator. Start this process in a separate terminal from the repository root.

```sh
./hemium driver install uiautomator2@10.13.4 --prefix ./node-drivers
./hemium driver doctor uiautomator2 --prefix ./node-drivers
node tools/driver-host.mjs ./node-drivers appium-uiautomator2-driver 4724
```

Then run `./hemium --driver-ports '{"UiAutomator2":4724}'`. Point your client at Hemium on port 4723 and request `platformName: Android`, `appium:automationName: UiAutomator2` and the intended emulator's `appium:udid`. Inspector reads the installed driver’s command maps for that session. In the Android 15 check, UiAutomator2 10.13.4 advertised 111 mobile methods and 57 HTTP mappings, including eight base routes. The external smoke test exercised Settings, native element bounds, screenshots, image lookup and scrolling. End the session before stopping the processes. See the [Android check](CONTRIBUTING.md#android-emulator) for a complete client example.

Choose a new directory for each driver. Hemium runs npm with package scripts disabled, pins the host dependencies and checks the installed driver metadata. Use `--dry-run` to see the npm arguments or `--offline` to install from a populated npm cache. To install a scoped driver by package name, use `--source=npm`. Run `./hemium driver list --prefix ./node-drivers` to inspect it. The doctor command checks package metadata and host versions. It does not run the driver's own checks or test the Android SDK.

To refresh a Hemium-managed prefix, stop its driver host and run `./hemium driver update uiautomator2 --prefix ./node-drivers`. Use `driver uninstall uiautomator2 --prefix ./node-drivers` to remove that managed directory. Preview either operation with `--dry-run`. Keep unrelated files outside the prefix.

The host runs the installed package with your account's permissions. Use only trusted packages. It binds to IPv4 loopback and creates a fresh driver instance for each session. For overlapping device sessions choose separate devices and driver-specific ports, such as `appium:systemPort` on Android. The operator manages the packages and devices. Node plugins are unsupported.

## Check a build

```sh
bash tools/check.sh --release
```

The check script runs uncached Blood tests, builds a temporary server and uses Python 3.9+ to test it over loopback. With the `openssl` command available it also checks HTTPS and BiDi over WSS. Blood's TLS library is experimental and unaudited. Keep TLS tests local.

[CONTRIBUTING.md](CONTRIBUTING.md) covers the optional Appium Python client, WebdriverIO, original upstream assertions and comparison with the published Fake driver. The main test suite runs without a phone or emulator.

### Test reports

- The release suite at `db0b200` passed 1,396 Blood tests. The [native test inventory](docs/upstream-tests.md) maps related tests to upstream files.
- The [Appium unit report](docs/unit-results.md) records 3,114 selected TypeScript cases passed and two skipped. The [scope report](docs/unit-scope.md) explains which assertions were selected.
- The [HTTP](docs/fake-http.md) and [BiDi](docs/fake-bidi.md) comparisons show where Hemium and Appium's Fake drivers differ, including errors and unsupported operations.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for Appium attribution. Hemium is independent of the Appium project.

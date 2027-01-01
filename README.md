# Hemium

Hemium is an experimental [Blood](https://github.com/anomalyco/blood) port of the [Appium 4.2.0 server](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). Use a standard WebDriver client to control an Android app or run a simulated app. The native server runs without Node.js.

**[Control Android over ADB](docs/android.md)** with `./hemium --android-device emulator-5554` and the matching UiAutomator2 APKs. The Blood server runs on the desktop. UiAutomator2 runs on the device. The [emulator check](CONTRIBUTING.md#android-emulator) uses Android 15, the Appium Python client, Android Settings and a small test app. The [emulator results](docs/android.md#what-ran-on-the-emulator) cover 109 of 111 registered mobile methods and all 49 additional HTTP routes. The emulator lacked NFC and returned the expected geolocation reset error. WebView automation used ChromeDriver. The [command inventory](docs/android-scope.md) lists remaining gaps. Physical phones remain unverified.

**[iOS via WebDriverAgent](docs/ios.md)** is experimental. The Blood adapter and optional macOS device service implement the 122 mobile commands and 30 driver HTTP routes in XCUITest 13.17.10 across configurations. Local checks use simulated Apple APIs. Simulator and physical device behavior remain unverified. See the [command inventory](docs/ios-scope.md) and [macOS batch review](docs/ios-grok.md). For other drivers, connect to a local WebDriver endpoint or use the optional Node host.

The [compatibility guide](docs/compatibility.md) describes the supported commands, plugins, limits and remaining gaps. The [original test results](docs/unit-results.md) show which TypeScript cases ran against Blood. The [unit-test scope report](docs/unit-scope.md) counts original declarations and links to gaps. The [test inventory](docs/upstream-tests.md) separately maps upstream files to related native tests. The [HTTP comparison](docs/fake-http.md) and [BiDi comparison](docs/fake-bidi.md) show how each Fake driver responded to the same requests, including shared errors and differences.

## Run a session

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang 16 or newer, and Git. Linux x86-64 is the verified build target. The package manifest pins the compiler and the lockfile pins all dependencies.

```sh
git clone https://github.com/explise/hemium.git
cd hemium
blood pkg fetch
git diff --exit-code -- package.lock
BLOOD_CPU=generic blood build --release --offline --frozen -o hemium
./hemium
```

The server listens on IPv4 loopback, port 4723. In another terminal, run this example with Python 3. It creates a session, finds a text input, writes a value, reads it back, and deletes the session even if an assertion fails.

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

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for Appium attribution. Hemium is independent of the Appium project.

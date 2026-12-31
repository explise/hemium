# Hemium

Hemium is an experimental [Blood](https://github.com/anomalyco/blood) port of the [Appium 4.2.0 server](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). Run a native WebDriver server and a simulated application in one process. Use a regular WebDriver client to test sessions, element interactions, alerts, frames, settings and BiDi events. The executable runs without Node.js.

**For Android or iOS**, connect Hemium to an existing local driver. The device driver and platform tools run separately. Device compatibility is unverified. Hemium implements part of Appium's behavior and does not load arbitrary npm extensions.

The [compatibility guide](docs/compatibility.md) describes the supported commands, plugins, limits and remaining gaps. The [test inventory](docs/upstream-tests.md) links individual Appium suites to related Blood tests.

## Run a session

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang 16 or newer, and Git. Linux x86-64 is the verified build target. The package manifest pins the compiler and the lockfile pins all dependencies.

```sh
git clone https://github.com/explise/hemium.git
cd hemium
blood pkg fetch --frozen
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

The default [XML application](src/fixture.blood) and one-pixel screenshot are built in. To supply your own files, use `--fixture app.xml --screenshot screen.png`. For a collection, use `--fixtures '{"signup":"signup.xml","cart":"cart.zip"}'`. Select a named fixture with the `appium:app` capability. The server loads those files at startup.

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

You can also use `--driver-port 4724` as a default for non-Fake sessions. Hemium maps session IDs, forwards custom commands, and relays compatible BiDi connections. The operator manages the downstream software, including device access and driver installation. `./hemium setup mobile --dry-run` prints a setup plan without installing packages.

## Check a build

```sh
bash tools/check.sh --release
```

The check script runs uncached Blood tests, builds a temporary server and uses Python 3.9+ to test it over loopback. With the `openssl` command available it also checks HTTPS and BiDi over WSS. Blood's TLS library is experimental and unaudited. Keep TLS tests local.

[CONTRIBUTING.md](CONTRIBUTING.md) covers the optional Appium Python client, WebdriverIO, original upstream assertions and comparison with the published Fake driver. No phone or emulator is needed for those checks.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for Appium attribution. Hemium is independent of the Appium project.

# Hemium

Hemium is an experimental [Blood](https://github.com/anomalyco/blood) port of the [Appium 4.2.0 server](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7). It builds into a native WebDriver server with an in-process Fake driver. You can use it to exercise HTTP clients, experiment with WebDriver BiDi, or put a Hemium session in front of an existing local WebDriver.

**Compatibility is partial.** The route tables match Appium's snapshots for 131 HTTP routes and 67 BiDi commands. Those tables describe the protocol. What a session can actually do depends on its driver. See the [implementation notes](docs/compatibility.md) and [upstream test inventory](docs/upstream-tests.md).

## Run a session

Install [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28), Clang 16 or newer, and Git. Linux x86-64 is the verified build target. The package manifest pins the compiler and the lockfile pins all dependencies.

```sh
git clone https://github.com/explise/hemium.git
cd hemium
blood pkg fetch --frozen
blood build --release --offline -o hemium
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

## Configure the server

```sh
./hemium --help
./hemium driver list
./hemium plugin list
./hemium --base-path /wd/hub --use-plugins images,storage
```

You can supply a startup XML fixture with `--fixture FILE` and a PNG with `--screenshot FILE`. The bundled [example application](src/fixture.blood) works without either flag.

To use a separate driver already listening at `http://127.0.0.1:4724`, start Hemium with `./hemium --driver-port 4724`. Non-Fake sessions go to that endpoint. A driver that returns a loopback WebSocket URL on the same port also supports BiDi through Hemium. The operator manages the downstream driver, device, and automation runtime. Hemium does not install UiAutomator2, XCUITest, or npm extensions.

## Verify a checkout

```sh
blood test --offline
python3 tools/smoke.py ./hemium
```

The smoke client starts temporary loopback listeners, checks HTTP, BiDi, storage uploads, and forwarding to a simulated WebDriver, and shuts the listeners down. It requires Python 3.9+ and no third-party modules. It needs no phone, emulator, or existing server.

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Changes to the protocol tables can be checked against both upstream snapshots. The [test inventory](docs/upstream-tests.md) lists remaining work by source file.

Apache-2.0, with upstream attribution in [NOTICE](NOTICE). Hemium is independent of the Appium project.

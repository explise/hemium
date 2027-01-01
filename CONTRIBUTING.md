# Contributing to Hemium

Start from an observable behavior in the [upstream inventory](docs/upstream-tests.md). Link the upstream source or issue, add a test of public behavior and keep generated tables separate from handwritten code. Read the [compatibility guide](docs/compatibility.md) for the boundaries of each driver.

## Local checks

The manifest pins Blood 0.0.28 and the lockfile pins all dependencies. On Linux x86-64, the [compiler archive](https://github.com/anomalyco/blood/releases/download/v0.0.28/blood-0.0.28-linux-x86_64.tar.gz) has SHA-256 `6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b`. Keep the compiler, standard library store and bundled tools together. Install Clang 16 or newer, Git and Python 3.9+.

```sh
blood pkg fetch
git diff --exit-code -- package.lock
blood check --offline --frozen
blood test --offline --frozen -k subscriptions
bash tools/check.sh
```

Use `bash tools/check.sh --release` for the uncached release suite and a portable CPU target. The script defaults to two compiler jobs and two threads. It builds a temporary executable, runs the loopback checks, and removes the executable. The [scheduling check](tools/driver_queue.py) blocks one simulated device command and verifies progress on a second session, queue order and retry coalescing. If `openssl` is on the path, the HTTPS check creates a temporary identity, verifies a client connection and checks listener cleanup. Its test key stays in a temporary directory.

After the Fake driver and its dependencies have been cached by npm, run `python3 -B tools/driver_install.py ./hemium --cached` to verify a complete offline installation in a temporary directory. The default check exercises the preview and, when npm is available, an existing directory and an empty cache.

## Client integration

Use a clean, trusted [Appium checkout at the pinned commit](https://github.com/appium/appium/tree/2d6de5e09b2faf968e8ff7f733388845f205b5c7), Python 3.10+ and Node 24.22.1. These extra packages are test dependencies. Run this block in Bash from the Hemium repository. The subshell keeps the Python environment and package prefixes temporary.

```sh
(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  git init -q "$scratch/appium"
  git -C "$scratch/appium" fetch --depth 1 https://github.com/appium/appium.git 2d6de5e09b2faf968e8ff7f733388845f205b5c7
  git -C "$scratch/appium" checkout --detach FETCH_HEAD
  python3 -m venv "$scratch/python"
  source "$scratch/python/bin/activate"
  python -m pip install Appium-Python-Client==6.8.8 selenium==4.55.0
  npm install --prefix "$scratch/wdio" --ignore-scripts --no-save --no-audit --no-fund webdriverio@10.3.0 sharp@0.35.6 typescript@6.0.3
  npm install --prefix "$scratch/reference" --ignore-scripts --no-save --no-audit --no-fund \
    appium@4.2.0 @appium/fake-driver@7.1.1 @appium/base-driver@11.1.0 @appium/http-server@1.1.0 axios@1.23.0 ws@8.23.4 opencv-bindings@4.5.5
  bash tools/check.sh --release --clients "$scratch/appium" "$scratch/wdio" "$scratch/reference"
)
```

To skip the published driver and server comparisons, omit the last argument to `check.sh` and install `axios@1.23.0 ws@8.23.4 opencv-bindings@4.5.5` in the WebdriverIO prefix instead of installing the Appium packages. The following runners exercise native functions and the server. The check runs one unit group at a time and verifies the [recorded results](docs/unit-results.md), including source ranges.

| Runner | What it exercises |
| --- | --- |
| [Unit suites](tools/upstream-unit.mjs) | Original assertions from digest-pinned TypeScript suites call a separately built [Blood entry point](tools/unit_api.blood) with JSON arguments. The adapter maps JavaScript errors, mutations and symbols. No test-only endpoint is exposed by the server. |
| [Appium Python client](tools/appium_client.py) | Session creation, timeouts, settings, interactions, alerts, frames and isolation across overlapping and replacement sessions. The timeout check reads the wire value directly because Appium includes `command` alongside standard W3C fields. |
| [Fake driver suites](tools/upstream-fake.mjs) | Five SHA-256-checked TypeScript suites from Appium with their original fixtures, assertions and skip markers. A session helper connects WebdriverIO to Hemium. The same cases can be rerun through the published Fake driver using the optional [driver host](tools/driver-host.mjs). |
| [Server and plugin suites](tools/upstream-server.mjs) | HTTP-facing sections from Appium's driver and plugin suites, pinned by file digest and line ranges. The adapter starts the compiled server and uses a local HTTP client. It omits a Node prototype stub and uses a wire-level driver clock check in place of one class metadata assertion. |
| [Navigation and element lookup](tools/upstream-navigation.mjs) | Appium's synthetic downstream server and wire assertions, with and without the images plugin. Native cases check local validation and dispatch. Internal Node plugin counters and proxy avoidance lists are outside this harness. |
| [Image and storage suites](tools/upstream-plugins.mjs) | Original image element and storage assertions, plus the OpenCV suite over `compare_images`. The adapter maps HTTP errors to the expected exception classes and wraps arrays in the helper's `multiple` field. Sharp is used only by the upstream test harness. |

The Fake suites follow the order in [Appium's driver test file](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/e2e/driver.e2e.spec.ts#L355-L361). A separate Hemium test leaves a dialog open while starting a second session, then replaces the first and checks the remaining session and its custom data. It runs against the native Fake driver and, when configured, the published driver through the host. The three marked skips belong to the upstream alerts suite.

When the reference prefix is present the check also starts the published Appium server and the native Hemium server in turn. [HTTP](tools/compare-http.mjs) and [BiDi](tools/compare-bidi.mjs) compare their normalized responses and verify the committed [HTTP](docs/fake-http.md) and [BiDi](docs/fake-bidi.md) reports. To inspect a change, run either Node script with the Appium checkout, Hemium binary and reference prefix as arguments, followed by `--verbose`. Use `--write` only after reviewing each changed response. These scripts use an isolated Appium home and offline npm resolution. Both run again with `--strict-fake` to require a match for every sampled command, including shared unsupported responses.

### Run just the original unit tests

With the pinned Appium checkout available, set `APPIUM_CHECKOUT` to its directory. These tests need Node 24.22.1 and the Blood dependencies. The standalone run uses pinned Axios, WebSocket and OpenCV test dependencies. It needs local loopback sockets for the upload checks. No emulator or Appium server is required. The adapters check each source file’s digest before importing selected lines. The entry point accepts one JSON call at a time and runs outside the HTTP server.

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  npm install --prefix "$tmp" --ignore-scripts --no-save --no-audit --no-fund axios@1.23.0 ws@8.23.4 opencv-bindings@4.5.5
  export APPIUM_PREFIX="$tmp" OPENCV_PREFIX="$tmp"
  blood build hemium.unit_api.main --offline --frozen --dev -o "$tmp/unit-api"
  node tools/upstream-unit.mjs "$APPIUM_CHECKOUT" "$tmp/unit-api" caps
  node tools/unit-report.mjs "$APPIUM_CHECKOUT" "$tmp/unit-api" --check
)
```

Replace `caps` with any adapter name in the report for individual case output. After changing the selection, review `--print` and regenerate the results with `--write`. A failed, empty or cancelled group stops generation. Keep original assertions unchanged and translate missing behavior in Blood.

### Unit-test scope

The [scope report](docs/unit-scope.md) compares the ranges in the [runtime report](docs/unit-results.md) with direct test declarations in all 170 pinned upstream unit files. Run it after updating the runtime report. Keep the same `APPIUM_CHECKOUT` as above.

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  npm install --prefix "$tmp" --ignore-scripts --no-save --no-audit --no-fund typescript@6.0.3
  node tools/unit-scope.mjs "$APPIUM_CHECKOUT" "$tmp" --check
)
```

Use `--print` to inspect a change and `--write` to regenerate the file. A loop can produce many cases from one declaration. A selected declaration can also be skipped or inside a conditional branch.

## Android emulator

Use a booted, unlocked **disposable emulator**. The native check installs two UiAutomator2 APKs and a small [test app](tools/android-fixture). It launches Android Settings, operates the form, changes orientation and opens the notification shade. Use the default AOSP keyboard, enable the on-screen keyboard and location, and leave screen credentials unset. The check also changes emulator power, radio, GPS and IME settings, grants and revokes the fixture notification permission, simulates incoming SMS and calls, and records the fixture screen. The reference emulator uses Android 15 on x86-64, API 35, 720 × 1280 at 320 dpi, with the hardware keyboard disabled. The [emulator command-line guide](https://developer.android.com/studio/run/emulator-commandline) covers headless boot.

Use a virtual scene rear camera (`-camera-back virtualscene`) and a clean emulator with no personal messages or notifications. The setup below gives Appium Settings access to emulator notifications and screen capture. The full fixture check enables diagnostic, camera, stylus, message, notification and projection features for its own server. Install FFmpeg for frame decoding. For the WebView checks, start a matching ChromeDriver in a separate terminal with `chromedriver --port=9515 --adb-port=5037` and add `--chrome-port 9515` to the Python command. Stop ChromeDriver after the run. Without that flag two WebView methods are skipped. The reference run used Android System WebView 124.0.6367.219 and ChromeDriver 124.0.6367.207.

Build Hemium as described in the [quick start](README.md#run-a-session). Set `ANDROID_HOME`, add JDK 17 to your path and install SDK Platform 35, Build Tools 35.0.0, Platform Tools and `zip`. Run the following in Bash from the repository in a Python virtual environment. Replace `emulator-5554` with the serial shown by `adb devices`.

```sh
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/35.0.0:$PATH"
python3 -m pip install Appium-Python-Client==6.8.8 selenium==4.55.0
(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  npm install --prefix "$scratch" --ignore-scripts --no-save --no-audit --no-fund appium-uiautomator2-server@11.10.10 io.appium.settings@9.2.39
  adb -s emulator-5554 install -r -g "$scratch/node_modules/io.appium.settings/apks/settings_apk-debug.apk"
  adb -s emulator-5554 shell am start -n io.appium.settings/.Settings
  adb -s emulator-5554 shell cmd notification allow_listener io.appium.settings/.NLService
  adb -s emulator-5554 shell appops set io.appium.settings PROJECT_MEDIA allow
  bash tools/android-fixture/build.sh "$scratch/form.apk"
  python3 -B tools/android_client.py ./hemium emulator-5554 --native \
    --apks "$scratch/node_modules/appium-uiautomator2-server/apks" --fixture-apk "$scratch/form.apk"
)
```

Each build signs the fixture with a new disposable key. Use a fresh emulator when rebuilding, or remove only `org.hemium.fixture` from your test profile before installing the new build. Omit `--fixture-apk` for the Settings-only check. If the helper APKs are already installed, omit `--apks`. The test starts its own Hemium listener. `--adb-port` defaults to 5037 and `--system-port` to 8200. No screenshots or XML dumps are saved. The full-reset check uninstalls the fixture at quit. The two UiAutomator2 helper APKs and Appium Settings stay installed. Discard the disposable emulator when finished.

To exercise the [optional npm driver host](README.md#use-an-installed-appium-driver), start the host on port 4724 and run `python3 -B tools/android_client.py ./hemium emulator-5554 --driver-port 4724`. This separate path checks installed driver metadata, Settings, native element bounds, an image lookup within two pixels, screenshots and scrolling.

The [command inventory](docs/android-scope.md) uses the pinned driver packages in the benchmark setup. To check the inventory alone, run the npm install and `node tools/android-scope.mjs "$scratch" --check` steps below. Use `--write` to regenerate the report after reviewing changes. The inventory requires no device.

### Android benchmark

The [Linux benchmark](tools/android_benchmark.py) uses the helpers from the native check and reinstalls the test fixture on the disposable emulator. Set `ANDROID_HOME` and `JAVA_HOME` and use Node 24.22.1. Keep the emulator idle and stop all other automation servers first. Choose a fresh output path.

```sh
(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  npm install --prefix "$scratch" --ignore-scripts --no-save --no-audit --no-fund \
    appium@4.2.0 appium-uiautomator2-driver@10.13.4
  node tools/android-scope.mjs "$scratch" --check
  bash tools/android-fixture/build.sh "$scratch/form.apk"
  adb -s emulator-5554 install "$scratch/form.apk"
  python3 -B tools/android_benchmark.py ./hemium "$scratch" emulator-5554 --out android.json
)
```

The script starts one server at a time, reverses order in round two, discards a warmup workflow per launch and checks all typed values and results. It disables optional device initialization, logcat capture, unlocking and helper installation for both servers. RSS comes from the desktop server's Linux process after each run. It excludes the client, ADB, Android instrumentation and the emulator.

## iPhone Simulator

Use Apple Silicon macOS with full Xcode selected, an installed iPhone Simulator runtime, Python 3, Node 24.19 or later in the 24.x line and npm 10 or later. The script downloads its pinned compiler and reference packages, so it needs network access.

```sh
bash tools/ios-batch.sh
```

The batch builds the UIKit fixture and runs WebDriverAgent on a disposable simulator. It compares direct WDA, Hemium with device services, upstream XCUITest and Hemium forwarding to XCUITest. The [results table](docs/ios.md#iphone-simulator-results) explains which cases apply to each mode.

For a bug report, include the Git revision, local fixture changes, Xcode and runtime versions, failing mode, request and redacted response. Separate setup failures from behavioral differences. Confirm that the disposable simulator was deleted. For checks without Xcode, see [portable verification](docs/ios.md#portable-verification).

## Upstream snapshots

Run these commands from Hemium, substituting the path to a clean checkout of the same revision.

```sh
node tools/routes.mjs /path/to/appium --check
node tools/options.mjs /path/to/appium --check
node tools/inventory.mjs /path/to/appium --check
node --experimental-vm-modules tools/support-graph.mjs /path/to/appium --check
```

The route generator imports trusted protocol constants and compares their JSON representations to Appium's frozen snapshots. Omit `--check` to regenerate a file after reviewing the source changes. When changing the revision, review source links, adapter slices, fixture digests and attribution together.

## Review expectations

- Keep driver state isolated by session and event subscriptions attached to their owning connection.
- Assert returned JSON, errors, observable state and resource cleanup. A route appearing in the inspector alone gives no evidence that a command works.
- Use the standard library or a pinned dependency for protocols and codecs.
- Keep build products, dependencies, device logs and test captures out of Git.
- Update the compatibility guide and identify the checked platform and remaining gaps.

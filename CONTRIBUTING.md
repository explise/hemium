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
  npm install --prefix "$scratch/wdio" --ignore-scripts --no-save --no-audit --no-fund webdriverio@10.3.0 sharp@0.35.6
  npm install --prefix "$scratch/reference" --ignore-scripts --no-save --no-audit --no-fund \
    appium@4.2.0 @appium/fake-driver@7.1.1 @appium/base-driver@11.1.0 @appium/http-server@1.1.0
  bash tools/check.sh --release --clients "$scratch/appium" "$scratch/wdio" "$scratch/reference"
)
```

Omit the final prefix and its npm install to skip the published driver and server comparisons. The following runners exercise native functions and the server. The check runs one unit group at a time and verifies the [recorded results](docs/unit-results.md), including source ranges.

| Runner | What it exercises |
| --- | --- |
| [Unit suites](tools/upstream-unit.mjs) | Original assertions from digest-pinned TypeScript suites call a separately built [Blood entry point](tools/unit_api.blood) with JSON arguments. The adapter maps JavaScript errors, mutations and symbols. No test-only endpoint is exposed by the server. |
| [Appium Python client](tools/appium_client.py) | Session creation, timeouts, settings, interactions, alerts, frames and isolation across overlapping and replacement sessions. The timeout check reads the wire value directly because Appium includes `command` alongside standard W3C fields. |
| [Fake driver suites](tools/upstream-fake.mjs) | Five SHA-256-checked TypeScript suites from Appium with their original fixtures, assertions and skip markers. A session helper connects WebdriverIO to Hemium. The same cases can be rerun through the published Fake driver using the optional [driver host](tools/driver-host.mjs). |
| [Server and plugin suites](tools/upstream-server.mjs) | HTTP-facing sections from Appium's driver and plugin suites, pinned by file digest and line ranges. The adapter starts the compiled server and uses a local HTTP client. It omits a Node prototype stub and uses a wire-level driver clock check in place of one class metadata assertion. |
| [Navigation and element lookup](tools/upstream-navigation.mjs) | Appium's synthetic downstream server and wire assertions, with and without the images plugin. Native cases check local validation and dispatch. Internal Node plugin counters and proxy avoidance lists are outside this harness. |
| [Image and storage suites](tools/upstream-plugins.mjs) | Original image element and storage assertions, plus the OpenCV suite over `compare_images`. The adapter maps HTTP errors to the expected exception classes and wraps arrays in the helper's `multiple` field. Sharp is used only by the upstream test harness. |

The Fake suites follow the order in [Appium's driver test file](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/e2e/driver.e2e.spec.ts#L355-L361). A separate Hemium test leaves a dialog open while starting a second session, then replaces the first and checks the remaining session and its custom data. It runs against the native Fake driver and, when configured, the published driver through the host. The three marked skips belong to the upstream alerts suite.

When the reference prefix is present the check also starts the published Appium server and the native Hemium server in turn. [HTTP](tools/compare-http.mjs) and [BiDi](tools/compare-bidi.mjs) compare their normalized responses and verify the committed [HTTP](docs/fake-http.md) and [BiDi](docs/fake-bidi.md) reports. To inspect a change, run either Node script with the Appium checkout, Hemium binary and reference prefix as arguments, followed by `--verbose`. Use `--write` only after reviewing each changed response. These scripts use an isolated Appium home and offline npm resolution.

### Run just the original unit tests

With the pinned Appium checkout available, set `APPIUM_CHECKOUT` to its directory. These tests need Node 24.22.1 and the Blood dependencies. No Appium npm installation or device is required. The adapters check each source file’s digest before importing selected lines. The entry point accepts one JSON call at a time and runs outside the HTTP server.

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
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

This optional check launches Android Settings on a **disposable emulator** and installs the standard UiAutomator2 helper apps. It reads a visible label, compares the bounds reported by the native element and the image locator within two pixels, verifies a screenshot, scrolls and ends the session. Screenshots stay in memory. Use the [driver host instructions](README.md#use-an-installed-appium-driver) to start UiAutomator2 on port 4724. The check starts its own temporary Hemium listener. Use the serial of a booted, unlocked test emulator.

In a Python virtual environment, run the following commands.

```sh
python3 -m pip install Appium-Python-Client==6.8.8 selenium==4.55.0
python3 -B tools/android_client.py ./hemium emulator-5554 --driver-port 4724
```

`--adb-port` defaults to 5037 and `--system-port` to 8200. Supply separate free ports for isolated test environments. The tested setup used an Android 17 x86-64 emulator, SDK 37, JDK 17 and UiAutomator2 10.13.4. The [Android emulator documentation](https://developer.android.com/studio/run/emulator-commandline) covers headless boot and temporary profiles.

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

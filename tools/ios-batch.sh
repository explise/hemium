#!/usr/bin/env bash
# Reproduce one disposable macOS run. Logs and test build products stay private.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || { echo "Requires Apple Silicon macOS with Xcode" >&2; exit 2; }
for tool in python3 xcodebuild xcrun node npm curl shasum clang; do command -v "$tool" >/dev/null || { echo "Missing $tool"; exit 2; }; done
xcodebuild -version
node --version
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export TMPDIR="$scratch" BLOOD_HOME="$scratch/blood-home" BLOOD_THREADS=2 BLOOD_JOBS=2
export npm_config_cache="$scratch/npm" APPIUM_HOME="$scratch/appium" XDG_CACHE_HOME="$scratch/cache"
mkdir "$scratch/bin" "$scratch/ref"
archive=blood-0.0.28-macos-arm64.tar.gz
failed=0
step() {
    local name=$1
    shift
    echo "BEGIN $name"
    if "$@"; then
        echo "PASS $name"
    else
        echo "FAIL $name"
        failed=1
        return 1
    fi
}
compiler() {
    curl -fLsS --max-time 120 "https://github.com/anomalyco/blood/releases/download/v0.0.28/$archive" -o "$scratch/$archive" || return 1
    echo "67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1  $scratch/$archive" | shasum -a 256 -c - || return 1
    tar -xzf "$scratch/$archive" -C "$scratch/bin"
}
export PATH="$scratch/bin:$PATH"
if step compiler compiler && step dependencies blood pkg fetch; then
    step check blood check --offline --frozen || :
    step build blood build --release --offline --frozen -o "$scratch/hemium" || :
    step unit blood test --release --offline --frozen -k ios_ || :
fi
fixture=0
step fixture bash tools/ios-fixture/build.sh "$scratch/Fixture.app" && fixture=1
if step reference npm install --prefix "$scratch/ref" --no-save --no-audit --no-fund --ignore-scripts \
    appium@4.2.0 appium-xcuitest-driver@13.17.10 appium-webdriveragent@17.8.2; then
    step inventory node tools/ios-scope.mjs "$scratch/ref" --check || :
    if [[ -x "$scratch/hemium" ]]; then
        if step device-host node tools/ios-services-test.mjs "$scratch/ref" "$scratch/hemium" >"$scratch/fixture.log" 2>&1; then
            echo "PASS device-host"
        else
            tail -n 40 "$scratch/fixture.log"
        fi
        step contract python3 -B tools/ios_contract.py "$scratch/hemium" "$scratch/ref" || :
    fi
    if [[ $fixture == 1 ]]; then
        step simulator python3 -B tools/ios_mac.py "$scratch" || :
    fi
fi
exit "$failed"

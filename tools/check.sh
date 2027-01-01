#!/usr/bin/env bash
# Run from a checkout with all dependencies fetched using blood pkg fetch --frozen.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=--dev
clients=0
if [[ "${1:-}" == --release ]]; then
    mode=--release
    shift
fi
if [[ ( $# == 3 || $# == 4 ) && "$1" == --clients ]]; then
    clients=1
    upstream="$2"
    webdriverio_prefix="$3"
    reference="${4:-}"
    export APPIUM_PREFIX="${reference:-${APPIUM_PREFIX:-$webdriverio_prefix}}"
    export OPENCV_PREFIX="${OPENCV_PREFIX:-$APPIUM_PREFIX}"
elif [[ $# != 0 ]]; then
    echo "usage: bash tools/check.sh [--release] [--clients APPIUM_CHECKOUT WDIO_PREFIX [APPIUM_PREFIX]]" >&2
    exit 2
fi
export BLOOD_JOBS="${BLOOD_JOBS:-2}"
export BLOOD_THREADS="${BLOOD_THREADS:-2}"
if [[ "$mode" == --release ]]; then
    export BLOOD_CPU="${BLOOD_CPU:-generic}"
    export BLOOD_NO_VERDICT_CACHE=1
fi
temp_dir="$(mktemp -d)"
cleanup_hemium_check() {
    rm -f -- "$temp_dir/hemium" "$temp_dir/unit-api"
    rmdir -- "$temp_dir"
}
trap cleanup_hemium_check EXIT
blood check --offline --frozen
blood test --offline --frozen "$mode"
blood build --offline --frozen "$mode" -o "$temp_dir/hemium"
python3 -B tools/driver_install.py "$temp_dir/hemium"
python3 -B tools/smoke.py "$temp_dir/hemium"
python3 -B tools/ios_contract.py "$temp_dir/hemium"
python3 -B tools/driver_queue.py "$temp_dir/hemium"
if command -v openssl >/dev/null; then
    python3 -B tools/secure.py "$temp_dir/hemium"
else
    echo "Skipping the HTTPS and WSS check because the openssl command is unavailable" >&2
fi
if [[ "$clients" == 1 ]]; then
    blood build hemium.unit_api.main --offline --frozen "$mode" -o "$temp_dir/unit-api"
    node tools/unit-report.mjs "$upstream" "$temp_dir/unit-api" --check
    node tools/unit-scope.mjs "$upstream" "$webdriverio_prefix" --check
    node tools/inventory.mjs "$upstream" --check
    python3 -B tools/appium_client.py "$temp_dir/hemium"
    node tools/upstream-fake.mjs "$upstream" "$temp_dir/hemium" "$webdriverio_prefix"
    node tools/upstream-server.mjs "$upstream" "$temp_dir/hemium" "$webdriverio_prefix"
    node tools/upstream-navigation.mjs "$upstream" "$temp_dir/hemium"
    node tools/upstream-plugins.mjs "$upstream" "$temp_dir/hemium" "$webdriverio_prefix"
    if [[ -n "$reference" ]]; then
        node tools/upstream-fake.mjs "$upstream" "$temp_dir/hemium" "$webdriverio_prefix" "$reference"
        node tools/compare-http.mjs "$upstream" "$temp_dir/hemium" "$reference"
        node tools/compare-bidi.mjs "$upstream" "$temp_dir/hemium" "$reference"
        node tools/compare-http.mjs "$upstream" "$temp_dir/hemium" "$reference" --strict-fake
        node tools/compare-bidi.mjs "$upstream" "$temp_dir/hemium" "$reference" --strict-fake
    fi
fi

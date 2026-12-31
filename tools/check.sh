#!/usr/bin/env bash
# Run from a checkout with all dependencies fetched using blood pkg fetch --frozen.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=--dev
if [[ $# == 1 && "$1" == --release ]]; then
    mode=--release
elif [[ $# != 0 ]]; then
    echo "usage: bash tools/check.sh [--release]" >&2
    exit 2
fi
export BLOOD_JOBS="${BLOOD_JOBS:-2}"
temp_dir="$(mktemp -d)"
cleanup_hemium_check() {
    rm -f -- "$temp_dir/hemium"
    rmdir -- "$temp_dir"
}
trap cleanup_hemium_check EXIT
blood check --offline --frozen
blood test --offline --frozen
blood build --offline --frozen "$mode" -o "$temp_dir/hemium"
python3 tools/smoke.py "$temp_dir/hemium"

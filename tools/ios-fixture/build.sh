#!/usr/bin/env bash
set -euo pipefail
dest=${1:?Supply a new simulator .app path}
[[ "$dest" == *.app && ! -e "$dest" && ! -L "$dest" ]] || exit 2
src=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
app="$work/Fixture.app"
mkdir "$app"
cp "$src/Info.plist" "$app/"
xcrun --sdk iphonesimulator swiftc -sdk "$sdk" -parse-as-library \
  -target "$(uname -m)-apple-ios15.0-simulator" -module-cache-path "$work/modules" \
  "$src/Fixture.swift" -o "$app/Fixture"
codesign --sign - "$app"
mv "$app" "$dest"

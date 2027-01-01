#!/usr/bin/env bash
# Build one disposable test APK without Gradle or a network dependency.
set -euo pipefail
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
out="${1:?Supply a new output APK path}"
[[ ! -e "$out" && "$out" == *.apk ]] || { echo 'Expected a fresh .apk path' >&2; exit 1; }
src="$(cd "$(dirname "$0")" && pwd)"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
tools="$ANDROID_HOME/build-tools/35.0.0"
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
javac --release 8 -classpath "$sdk" -d "$temp" "$src/MainActivity.java" "$src/ProbeReceiver.java" "$src/ProbeService.java"
"$tools/d8" --lib "$sdk" --min-api 26 --output "$temp" "$temp"/org/hemium/fixture/*.class
"$tools/aapt2" compile --dir "$src/res" -o "$temp/resources.zip"
"$tools/aapt2" link -I "$sdk" --manifest "$src/AndroidManifest.xml" "$temp/resources.zip" -o "$temp/base.apk"
(cd "$temp" && zip -q base.apk classes.dex)
"$tools/zipalign" -f 4 "$temp/base.apk" "$temp/aligned.apk"
keytool -genkeypair -keystore "$temp/key.p12" -keyalg RSA -keysize 2048 -alias disposable \
  -dname CN=HemiumTest -validity 1 -storepass android -keypass android
"$tools/apksigner" sign --ks "$temp/key.p12" --ks-pass pass:android --v4-signing-enabled false \
  --out "$out" "$temp/aligned.apk"
"$tools/apksigner" verify "$out"

#!/usr/bin/env bash
set -euo pipefail
root=scripts/android-picker-smoke
out=picker-proof
mkdir -p "$out" "$out/build/classes" "$out/build/dex"
export PICKER_OUT="$out"
sdk=${ANDROID_HOME:?}
jar="$sdk/platforms/android-33/android.jar"
if [[ ! -f "$jar" ]]; then sdkmanager 'platforms;android-33'; fi
bt=$(find "$sdk/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
[[ -x "$bt/aapt" ]]
javac -source 8 -target 8 -cp "$jar" -d "$out/build/classes" "$root/Probe.java"
"$bt/d8" --lib "$jar" --min-api 33 --output "$out/build/dex" "$out/build/classes/qa/flash/pickerprobe/Probe.class"
"$bt/aapt" package -f -A "$root/files" -M "$root/AndroidManifest.xml" -I "$jar" -F "$out/build/probe-unsigned.apk"
(cd "$out/build/dex"; zip -q ../probe-unsigned.apk classes.dex)
"$bt/zipalign" -f 4 "$out/build/probe-unsigned.apk" "$out/build/probe-aligned.apk"
keytool -genkeypair -keystore "$out/build/ephemeral.jks" -storepass ephemeral -keypass ephemeral -alias probe -keyalg RSA -dname 'CN=isolated-picker-smoke' -validity 1
"$bt/apksigner" sign --ks "$out/build/ephemeral.jks" --ks-pass pass:ephemeral --out "$out/build/probe.apk" "$out/build/probe-aligned.apk"
adb install "$out/build/probe.apk"
rm -rf "$out/build"
appium --address 127.0.0.1 --port 4723 --log-level error > "$out/appium.log" 2>&1 &
server=$!
trap 'kill "$server" || true' EXIT
if [[ "$PICKER_STAGE" == exact-appium ]]; then
  mapfile -t apks < <(find exact-apk -name '*.apk')
  [[ "${#apks[@]}" == 1 ]]
  sha256sum "${apks[0]}" > "$out/APK_SHA256.txt"
  adb install -g "${apks[0]}"
  adb shell wm size 390x844
  adb shell wm density 160
  adb shell am start -n qa.flash.pickerprobe/.Probe
  python3 "$root/exact.py"
else
  python3 "$root/check.py"
fi

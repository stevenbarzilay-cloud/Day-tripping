#!/usr/bin/env bash
# Builds daytripping.apk from ../dist without Gradle or the Android SDK.
#
# Needs: a JDK (17+), and the Debian/Ubuntu packages  aapt apksigner zipalign dalvik-exchange
#   sudo apt-get install -y default-jdk-headless aapt apksigner zipalign dalvik-exchange
# and an android.jar that includes the framework resources (the Robolectric "android-all" build works):
#   https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
# Point ANDROID_JAR at it (default: android/.tools/android-all.jar).
#
# Signing: the first run creates android/.keystore (not committed — keep a copy, every later update
# must be signed with the same key or the phone will refuse to install it over the old version).
# Override with KEYSTORE=/path KEY_ALIAS=name KEY_PASS=secret.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(dirname "$here")"
out="${OUT:-$here/out}"
android_jar="${ANDROID_JAR:-$here/.tools/android-all.jar}"
dx="${DX:-/usr/lib/android-sdk/build-tools/debian/dx}"
keystore="${KEYSTORE:-$here/.keystore}"
alias_name="${KEY_ALIAS:-daytripping}"
key_pass="${KEY_PASS:-daytripping-local}"
version_name="${VERSION_NAME:-1.0.0}"
version_code="${VERSION_CODE:-1}"

[ -f "$android_jar" ] || { echo "android.jar not found: $android_jar" >&2; exit 1; }
rm -rf "$out"; mkdir -p "$out"/{gen,classes,www}

# 1. the book itself: dist/ minus the offline worker and the smaller "-inline" pictures only the single-file build uses
(cd "$repo/dist" && find . -type f ! -name '*-inline.webp' ! -name 'sw.js' -print0 | xargs -0 -I{} cp --parents {} "$out/www/")
mkdir -p "$out/assets" && mv "$out/www" "$out/assets/www"

# 2. resources, manifest and R.java
aapt package -f -m -J "$out/gen" -M "$here/AndroidManifest.xml" -S "$here/res" -I "$android_jar" \
  --min-sdk-version 29 --target-sdk-version 34 --version-code "$version_code" --version-name "$version_name" \
  -A "$out/assets" -F "$out/unaligned.apk" --auto-add-overlay

# 3. Java -> class files -> classes.dex (Java 8 level, no lambdas: dx predates them)
find "$here/src" "$out/gen" -name '*.java' > "$out/sources.txt"
javac -encoding UTF-8 --release 8 -Xlint:-options -cp "$android_jar" -d "$out/classes" @"$out/sources.txt"
"$dx" --dex --min-sdk-version=29 --output="$out/classes.dex" "$out/classes"
(cd "$out" && aapt add -k unaligned.apk classes.dex >/dev/null)

# 4. align and sign
zipalign -f -p 4 "$out/unaligned.apk" "$out/aligned.apk"
if [ ! -f "$keystore" ]; then
  keytool -genkeypair -keystore "$keystore" -alias "$alias_name" -keyalg RSA -keysize 2048 -validity 36500 \
    -storepass "$key_pass" -keypass "$key_pass" -dname "CN=Daytripping, O=Daytripping" >/dev/null 2>&1
  echo "created new signing key: $keystore"
fi
apksigner sign --min-sdk-version 23 --ks "$keystore" --ks-key-alias "$alias_name" --ks-pass "pass:$key_pass" --key-pass "pass:$key_pass" \
  --out "$out/daytripping.apk" "$out/aligned.apk"
apksigner verify "$out/daytripping.apk"
echo "built: $out/daytripping.apk ($(du -h "$out/daytripping.apk" | cut -f1))"

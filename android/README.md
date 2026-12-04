# Daytripping for Android

A thin native shell around the web book in `../dist`. No Gradle, no Android SDK.

## Build

```
sudo apt-get install -y default-jdk-headless aapt apksigner zipalign dalvik-exchange
mkdir -p android/.tools
curl -L -o android/.tools/android-all.jar \
  https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
android/build.sh          # → android/out/daytripping.apk
```

`android-all` is used only as the compile-time `android.jar` and for framework resources; it is not shipped in the APK.

## Signing key

The first build creates `android/.keystore` (alias `daytripping`, password `daytripping-local`, valid ~100 years). It is git-ignored on purpose. **Keep a copy**: Android only installs an update over an installed version when both are signed with the same key. Override with `KEYSTORE`, `KEY_ALIAS`, `KEY_PASS`; raise `VERSION_CODE` for each release.

## Install

Copy the APK to the phone and open it; allow "install unknown apps" for the app you opened it from. Updates install over the old version. The book's data (notes, photos, stops, album) lives inside the app (WebView storage): it survives updates but is removed on uninstall, and is not part of Android's cloud backup (`allowBackup=false`).

## What the wrapper adds

- serves `dist/` from the APK at `https://appassets.androidplatform.net/` (`AssetServer`)
- saves the generated PDF to Downloads (`AppBridge`, exposed as `window.DaytrippingApp`)
- photo picker and camera (`onShowFileChooser`; a `capture` input opens the camera app), location permission prompt, back button, restart on a renderer crash
- opens external links in the phone's browser

## Layout

`AndroidManifest.xml`, `res/` (strings, colours, theme, adaptive icon made from `dist/icons/icon-maskable-512.png`), `src/app/daytripping/book/*.java`, `build.sh`.

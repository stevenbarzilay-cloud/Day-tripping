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

- serves `dist/` from the APK at `https://appassets.androidplatform.net/` (`AssetServer`), plus `/__incoming/ID.jpg` for photos the phone has prepared
- `AppBridge` (the page sees it as `window.DaytrippingApp`; every method answers a short string or JSON):
  - PDF: `begin` / `chunk` / `end` / `cancel` / `open` — written to Downloads through MediaStore (`daytripping-a5.pdf`, `daytripping-a5-booklet.pdf`, `daytripping-a4-print.pdf`, …)
  - photos: `pickPhotos(day)`, `takePhoto(day)`, `cameraAvailable()`, `pendingPhotos()`, `ackPhoto(id)`
  - location: `locationStatus()` (`permission`, `precise`, `enabled`), `openAppSettings()`, `openLocationSettings()`
  - small things: `openExternal(appUrl, webUrl)` (Waze / Google Maps, else the web address), `copyText`, `shareText`, `appVersion`
- photos (`MainActivity`, `PhotoIntake`, `ShotProvider`):
  - picker: the system photo picker (Android 13, or 11–12 with the picker update; up to 30 at once), otherwise the documents picker with multiple selection. Every chosen photo is read from the result's `ClipData` (the bug in 1.x: several photos arrived there and were dropped).
  - camera: `ACTION_IMAGE_CAPTURE` writing into `files/shots/` through `ShotProvider` (a non-exported provider; the camera app gets a one-off write grant; no CAMERA or storage permission). The pending shot's name and day are written to SharedPreferences before the camera opens, so `onActivityResult` finds them even after Android killed the app.
  - preparation on a single background thread: the time the photo was taken is read first (`readTaken`: EXIF DateTimeOriginal, else DateTimeDigitized, else DateTime; a camera shot without one gets the time the camera wrote the file) and listed with the photo as `taken`, so the page can put it in the chapter of its day; then size first, `inSampleSize`, decode (HEIC from Android 9), EXIF orientation applied with a matrix, long side ≤ 2400 px, transparent pixels laid on paper colour, JPEG 86 written to a `.part` file and renamed. The JPEG carries no EXIF, so no location.
  - delivery: each prepared photo is listed in SharedPreferences and served at `/__incoming/ID.jpg`; the page stores it in IndexedDB and then calls `ackPhoto`, which deletes it. The page asks on start-up, when it becomes visible, and when told `window.dtNativePhotos({type:'ready'})`. Stale leftovers are tidied on start.
- location permission prompt (fine or approximate), back button (asks `window.dtBack()`), restart on a renderer crash, external links in the phone's browser
- `<queries>` for the camera intent and the `waze:` / `google.navigation:` schemes (Android 11 package visibility)

Version 2.1.0 (code 4): album pages per day with automatic layout (the web book's change; the wrapper is the same as 2.0). It installs over 2.0 and 1.x because it is signed with the same key; the book's data is kept, and a crowded album day from 2.0 is split into pages the first time it opens.

## Tests without a phone

There is no emulator in the build environment. What runs instead: the packed `assets/www` under the app origin in Chromium with a stand-in `DaytrippingApp` (photo progress/ready/cancel, location off, settings, navigation, copy/share, PDF pieces), and the pure Java helpers (`AssetServer.assetPath`/`incomingId`, `ShotProvider.validName`, `PhotoIntake.sampleFor` and the pending-list JSON) compiled against `android-all` and run in a plain JVM. The Android-only paths (picker, camera, decoding, MediaStore, the location prompt) need a real phone.

## Layout

`AndroidManifest.xml`, `res/` (strings, colours, theme, adaptive icon made from `dist/icons/icon-maskable-512.png`), `src/app/daytripping/book/*.java`, `build.sh`.

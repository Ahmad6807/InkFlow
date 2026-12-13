# Handwritten for Android

A small Kotlin shell that opens <https://writeintext.vercel.app> full screen in a
`WebView`. The site is already responsive, so the app adds only what a browser
tab gives: file pickers, downloads, back navigation and an offline screen.

- Package: `com.ahmad6807.handwritten`
- Version: 1.0 (versionCode 1)
- minSdk 24, targetSdk 35, compileSdk 35
- No libraries except androidx core, activity and core-splashscreen

## Install the APK

Download `Handwritten-1.0.apk` from the **android-v1.0** release:
<https://github.com/Ahmad6807/InkFlow/releases/download/android-v1.0/Handwritten-1.0.apk>

Open the file on the phone. If Android asks, allow **install unknown apps** for
the browser or file manager that opened it (Settings → Apps → Special access →
Install unknown apps), then tap Install again.

## What works

- The full studio: sign in, rich text editor, live paper preview, font workshop.
- Font and image upload: the file chooser opens the Android picker.
- PNG and PDF export: files land in **Downloads** (a toast shows the file name).
  Blob downloads from the page are read as base64 and written with MediaStore;
  plain HTTP downloads use `DownloadManager`.
- Back follows the page history, then leaves the app. Only
  `writeintext.vercel.app` stays inside; other hosts open in the browser.
- A failed page load shows an offline screen with Retry.
- Rotation keeps the page (WebView state is saved and restored).
- Edge-to-edge layout with window insets, light status bar icons on the cream
  background, and `adjustResize` so the keyboard does not cover the editor.
- Cookie persistence, DOM storage, JavaScript, zoom disabled, mixed content
  compatibility, Chrome user agent.

## Build it

Requirements: JDK 17, Gradle 8.9, Android SDK with `platforms;android-35` and
`build-tools;35.0.0`. Android Studio works too (open the `android` folder).

```bash
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties
gradle assembleRelease        # or: gradle wrapper, then ./gradlew assembleRelease
```

The APK is at `app/build/outputs/apk/release/app-release.apk`.

## Signing

Signing material is never committed. The build reads it from
`release/keystore.properties` (git-ignored) or from these environment variables:

| Setting | Property | Variable |
| --- | --- | --- |
| Keystore file | `storeFile` | `ANDROID_KEYSTORE_FILE` |
| Store password | `storePassword` | `ANDROID_STORE_PASSWORD` |
| Key alias | `keyAlias` | `ANDROID_KEY_ALIAS` |
| Key password | `keyPassword` | `ANDROID_KEY_PASSWORD` |

With no details the build makes an unsigned APK, so a fresh clone still
compiles.

For a local signed build, put your own keystore in `android/release/` and write
`android/release/keystore.properties`:

```properties
storeFile=release/keystore.jks
storePassword=...
keyAlias=handwritten
keyPassword=...
```

On CI the `Android APK` workflow rebuilds the keystore from repository secrets:
`ANDROID_KEYSTORE_BASE64` (the `.jks` file, base64), `ANDROID_STORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.

## Layout

```
app/src/main/java/com/ahmad6807/handwritten/MainActivity.kt   the whole shell
app/src/main/res/layout/activity_main.xml                     WebView + offline screen
app/src/main/res/drawable/app_icon.png                        512 px icon
app/src/main/res/mipmap-*/ic_launcher.png                     legacy icons
app/src/main/res/drawable-xxxhdpi/ic_launcher_foreground.png  adaptive foreground
tools/make-icons.py                                           regenerates every icon
```

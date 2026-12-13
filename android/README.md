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

### Step 1: make a new keystore

The old key was published by accident. Make a new one and never reuse the old
file.

```bash
cd android/release
keytool -genkeypair -v \
  -keystore keystore.jks \
  -alias handwritten \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype JKS
```

`keytool` comes with JDK 17. If the shell says `command not found`, use the full
path: `"$JAVA_HOME/bin/keytool"`, or on Windows
`"C:/Program Files/Android/Android Studio/jbr/bin/keytool.exe"`.

The command asks for a store password and a key password. Use two long random
passwords and keep them in a password manager. It also asks for your name and
organisation. Those answers only show inside the certificate.

Git ignores `android/release/keystore.jks`, so `git status` stays clean.

### Step 2: turn the keystore into base64 text

A GitHub secret holds text, not a file. Encode the `.jks` file. The result must
be one line.

Git Bash:

```bash
cd android/release
base64 -w0 keystore.jks > keystore.jks.b64
```

PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("keystore.jks")) |
  Set-Content -NoNewline keystore.jks.b64
```

This file is git-ignored too. Delete it after step 3.

### Step 3: add the four repository secrets

Open the repository on GitHub, then **Settings → Secrets and variables →
Actions → New repository secret**. Add these four names. The names must match
exactly, including upper case.

| Secret name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | everything inside `keystore.jks.b64`, on one line |
| `ANDROID_STORE_PASSWORD` | the store password from step 1 |
| `ANDROID_KEY_ALIAS` | `handwritten` |
| `ANDROID_KEY_PASSWORD` | the key password from step 1 |

With GitHub CLI you can do the same:

```bash
gh secret set ANDROID_KEYSTORE_BASE64 < android/release/keystore.jks.b64
gh secret set ANDROID_STORE_PASSWORD     # then type the password
gh secret set ANDROID_KEY_ALIAS --body handwritten
gh secret set ANDROID_KEY_PASSWORD       # then type the password
```

### Step 4: run the workflow

**Actions → Android APK → Run workflow**. The workflow stops with an error when
`ANDROID_KEYSTORE_BASE64` is empty, so it never publishes an unsigned APK. It
attaches `Handwritten-1.0.apk` to the `android-v1.0` release.

Check the signature:

```bash
apksigner verify --print-certs Handwritten-1.0.apk
```

### A local signed build

Put the keystore in `android/release/` and write
`android/release/keystore.properties` (git-ignored):

```properties
storeFile=release/keystore.jks
storePassword=...
keyAlias=handwritten
keyPassword=...
```

### The new key has a new signature

Android installs an update only when the signature matches. People with the old
`android-v1.0` APK must uninstall it before they install the new build.

## Layout

```
app/src/main/java/com/ahmad6807/handwritten/MainActivity.kt   the whole shell
app/src/main/res/layout/activity_main.xml                     WebView + offline screen
app/src/main/res/drawable/app_icon.png                        512 px icon
app/src/main/res/mipmap-*/ic_launcher.png                     legacy icons
app/src/main/res/drawable-xxxhdpi/ic_launcher_foreground.png  adaptive foreground
tools/make-icons.py                                           regenerates every icon
```

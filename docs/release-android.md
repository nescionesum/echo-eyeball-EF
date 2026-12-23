# Android builds and release

Never send signing keys or passwords through chat or email, and never commit them.

## Obtainium release from GitHub

This publishes an app without patient videos. Learners get simulated loops and add case packs themselves.

**The repository is public, so the release is public too.** Do not attach case packs to it unless they may be public.

Setup, once:

1. Merge this code into `main`. GitHub shows the workflow only from the default branch.
2. Create the signing key. `keytool` comes with Java. Use a long password of letters and digits only, and keep the alias `upload`:

```bash
keytool -genkeypair -v -keystore ~/eyeball-ef-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

3. Back up the key file and password. Without them, installed apps can never be updated.
4. Turn the key into text:

```bash
base64 -w0 ~/eyeball-ef-upload.jks > ~/eyeball-ef-key.txt
```

5. On GitHub, open the repository, then Settings, Secrets and variables, Actions. Add `ANDROID_KEYSTORE_BASE64` with the contents of that text file, and `ANDROID_KEYSTORE_PASSWORD` with the password. Then delete the text file.

For each release: open Actions, choose **Release Android app**, press **Run workflow** and enter a higher version number.

On the phone: in Obtainium, add `https://github.com/nescionesum/echo-eyeball-ef`. Case packs, settings and results stay in place when the app updates. Uninstalling deletes them.

Anyone who can change workflows in the repository could use the key stored in the secrets. To keep the key off GitHub, build locally as described below and attach the APK to a release by hand.

## Debug APK for testing

`npm run build:app` first for an app without built-in cases, `npm run build:release` for approved cases, or `npm run build:pilot` for test patterns. Then:

```bash
npm run android:debug
```

The file is `android/app/build/outputs/apk/debug/app-debug.apk`. It installs beside a release version. Built-in cases are inside the APK, so they work in airplane mode on first launch.

If Gradle cannot find the SDK, set `ANDROID_HOME`, or open the `android` folder once in Android Studio.

## Before the first release

- Choose a permanent app ID. Replace `com.eyeballef.lab` in `capacitor.config.ts`, `android/app/build.gradle`, `android/app/src/main/res/values/strings.xml`, and the Java package folders. It cannot change after the first release. A new ID is a new app, for Obtainium and Google Play.
- For each local release, add `-PappVersionCode=201 -PappVersionName=0.2.1` to the Gradle command. The code must rise each time. The GitHub workflow uses major x 10000 + minor x 100 + patch.

## Create a signing key (once)

Run this yourself, outside the project folder. Keep the file and passwords in two safe places. If you distribute APKs directly and lose the key, you cannot update the app.

```bash
keytool -genkeypair -v -keystore ~/eyeball-ef-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Create `android/keystore.properties`. Git ignores this file.

```properties
storeFile=/home/you/eyeball-ef-upload.jks
storePassword=your-store-password
keyAlias=upload
keyPassword=your-key-password
```

## Signed APK, for direct installation

```bash
npm run build:release && npm run android:apk
```

Use `build:app` instead of `build:release` for an app without cases.

Output: `android/app/build/outputs/apk/release/app-release.apk`. Without `keystore.properties` the file is unsigned and will not install.

Check the signature with `apksigner`, from the SDK build-tools folder:

```bash
apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```

## AAB, for Google Play

```bash
npm run build:release && npm run android:bundle
```

Output: `android/app/build/outputs/bundle/release/app-release.aab`. Upload it in Play Console and enroll in Play App Signing. Check the current Play size limits, health app declaration and target API rules before submitting.

Both release commands stop if the build holds test patterns, if a file fails its checksum, or if a clip still has audio or metadata.

Gradle itself also refuses a release build that holds test patterns, including builds started from Android Studio.

## Device test

With a device or emulator connected and in airplane mode:

```bash
cd android && ./gradlew :app:connectedDebugAndroidTest
```

Run `npm run build:pilot` and `npx cap sync android` first, because the test needs a bundled clip. The test starts the app, plays and seeks a bundled clip, and verifies every bundled file.

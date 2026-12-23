# Android builds and release

Never send signing keys or passwords through chat or email, and never commit them.

## Debug APK for testing

`npm run build:release` first for real cases, or `npm run build:pilot` for test patterns. Then:

```bash
npm run android:debug
```

The file is `android/app/build/outputs/apk/debug/app-debug.apk`. It installs beside a release version. Every case is inside the APK, so it works in airplane mode on first launch.

If Gradle cannot find the SDK, set `ANDROID_HOME`, or open the `android` folder once in Android Studio.

## Before the first release

- Choose a permanent app ID. Replace `com.eyeballef.lab` in `capacitor.config.ts`, `android/app/build.gradle`, `android/app/src/main/res/values/strings.xml`, and the Java package folders. Google Play never allows it to change after the first upload.
- For each release, raise `versionCode` by 1 and set `versionName` in `android/app/build.gradle`.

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

The test starts the app, plays and seeks a bundled clip, and verifies every bundled file.

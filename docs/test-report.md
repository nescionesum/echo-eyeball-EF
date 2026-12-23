# Test report, version 0.1.0

Date: 2026-12-23. All tests used generated test patterns. **No clinical clip was available**, so nothing here shows how real echo loops look or play.

## Tested, passed

| Check | Where | Result |
| --- | --- | --- |
| Type check | Node 22 | No errors |
| Unit and import pipeline tests | Node 22, FFmpeg | 82 of 82 |
| Browser tests | Desktop Chromium 159 | 18 of 18 |
| The same browser tests | Chromium 159 emulating a Pixel 7 | 18 of 18 |
| Debug APK build, signature, 16 KB alignment | Android SDK 36, JDK 21 | Passed |
| APK contents compared with the web build | Debug APK | Identical. Clips are stored uncompressed |
| Signed release APK and AAB | Temporary key, since deleted | Built and signature verified |
| Release build with test patterns | npm and Gradle | Refused, as intended |
| Debug APK install and launch in airplane mode | Android 14 emulator | Installed. The app process started and requested its bundled page |
| **Page loading and clip playback on Android** | Android 14 emulator | **Failed. See below** |

The unit tests cover grouping, EF conflicts, name collisions, dry runs, keeping originals and annotations, removing audio and metadata, uneven frame timing, masks, scoring at the exact limits, history after a correction, offline download, cancel, low storage, damage, updates and byte ranges.

The browser tests cover answer concealment, one attempt per study after a reload, single and multiple views, EF ranges, broken clips, playback, keyboard, Explore, Regional, Progress, touch target size, layouts from 360x740 to 1920x1080, and offline use with the server stopped.

## Android device test

`BundledLibraryTest` starts the app, plays and seeks a bundled clip, and verifies every bundled file. It was run twice on an Android 14 emulator with the network confirmed unreachable. **It failed both times: the WebView never answered.**

The build machine has no hardware acceleration, so the emulator ran in software mode. Its WebView (version 113) crashed each time. The same crash occurred with a one-line page in Android's own HTML viewer, without this app. The crash therefore comes from the emulator setup. It also means that **playback inside the Android app is unverified**.

Run this check on a phone before relying on the Android version:

1. Turn on airplane mode, install the debug APK and open it.
2. Open Explore and confirm that clips play, step frame by frame and scrub.
3. Open Offline use and choose **Check all files**.

With a connected device, the automated version is `cd android && ./gradlew :app:connectedDebugAndroidTest`.

## Found by testing and fixed

- A half-typed EF was cleared when the page redrew.
- Header buttons had no accessible name on phones.
- Clips did not always start by themselves.
- Play controls shrank below touch size in landscape.
- Converted clips kept an FFmpeg encoder tag.
- A release started directly from Gradle did not reject test patterns.
- The documented device test command failed because it also built tests for a generated module.

## Not verified

- Any physical Android phone, including GrapheneOS.
- Safari, iPhone, iPad and Firefox. Chromium was the only browser available.
- Real echo loops: diagnostic adequacy at the chosen quality setting, burned-in text, speed, large files.
- A full-size library. Storage and download tests used a 0.3 MB pack.
- Screen readers. Labels were checked by automated tests only.
- Google Play upload and review.
- Upgrading an installed Android app over an older version.
- Teaching value. Nobody has studied whether this app improves EF estimates.

## Sizes, test pattern build

| Item | Size |
| --- | --- |
| Clips (9) | 0.20 MB |
| Whole case pack | 0.30 MB |
| App files | 0.17 MB |
| Web build | 0.47 MB |
| Debug APK | 4.49 MB |
| Release APK | 3.51 MB |
| Release AAB | 3.37 MB |

Without cases, the Android release is about 3.2 MB. Each real case adds about its own file size, because clips do not compress further. The import tool reports the size of a real library when it compiles.

## Sources checked

- ASE 2025 adult reporting guidance, Table 10: LVEF as a percentage or range with its method, and one LVEF value per report.
- ASE/EACVI 2015 chamber quantification, sections 2.2 and 3.2 and Figure 4: biplane method, motion definitions, 16-segment recommendation, and the segments seen in each apical view.
- ASE 2019 comprehensive TTE guideline, page 32: tracing, including papillary muscles and trabeculae.
- BSE minimum dataset for adult TTE, and the emergency physician visual estimation study: read through PubMed.

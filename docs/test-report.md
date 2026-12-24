# Test report, version 0.2.0

Date: 2026-12-23. All tests used generated test patterns. **No clinical clip was available**, so nothing here shows how real echo loops look or play.

## Tested, passed

| Check | Where | Result |
| --- | --- | --- |
| Type check | Node 22 | No errors |
| Unit and import pipeline tests | Node 22, FFmpeg | 97 of 97 |
| Browser tests | Desktop Chromium 159 | 26 of 26 |
| The same browser tests | Chromium 159 emulating a Pixel 7 | 26 of 26 |
| Debug APK build, signature, 16 KB alignment | Android SDK 36, JDK 21 | Passed |
| APK contents compared with the web build | Debug APK | Identical. Clips are stored uncompressed |
| Signed release APK and AAB, version 0.1.0 | Temporary key, since deleted | Built and signature verified |
| Release build with test patterns | npm and Gradle | Refused, as intended |
| App without built-in cases, debug and release APK, version 0.2.0 | Android SDK 36, JDK 21 | Built and signature verified. No clips inside |
| Release workflow | Shell syntax and version checks only | Passed. It has not run on GitHub |
| Debug APK install and launch in airplane mode, version 0.1.0 | Android 14 emulator | Installed. The app process started and requested its bundled page |
| **Page loading and clip playback on Android** | Android 14 emulator | **Failed. See below** |

The unit tests cover grouping, EF conflicts, name collisions, dry runs, keeping originals and annotations, removing audio and metadata, uneven frame timing, masks, scoring at the exact limits, history after a correction, offline download, cancel, low storage, damage, updates, byte ranges, `case.txt` reading, ZIP reading (including damaged and password-protected files) and mixed rounds. The simulated EF matches the disk calculation of the drawn outline to within 0.1 point, from 15 to 80%.

The browser tests cover answer concealment, one attempt per study after a reload, single and multiple views, EF ranges, broken clips, playback, keyboard, Explore, Regional, Progress, touch target size, layouts from 360x740 to 1920x1080, offline use with the server stopped, adding, replacing and removing case packs, bad packs, simulated loops and the case type tick boxes.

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

- Any physical Android phone, including GrapheneOS. This includes choosing a ZIP with the Android file picker.
- The GitHub release workflow and an update through Obtainium.
- Large case packs. The largest tested pack was under 1 MB.
- Clinical realism of the simulated loops. No reader study was done.
- Safari, iPhone, iPad and Firefox. Chromium was the only browser available.
- Real echo loops: diagnostic adequacy at the chosen quality setting, burned-in text, speed, large files.
- A full-size library. Storage and download tests used a 0.3 MB pack.
- Screen readers. Labels were checked by automated tests only.
- Google Play upload and review.
- Upgrading an installed Android app over an older version.
- Teaching value. Nobody has studied whether this app improves EF estimates.

## Sizes, version 0.2.0 without built-in cases

| Item | Size |
| --- | --- |
| Web build | 0.21 MB |
| Debug APK | 4.21 MB |
| Release APK | 3.23 MB |

## Sources checked

- ASE 2025 adult reporting guidance, Table 10: LVEF as a percentage or range with its method, and one LVEF value per report.
- ASE/EACVI 2015 chamber quantification, sections 2.2 and 3.2 and Figure 4: biplane method, motion definitions, 16-segment recommendation, and the segments seen in each apical view.
- ASE 2019 comprehensive TTE guideline, page 32: tracing, including papillary muscles and trabeculae.
- BSE minimum dataset for adult TTE, and the emergency physician visual estimation study: read through PubMed.

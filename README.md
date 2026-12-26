# Eyeball EF Lab

A training app for estimating left ventricular ejection fraction (LVEF) by eye from real echocardiogram loops. Learners answer, then see the value reported for that study. For education only. The app does not analyze new patients, measure EF from video or give treatment advice.

One codebase produces an installable web app and an Android app. Both work offline. There is no account, no analytics and no remote database.

There are two kinds of case, each with its own tick box:

- **Actual videos**, from case packs. A pack is a ZIP file with one folder per case.
- **Simulated loops** of A4C and PSAX, with an EF from 15 to 80%. They are always labeled and counted separately.

**No clinical clips are included.** Development builds use geometric test patterns that are never scored and cannot be released.

## Start here

| You want to | Read |
| --- | --- |
| Make and share a case pack (ZIP) | [docs/case-packs.md](docs/case-packs.md) |
| Install and update through Obtainium | [docs/release-android.md](docs/release-android.md) |
| Build reviewed cases into the app | [docs/importing-cases.md](docs/importing-cases.md) |
| Sign and release the Android app | [docs/release-android.md](docs/release-android.md) |
| Host the web app | [docs/release-web.md](docs/release-web.md) |
| Understand the code | [docs/architecture.md](docs/architecture.md) |
| See what was tested and what was not | [docs/test-report.md](docs/test-report.md) |

## Single-file simulator

`standalone/eyeball-ef-simulator.html` is a separate edition for sharing, titled "Practice Eyeball EF". It is one file with simulated A4C, PSAX, PLAX and A5C loops only, and it works offline. It opens in a browser on Android and computers. iPhone file previews cannot run it, so iPhone users need a web link. It is written by hand and needs no build step. The web copy is `index.html` on the `gh-pages` branch, served at <https://nescionesum.github.io/echo-eyeball-EF/> once GitHub Pages is turned on.

## Requirements

- Node.js 22 or newer
- FFmpeg, which includes ffprobe
- For Android: JDK 21 and the Android SDK (platform 36). Android Studio installs both.

## Commands

| Command | Result |
| --- | --- |
| `npm ci` | Install dependencies |
| `npm run dev` | Run locally with test patterns |
| `npm test` | Unit and import pipeline tests |
| `npm run test:e2e` | Browser tests. Run `npx playwright install chromium` once first |
| `npm run build:pilot` | Web build with test patterns, in `dist` |
| `npm run cases -- <command>` | Case import tool |
| `npm run build:app` | Web build without built-in cases, in `dist` |
| `npm run example-pack` | Example case pack ZIP, in `build` |
| `npm run build:release` | Web build with your approved cases, in `dist` |
| `npm run android:debug` | Debug APK from the current `dist` |
| `npm run android:bundle` | Google Play AAB. Refuses test patterns |

`reference/Eyeball-EF-Lab-simulator.html` is the original simulator that guided the design. The app's simulated loops are adapted from it.

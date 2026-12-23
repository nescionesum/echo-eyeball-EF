# Eyeball EF Lab

A training app for estimating left ventricular ejection fraction (LVEF) by eye from real echocardiogram loops. Learners answer, then see the value reported for that study. For education only. The app does not analyze new patients, measure EF from video or give treatment advice.

One codebase produces an installable web app and an Android app. Both work offline. There is no account, no analytics and no remote database.

**No clinical clips are included.** Until you add approved cases, the app runs with labeled geometric test patterns that are never scored and cannot be released.

## Start here

| You want to | Read |
| --- | --- |
| Add, review, correct or remove cases | [docs/importing-cases.md](docs/importing-cases.md) |
| Sign and release the Android app | [docs/release-android.md](docs/release-android.md) |
| Host the web app | [docs/release-web.md](docs/release-web.md) |
| Understand the code | [docs/architecture.md](docs/architecture.md) |
| See what was tested and what was not | [docs/test-report.md](docs/test-report.md) |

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
| `npm run build:release` | Web build with your approved cases, in `dist` |
| `npm run android:debug` | Debug APK from the current `dist` |
| `npm run android:bundle` | Google Play AAB. Refuses test patterns |

`reference/Eyeball-EF-Lab-simulator.html` is the original simulator that guided the design. It is not part of the app.

# Architecture

```
incoming clips -> scan -> studies.csv + clips.csv -> prepare -> human review -> compile -> release pack -> Vite build -> web / Android
```

| Path | Role |
| --- | --- |
| `src/shared` | Case model, view and segment lists, filename rules, scoring. Used by the app and the import tool |
| `src/app` | Preact app. `Player`, `Explore`, `Guess`, `Regional`, `ProgressPage` |
| `src/app/offline.ts`, `sw.ts`, `range.ts` | Verified offline copies and byte ranges |
| `tools` | Import tool, release checks, test pattern generator |
| `android` | Capacitor project |
| `tests` | Unit, import pipeline and browser tests |

## Decisions

- **Answer key.** The index holds the answers, because the app works offline. Before submission no answer reaches the page, URL, labels or media names. This is formative practice, not an exam.
- **Clips.** Files are named by content hash. Clips are silent H.264 without B-frames and with a keyframe every 15 frames, which makes scrubbing exact. Suitable originals are copied without recompression. Copies with hidden frames from edit lists, or hidden picture areas, are always re-encoded.
- **Offline copies.** Files go into one cache by hash. An update adds new files, re-reads everything, then switches one pointer. Old files are deleted last. A failed update therefore leaves the old set usable, at the cost of holding both sets briefly.
- **History.** Each attempt stores the study version and the reference value shown. Corrections never rewrite results.
- **Fixtures.** A pack is either `fixture` or `release`. Mixed packs fail validation, and release commands reject fixtures.
- **Fullscreen.** The viewer fills the window with CSS and adds browser fullscreen where available, because Android WebView does not provide it.
- **Android.** Backup and device transfer are off, so history does not leave the phone. Capacitor needs the INTERNET permission for its internal localhost address. The app itself makes no network requests. Reference links open in the browser.

## If the library outgrows one download

The compile report warns above 150 MB. That number is a planning choice. Nothing is removed automatically. The proposed next step is optional packs:

1. Add a `pack` column to `studies.csv`, with `starter` as the default.
2. Compile one versioned pack folder per name. The index and manifest formats stay the same.
3. Bundle `starter` in the Android app and offer the others as verified downloads through `OfflineStore`, with one active pointer per pack.
4. Keep every study in exactly one pack, so its views stay together.

Android would then make network requests for optional packs only. This is not built yet.

## Known limits

- Teaching frames are shown as still images. There is no in-app drawing tool.
- Regional practice does not resume after the app is closed. EF rounds do.
- Frame stepping uses the average frame interval. In clips with uneven timing a step can land one frame off. Reviewed phase markers use exact frame times.

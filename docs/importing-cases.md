# Adding and managing cases

Everything here runs on your computer. Nothing is uploaded. Your original files are only read, never changed.

## Before you start

Import only studies that are already de-identified and approved for the channel you plan to use. The tool strips audio and metadata and can black out areas of the picture. It cannot recognize a name in an image, so a person must look at every frame.

## 1. Create a case library (once)

Choose a folder outside this project.

```bash
npm run cases -- init ~/EyeballEF-Library
```

| Folder or file | Purpose |
| --- | --- |
| `incoming` | Put labeled clips here. Subfolders are allowed |
| `studies.csv`, `clips.csv` | The two spreadsheets you review |
| `SPREADSHEET-HELP.txt` | Meaning and allowed values of every column |
| `annotations` | Optional annotated still images |
| `review/index.html` | The page for reviewing clips |
| `backups` | Copies of the spreadsheets from before each change |

Keep consent forms, approvals, reviewer names and patient details somewhere else.

## 2. Name the clips

`<random-study-ID>_<view>_EF<value-or-range>_<clip-number>.<extension>`

Examples: `K7Q9_A4C_EF52_01.mp4`, `M8W3_A2C_EF50-55_01.mov`, `R4N7_A4C_EFUNK_01.mp4`

| View code | Meaning |
| --- | --- |
| A4C, A2C, A3C | Apical four-, two- and three-chamber |
| PLAX | Parasternal long axis |
| PSAX-BASE, PSAX-MID, PSAX-APEX | Short axis at mitral, papillary and apical level |
| PSAX | Short axis, level not known. The tool never guesses a level |

- One ID is one examination. A later examination of the same person gets a new ID.
- Never use names, initials, dates, accession numbers or record numbers, or anything made from them. The tool refuses IDs that look like these, and IDs that Excel would turn into dates or numbers.
- To get unused random IDs:

```bash
npm run cases -- new-id 10
```

## 3. Check, then import

The dry run lists every problem and changes nothing.

```bash
npm run cases -- scan --dry-run
```

```bash
npm run cases -- scan
```

Scanning again is safe. It adds new rows and leaves your entries alone.

| Message | What to do |
| --- | --- |
| Filenames disagree on EF | Check the report. Rename the wrong file |
| Study ID is already in the library | Same examination: scan with `--same-exam K7Q9`. Different examination: give it a new ID |
| Files share a view and clip number | Renumber one |
| Identical video files | Two labels point to the same clip. Remove the wrong one |
| Video changed since import | If intended, scan with `--accept-changed K7Q9_A4C_01`, then prepare and review it again |

## 4. Approve a picture quality (first time, or when sources change)

```bash
npm run cases -- quality
```

Open `quality/compare.html`. Compare the samples at normal speed, half speed and paused. Look at speckle and endocardial borders. Then approve one setting.

```bash
npm run cases -- approve-quality 19
```

A lower number keeps more detail and makes larger files. Clips that are already suitable are copied without recompression.

## 5. Make teaching copies

```bash
npm run cases -- prepare
```

The report lists sizes, dropped frames and any quality concern. The tool never trims a clip, so confirm yourself that each one holds a complete beat.

## 6. Review every clip

Open `review/index.html`. For each clip:

1. Step through every frame. The contact sheet shows all of them.
2. Look for names, dates, sites, device overlays and **printed EF values or other answer clues**.
3. Check the thumbnail, teaching frames and the metadata list.
4. If anything remains in the picture, enter an area in `crop` or `masks` in `clips.csv` as `x:y:width:height`, run prepare again, and review again.
5. When it is clean, set the five `deid_` columns to `pass`, copy the review code, and set `clip_review` to `approved`.

The review code ties your decision to the exact files you saw. If a file changes, the code stops matching and the clip is left out until you review it again.

In `studies.csv`, fill in the method, source type and wall motion summary, then set `clinician_review` and `distribution_clearance`. Only fully approved rows are released.

### Optional regional labels

- `segments`: list what was reviewed, such as `mid_inferior:hypokinesis; basal_inferior:normal`. Segments you leave out are treated as not reviewed, never as normal.
- `ALL:normal` states that every segment of that view was reviewed and is normal.
- `regional_visibility`: `visible`, `reviewed_normal`, `global_only`, `not_visible` (the study has a finding that this clip does not show) or `not_assessable`.
- Labels ship only when `regional_review` is `approved`.

### Optional end-diastole and end-systole

Enter the frame numbers shown on the review page and set `phase_review` to `approved`. Without approval the app shows no phase buttons.

See [examples/studies.csv](examples/studies.csv) and [examples/clips.csv](examples/clips.csv). They show the format only and describe no real study.

## 7. Build the release

```bash
npm run cases -- compile
```

```bash
npm run build:release
```

The compile report lists what was included, what was left out and why, and the total size. If an approved row has an error, nothing is built and the previous release stays as it was. Continue with [release-web.md](release-web.md) or [release-android.md](release-android.md).

## Correct a case

Edit the spreadsheet, then repeat step 7. If you correct an EF that is also in a filename, set `ef_conflict_resolution` to `use_spreadsheet`. Learners keep the results they had, measured against the value shown at the time. Their history marks the case as updated.

## Remove a case

Set `clip_review` to `rejected` for one clip, or `clinician_review` to `rejected` for a whole study. Then repeat step 7 and publish. Deleting only the original file does not remove the case.

Web users lose a removed case when they update their offline copy. Android users lose it when they install the new version. A copy already downloaded cannot be recalled, so be certain before release.

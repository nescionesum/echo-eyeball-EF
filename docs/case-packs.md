# Case packs

A case pack is a ZIP file. Anyone with the app can add it from the **Cases** tab. The videos are copied into the app on that device, so they work offline. The app sends them nowhere.

`npm run example-pack` makes an example, `build/example-case-packs.zip`, from test patterns.

## Layout

One folder per case. Each folder holds its videos and one `case.txt`.

```
EF practice.zip
  pack.txt            optional
  Case 1/
    case.txt
    a4c.mp4
    plax.mp4
  Case 2/
    case.txt
    psax-mid.mp4
```

- Videos: MP4 (H.264) is the safe choice. MOV and WebM work if the device can play them. AVI and DICOM do not. A video that cannot play is reported and left out.
- Put the view in the file name: `a4c`, `a2c`, `a3c`, `a5c`, `plax`, `psax`, `psax-base`, `psax-mid`, `psax-apex`, `psax-av`, `subcostal`. Otherwise add a `View:` line.
- Two or more views of one patient belong in one folder. "Multiple views" practice leaves out cases with only one view. "Single view" practice includes them.

## case.txt

Only the lines you need. The Cases tab can save a blank template.

```
Title: Anterior MI
EF: 35
EF method: biplane Simpson
Quality: good
RWMA: mid anteroseptal = hypokinesis
RWMA: apical = akinesis
Other segments: normal
Valve: mitral regurgitation = moderate
Findings: Dilated LV. No effusion.
Teaching: Compare the base with the apex in A4C.
```

| Line | What to write |
| --- | --- |
| `EF` | `35`, a range such as `50-55`, or `unknown`. Ranges give feedback but no score. Unknown leaves the case out of Guess the EF |
| `EF method` | For example `biplane Simpson`, `visual`, `3D` |
| `Function` | `normal`, `global`, `regional` or `both` |
| `Quality` | `good`, `limited` or `poor` |
| `RWMA` | One line per finding: `segment = motion`. Or `RWMA: none` |
| `Other segments` | `normal`, if every segment you did not list was reviewed and is normal |
| `RWMA not visible in` | File names in which the finding cannot be seen |
| `RWMA note` | Explanation shown after an answer in Regional motion |
| `Valve` | One line per finding: `aortic stenosis = severe`. `AS`, `AR`, `MR`, `MS`, `TR`, `TS`, `PS` and `PR` also work |
| `Findings`, `Teaching` | Free text, more than one line if needed |
| `Credit` | Source or license |
| `View` | `clip1.mp4 = A4C` |
| `ID` | Optional short name that stays the same if you rename the folder |

- Segments use the 17-segment names, such as `mid inferoseptal`. A level (`apical`) or a wall (`inferior`) means every segment in it.
- Motion: `normal`, `hypokinesis`, `akinesis`, `dyskinesis`.
- Valve grades: `none`, `trace`, `mild`, `moderate`, `severe`.
- Leave RWMA out if nobody reviewed wall motion. The app then keeps the case out of Regional motion and does not assume it is normal.

Title, findings, valves and teaching notes appear only after an answer in Guess the EF. Explore always shows them.

## Several packs, or one large pack

`pack.txt` names a pack:

```
Pack: Valve evaluation
Pack ID: valves
About: 20 cases, all severities
```

- Each pack has its own tick box, so EF and valve cases can stay separate.
- For a combined file, put each pack in its own folder with its own `pack.txt`, then ZIP the folders together. The app adds them as separate packs.
- To send a correction, share a new ZIP with the same Pack ID. It replaces the old pack in full, so include every case. Past results are kept.
- Without `pack.txt`, the ZIP's file name is the pack name.

Valve findings are stored and shown. A valve quiz does not exist yet. Packs made now will not need changes for the valve fields listed here.

## Before sharing

- Check every frame for names, dates and numbers burned into the picture. The app cannot detect these.
- Keep patient details out of file names, folder names and text files.
- The app warns about sound and hidden text labels in MP4 files but does not change your files. To remove both without recompressing:

```bash
ffmpeg -i input.mp4 -map 0:v:0 -c copy -map_metadata -1 -fflags +bitexact a4c.mp4
```

- A ZIP is not encrypted. Anyone who has it can read the answers.

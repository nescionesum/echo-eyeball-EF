# Web release

`npm run build:release` writes a static site to `dist`. Any static host works, at the root of a domain or in a subfolder. Nothing has been published for you.

The host must provide:

- HTTPS. Offline use and installation do not work without it.
- Byte-range requests for `.mp4`. Most static hosts support this.
- `Cache-Control: no-cache` for `index.html`, `sw.js`, `content/index.json` and `content/manifest.json`. Files in `assets`, `content/media`, `content/poster` and `content/frame` have content-based names and can be cached for a year.

Anyone who can open the site can download the clips and the answer key. If your clearance covers a limited audience, put the site behind your institution's sign-in. Clear studies as `web` or `web+android` only when that audience is covered.

Upload the whole `dist` folder as one release. Upload `content/media` first if your host cannot switch versions in one step.

To test locally at http://localhost:4173, which browsers treat as secure:

```bash
npm run preview
```

## What learners see after an update

- Online without a download: the new cases on the next visit.
- With an offline copy: the old set keeps working. The Offline use panel offers the update, and the switch happens only after every new file is verified.
- App code: a banner offers a reload once the new version is fully stored.

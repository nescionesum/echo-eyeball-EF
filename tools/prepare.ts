/** Makes de-identified teaching copies and the local page used to review them. Originals are only read. */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Row } from './csv.ts';
import { hashFile, mb, PlainError, sha256, type Library, type Prepared } from './library.ts';
import { checkClean, compareTiming, encode, ffmpeg, filters, frameTimes, hiddenFrames, parseBox, parseBoxes, probe, reencodeReasons, ssim, streamCopy } from './media.ts';

const RECIPE_VERSION = 1;
export const splitList = (s: string | undefined) => (s ?? '').split(';').map(x => x.trim()).filter(Boolean);
const mean = (t: number[]) => t.length > 1 ? (t.at(-1)! - t[0]!) / (t.length - 1) : 0;

/** Changes when the source, edits, teaching images or approved quality change. */
export function recipeOf(lib: Library, row: Row, sourceSha: string, crf: number): string {
  const frames = splitList(row.teaching_frames).map(f => {
    const file = lib.at('annotations', path.basename(f));
    return [f, existsSync(file) ? sha256(readFileSync(file)) : 'missing'];
  });
  return sha256(JSON.stringify([RECIPE_VERSION, sourceSha, row.crop ?? '', row.masks ?? '', crf, frames])).slice(0, 16);
}

export interface PrepareResult { made: string[]; current: number; problems: string[]; report: string }

export async function prepare(lib: Library): Promise<PrepareResult> {
  lib.requireExists();
  const ledger = lib.ledger();
  const crf = ledger.quality?.approvedCrf;
  if (!crf) throw new PlainError('No quality setting has been approved yet. Run "npm run cases -- quality", compare the samples, then run "npm run cases -- approve-quality <setting>".');
  const rejected = new Set(lib.studies().rows.filter(r => r.clinician_review === 'rejected' || r.distribution_clearance === 'rejected').map(r => r.study_id));
  const rows = lib.clips().rows.filter(r => r.clip_review !== 'rejected' && !rejected.has(r.study_id));
  const res: PrepareResult = { made: [], current: 0, problems: [], report: '' };
  const lines: string[] = [];
  const cards: string[] = [];
  let before = 0, after = 0;
  const tmp = lib.at('teaching', 'tmp');

  for (const row of rows) {
    const id = row.clip_id!;
    const rec = ledger.clips[id];
    if (!rec) { res.problems.push(`${id}: no imported file matches this row. Run scan.`); continue; }
    try {
      const recipe = recipeOf(lib, row, rec.sha256, crf);
      const have = rec.prepared;
      const src = lib.at('incoming', rec.sourceFile);
      if (!(have?.recipe === recipe && existsSync(lib.at('teaching', have.media)) && existsSync(lib.at('teaching', have.poster)))) {
        if (!existsSync(src)) throw new PlainError('The original file is missing from the incoming folder.');
        if (await hashFile(src) !== rec.sha256) throw new PlainError('The original file changed since the last scan. Run scan.');
        rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
        const made = await makeCopy(lib, row, src, recipe, crf, tmp);
        res.problems.push(...made.concerns.map(c => `${id}: ${c}`));
        rec.prepared = made.prepared;
        lib.saveLedger(ledger);
        before += statSync(src).size; after += made.prepared.bytes;
        lines.push(`  ${id}: ${made.how}. ${made.prepared.times.length} frames, ${mb(made.prepared.bytes)}.`);
        res.made.push(id);
      } else res.current++;
      cards.push(await card(id, row, rec.prepared!, src));
    } catch (e) { res.problems.push(`${id}: ${(e as Error).message}`); }
  }
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(lib.at('review', 'index.html'), reviewPage(cards.join('')));
  res.report = [
    `TEACHING COPIES (approved setting ${crf})`, '',
    `Made: ${res.made.length}. Already up to date: ${res.current}.`, ...lines,
    ...(res.made.length ? [`Size of new copies: ${mb(after)} from ${mb(before)} of originals.`] : []), '',
    res.problems.length ? `Problems or quality concerns:\n${res.problems.map(p => '  - ' + p).join('\n')}` : 'No dropped frames, timing changes or leftover metadata.', '',
    `Next: open ${lib.at('review', 'index.html')}, check every clip, and record the result in clips.csv.`, '',
  ].join('\n');
  return res;
}

async function makeCopy(lib: Library, row: Row, src: string, recipe: string, crf: number, tmp: string) {
  const p = await probe(src);
  const crop = row.crop ? parseBox(row.crop, p) : null;
  const masks = parseBoxes(row.masks ?? '', p);
  const vf = filters(p, crop, masks);
  const srcTimes = await frameTimes(src);
  const reasons = reencodeReasons(p, !!crop || masks.length > 0, await hiddenFrames(src, srcTimes.length));
  const out = path.join(tmp, 'clip.mp4');
  if (reasons.length) await encode(src, out, vf, crf); else await streamCopy(src, out);
  const times = await frameTimes(out);
  const concerns = compareTiming(srcTimes, times);
  const dirty = await checkClean(out);
  if (dirty.length) throw new PlainError(`The teaching copy is not clean. ${dirty.join(' ')}`);
  let how = 'copied without recompression';
  if (reasons.length) {
    const s = await ssim(src, out, vf);
    how = `converted because ${reasons.join(', ')}; similarity ${s.toFixed(4)}`;
    if (!(s >= 0.97)) concerns.push(`Similarity ${s.toFixed(4)} is below 0.97. Check image detail.`);
  }
  if (srcTimes.length < 10) concerns.push(`Only ${srcTimes.length} frames. Confirm the clip holds a complete beat.`);

  const poster = path.join(tmp, 'poster.jpg');
  await ffmpeg(['-i', out, '-frames:v', '1', '-vf', "scale='trunc(min(400,iw*sar)/2)*2':-2,setsar=1", '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-q:v', '4', poster]);

  const teachingFrames: Prepared['teachingFrames'] = [];
  for (const name of splitList(row.teaching_frames)) {
    if (path.basename(name) !== name) throw new PlainError(`Teaching frame "${name}" must be a filename in the annotations folder.`);
    const file = lib.at('annotations', name);
    if (!existsSync(file)) throw new PlainError(`Teaching frame "${name}" is not in the annotations folder.`);
    const clean = path.join(tmp, `frame-${teachingFrames.length}.png`);
    await ffmpeg(['-i', file, '-frames:v', '1', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-pix_fmt', 'rgb24', clean]);
    teachingFrames.push({ file: name, ...keep(lib, clean, 'frame', 'png') });
  }
  const m = keep(lib, out, 'media', 'mp4'), t = keep(lib, poster, 'poster', 'jpg');
  const q = await probe(lib.at('teaching', m.out));
  const [sn, sd] = q.sar.split(':').map(Number) as [number, number];
  const prepared: Prepared = {
    recipe, media: m.out, poster: t.out, mediaSha: m.sha, posterSha: t.sha, teachingFrames, times,
    // The prefix keeps spreadsheets from reading the code as a number.
    reviewCode: 'R-' + sha256([m.sha, t.sha, ...teachingFrames.map(f => f.sha)].join()).slice(0, 8),
    bytes: statSync(lib.at('teaching', m.out)).size,
    width: Math.round(q.width * sn / sd), height: q.height,
    duration: Math.max(q.duration, times.at(-1)! + mean(times)),
    method: reasons.length ? 'encoded' : 'copied',
  };
  return { prepared, concerns, how };
}

/** Files are named by content hash, so names never carry a study ID or an answer. */
function keep(lib: Library, file: string, dir: string, ext: string) {
  const sha = sha256(readFileSync(file));
  const out = `${dir}/${sha.slice(0, 24)}.${ext}`;
  renameSync(file, lib.at('teaching', out));
  return { out, sha };
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

async function card(id: string, row: Row, p: Prepared, src: string): Promise<string> {
  let source: string;
  try {
    const s = await probe(src);
    const tags = Object.entries(s.tags);
    source = `Source audio: ${s.hasAudio ? '<b>present, removed</b>' : 'none'}. Source metadata: ${tags.length ? `<b>${tags.length} item(s), removed</b><ul>${tags.map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>` : 'none found'}`;
  } catch { source = 'The original file is not available.'; }
  return `<article data-times='${JSON.stringify(p.times)}'><h2>${esc(id)}</h2>
<p>Review code <code>${p.reviewCode}</code> ${row.review_code === p.reviewCode ? '<b class=ok>matches clips.csv</b>' : '<b class=todo>needs review</b>'} · ${p.width}×${p.height} · ${p.times.length} frames · ${mb(p.bytes)} · ${p.method}</p>
<div class=pair><video muted playsinline preload=metadata src="../teaching/${p.media}"></video><div><h3>Thumbnail</h3><img src="../teaching/${p.poster}" alt="Thumbnail">${p.teachingFrames.map(f => `<h3>${esc(f.file)}</h3><img src="../teaching/${f.out}" alt="Teaching frame">`).join('')}</div></div>
<div class=bar><button data-play>Play or pause</button><button data-half>Half speed</button><button data-d=-1>Previous frame</button><button data-d=1>Next frame</button><output>Frame 1 of ${p.times.length}</output></div>
<p>${source} Teaching copy: no audio, no metadata (checked by the tool, confirm here).</p>
<details><summary>Step through every frame as a contact sheet</summary><div class=sheet data-sheet="../teaching/${p.media}"></div></details></article>`;
}

const reviewPage = (cards: string) => `<!doctype html><meta charset="utf-8"><title>Clip review</title><style>
body{background:#0a1017;color:#edf4fa;font:16px/1.5 system-ui;margin:20px auto;max-width:1200px;padding:0 16px}article{border:1px solid #273645;border-radius:12px;padding:16px;margin:20px 0}
video{width:100%;background:#000}.pair{display:grid;grid-template-columns:2fr 1fr;gap:16px}img{max-width:100%}button{font:inherit;padding:8px 14px;margin:8px 8px 8px 0;background:#182532;color:inherit;border:1px solid #304151;border-radius:8px}
code{background:#143637;color:#64e3cd;padding:3px 8px;border-radius:6px;user-select:all}.ok{color:#64e3cd}.todo{color:#ffcc82}.sheet{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px}.sheet canvas{width:100%}</style>
<h1>Clip review</h1><p>Local working file. Do not share. For each clip: check every frame, overlays, audio, metadata and images for identifiers and for printed EF or other answer clues. Renaming a file does not remove what is in the picture. If anything remains, add a crop or mask in clips.csv and run prepare again. When a clip is clean, set the five deid columns to <b>pass</b> and copy its review code.</p>${cards || '<p>No clips yet.</p>'}
<script>
document.querySelectorAll('article').forEach(a=>{const t=JSON.parse(a.dataset.times),v=a.querySelector('video'),o=a.querySelector('output');let n=0;
const mid=i=>(t[i]+(t[i+1]??t[i]+.02))/2,at=()=>{let i=0;while(i+1<t.length&&t[i+1]<=v.currentTime+1e-4)i++;return i},show=()=>{n=at();o.textContent='Frame '+(n+1)+' of '+t.length};
v.ontimeupdate=v.onseeked=show;v.onended=()=>{v.currentTime=0;v.play()};
a.querySelector('[data-play]').onclick=()=>v.paused?v.play():v.pause();
a.querySelector('[data-half]').onclick=e=>{v.playbackRate=v.playbackRate===1?.5:1;e.target.textContent=v.playbackRate===1?'Half speed':'Normal speed'};
a.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{v.pause();v.currentTime=mid(Math.min(t.length-1,Math.max(0,at()+ +b.dataset.d)))});
a.querySelector('details').addEventListener('toggle',async e=>{const s=a.querySelector('.sheet');if(!e.target.open||s.children.length)return;
 const w=document.createElement('video');w.muted=true;w.preload='auto';w.src=s.dataset.sheet;await new Promise(r=>w.onloadeddata=r);
 for(let i=0;i<t.length;i++){await new Promise(r=>{w.onseeked=r;w.currentTime=mid(i)});const f=document.createElement('figure');f.style.margin=0;const c=document.createElement('canvas');c.width=w.videoWidth;c.height=w.videoHeight;c.getContext('2d').drawImage(w,0,0);f.append(c,'Frame '+(i+1));s.append(f)}})});
</script>`;

/** Encodes a representative sample at several quality settings so a person can compare and approve one. */
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mb, PlainError, stamp, type Library } from './library.ts';
import { compareTiming, encode, filters, frameTimes, parseBox, parseBoxes, probe, ssim } from './media.ts';

export const CANDIDATES = [16, 19, 22];

export async function compareQuality(lib: Library, opts: { sample?: number; candidates?: number[] } = {}): Promise<string> {
  lib.requireExists();
  const ledger = lib.ledger();
  const rows = lib.clips().rows.filter(r => r.clip_review !== 'rejected' && ledger.clips[r.clip_id!]);
  if (!rows.length) throw new PlainError('There are no imported clips to compare. Run scan first.');
  const candidates = opts.candidates ?? CANDIDATES;
  // Representative sample: spread over view, codec and picture size before repeating any combination.
  const seen = new Map<string, number>();
  const ranked = [];
  for (const r of rows) {
    const src = lib.at('incoming', ledger.clips[r.clip_id!]!.sourceFile);
    try {
      const p = await probe(src);
      const kind = `${r.view}|${p.codec}|${p.width}x${p.height}`;
      const n = seen.get(kind) ?? 0; seen.set(kind, n + 1);
      ranked.push({ r, p, src, n });
    } catch { /* reported by scan */ }
  }
  const sample = ranked.sort((a, b) => a.n - b.n).slice(0, opts.sample ?? 6);
  if (!sample.length) throw new PlainError('None of the original files could be read. Check the incoming folder.');
  rmSync(lib.at('quality'), { recursive: true, force: true });
  mkdirSync(lib.at('quality'), { recursive: true });

  const totals = new Map(candidates.map(c => [c, 0]));
  const lines: string[] = [], sections: string[] = [], concerns: string[] = [];
  let sourceTotal = 0;
  for (const { r, p, src } of sample) {
    const id = r.clip_id!;
    const vf = filters(p, r.crop ? parseBox(r.crop, p) : null, parseBoxes(r.masks ?? '', p));
    const times = await frameTimes(src);
    sourceTotal += statSync(src).size;
    await encode(src, lib.at('quality', `${id}-reference.mp4`), vf, 1);
    const cells = [`<figure><video muted loop playsinline src="${id}-reference.mp4"></video><figcaption>Reference (near lossless)</figcaption></figure>`];
    for (const crf of candidates) {
      const name = `${id}-q${crf}.mp4`, out = lib.at('quality', name);
      await encode(src, out, vf, crf);
      const bytes = statSync(out).size, score = await ssim(src, out, vf);
      totals.set(crf, totals.get(crf)! + bytes);
      concerns.push(...compareTiming(times, await frameTimes(out)).map(x => `${id} at setting ${crf}: ${x}`));
      if (!(score >= 0.97)) concerns.push(`${id} at setting ${crf}: similarity ${score.toFixed(4)} is below 0.97. Look closely at speckle and endocardial borders.`);
      lines.push(`  ${id}  setting ${crf}  ${mb(bytes)}  similarity ${score.toFixed(4)}`);
      cells.push(`<figure><video muted loop playsinline src="${name}"></video><figcaption>Setting ${crf} · ${mb(bytes)} · similarity ${score.toFixed(4)}</figcaption></figure>`);
    }
    sections.push(`<section><h2>${id}</h2><div>${cells.join('')}</div></section>`);
  }
  writeFileSync(lib.at('quality', 'compare.html'), page(sections.join('')));
  ledger.quality = { ...ledger.quality, candidates, comparedAt: stamp() };
  lib.saveLedger(ledger);
  return [
    `QUALITY COMPARISON on ${sample.length} clip${sample.length > 1 ? 's' : ''}. A lower setting number keeps more detail and makes larger files.`, '',
    ...lines, '',
    `Originals: ${mb(sourceTotal)}`,
    ...candidates.map(c => `Setting ${c}: ${mb(totals.get(c)!)} for the sample`), '',
    concerns.length ? `Quality or timing concerns:\n${concerns.map(c => '  - ' + c).join('\n')}` : 'No dropped frames, timing changes or low similarity scores.', '',
    `Open ${lib.at('quality', 'compare.html')} and compare at normal speed, half speed and paused.`,
    'Then approve one setting, for example: npm run cases -- approve-quality ' + candidates[Math.floor(candidates.length / 2)], '',
  ].join('\n');
}

export function approveQuality(lib: Library, crf: number) {
  const ledger = lib.ledger();
  if (!ledger.quality?.candidates.includes(crf)) throw new PlainError(ledger.quality ? `Setting ${crf} was not compared. Choose ${ledger.quality.candidates.join(', ')}.` : 'Run the quality comparison first: npm run cases -- quality');
  ledger.quality.approvedCrf = crf;
  ledger.quality.approvedAt = stamp();
  lib.saveLedger(ledger);
}

const page = (body: string) => `<!doctype html><meta charset="utf-8"><title>Quality comparison</title><style>
body{background:#0a1017;color:#edf4fa;font:15px system-ui;margin:20px}nav{position:sticky;top:0;background:#0a1017;padding:10px 0;z-index:1}
button{font:inherit;padding:10px 16px;margin-right:8px;background:#182532;color:inherit;border:1px solid #304151;border-radius:8px}
section div{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:10px}figure{margin:0}video{width:100%;background:#000}figcaption{color:#a2b4c5}</style>
<h1>Quality comparison</h1><p>Local working file. Do not share.</p>
<nav><button data-r="1">Normal speed</button><button data-r="0.5">Half speed</button><button data-p>Pause all</button><button data-s="-1">Previous frame</button><button data-s="1">Next frame</button></nav>${body}
<script>const v=[...document.querySelectorAll('video')];
document.querySelectorAll('button').forEach(b=>b.onclick=()=>{
 if(b.dataset.r){v.forEach(x=>{x.playbackRate=+b.dataset.r;x.currentTime=0;x.play()})}
 else if('p' in b.dataset){const t=v[0].currentTime;v.forEach(x=>{x.pause();x.currentTime=t%x.duration})}
 else v.forEach(x=>{x.pause();x.currentTime=Math.max(0,x.currentTime+b.dataset.s/30)})})</script>`;

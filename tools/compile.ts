/** Turns reviewed rows into a versioned release pack. Pending and rejected cases never enter it. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sameEF } from '../src/shared/filename.ts';
import {
  SCHEMA_VERSION, validateIndex, type Asset, type CaseIndex, type Channel, type Clip, type EFMethod, type GlobalFunction,
  type PackManifest, type Quality, type RegionalVisibility, type SourceType, type Study,
} from '../src/shared/model.ts';
import { isMotion, isSegment, isView, VIEW_SEGMENTS, type Motion, type Segment, type View } from '../src/shared/views.ts';
import type { Row } from './csv.ts';
import { atomicWrite, mb, PlainError, sha256, type Library, type Prepared } from './library.ts';
import { recipeOf, splitList } from './prepare.ts';
import { efFromRow } from './scan.ts';
import { checkAllowed, CLIP_COLUMNS, DEID_COLUMNS, STUDY_COLUMNS } from './schema.ts';

export interface CompileResult { dir: string; index: CaseIndex; manifest: PackManifest; report: string }

/** Parses "mid_inferior:hypokinesis; basal_inferior:normal". ALL:normal is a reviewer's explicit statement about the whole view. */
export function parseSegments(text: string, view: View): { segments: Partial<Record<Segment, Motion>>; errors: string[] } {
  const segments: Partial<Record<Segment, Motion>> = {};
  const errors: string[] = [];
  const explicit = new Set<string>();
  for (const part of splitList(text)) {
    const [seg = '', motion = '', extra] = part.split(':').map(s => s.trim());
    if (extra !== undefined || !motion) { errors.push(`"${part}" should look like mid_inferior:hypokinesis.`); continue; }
    if (seg === 'ALL') {
      if (motion !== 'normal') { errors.push('ALL can only be used as ALL:normal.'); continue; }
      for (const s of VIEW_SEGMENTS[view]) if (!explicit.has(s)) segments[s] = 'normal';
      continue;
    }
    if (!isSegment(seg)) { errors.push(`"${seg}" is not a known segment.`); continue; }
    if (!isMotion(motion)) { errors.push(`"${motion}" is not a known motion type.`); continue; }
    if (!VIEW_SEGMENTS[view].includes(seg)) { errors.push(view === 'PSAX' ? 'Segments cannot be labeled when the short-axis level is unknown.' : `${seg} is not a segment of ${view}.`); continue; }
    if (explicit.has(seg)) { errors.push(`${seg} is listed twice.`); continue; }
    explicit.add(seg); segments[seg] = motion;
  }
  return { segments, errors };
}

/** Text that could identify a person or a visit. */
export function textConcerns(text: string): string[] {
  const out: string[] = [];
  if (/\b\d{6,}\b/.test(text)) out.push('a long number');
  if (/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(text)) out.push('a date');
  if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(,|st|nd|rd|th)/i.test(text)) out.push('a date');
  if (/[\w.]+@[\w.]+\.\w+/.test(text)) out.push('an email address');
  if (/\b(MRN|DOB|accession)\b/i.test(text)) out.push('a record label');
  return [...new Set(out)];
}

export function compile(lib: Library, opts: { channel?: Channel } = {}): CompileResult {
  lib.requireExists();
  const channel = opts.channel ?? 'web+android';
  const ledger = lib.ledger();
  const crf = ledger.quality?.approvedCrf ?? 0;
  const errors: string[] = [], excluded: string[] = [], warnings: string[] = [];
  const studies: Study[] = [];
  const files = new Map<string, string>();
  const clipRows = lib.clips().rows;
  const studyRows = lib.studies().rows;
  const count = (rows: Row[], k: string) => rows.reduce((m, r) => m.set(r[k]!, (m.get(r[k]!) ?? 0) + 1), new Map<string, number>());
  for (const [id, n] of count(studyRows, 'study_id')) if (n > 1) errors.push(`${id} is on ${n} rows of studies.csv.`);
  for (const [id, n] of count(clipRows, 'clip_id')) if (n > 1) errors.push(`${id} is on ${n} rows of clips.csv.`);
  for (const c of clipRows) if (!studyRows.some(s => s.study_id === c.study_id)) errors.push(`${c.clip_id}: study ${c.study_id} is not in studies.csv.`);

  for (const s of studyRows) {
    const id = s.study_id!;
    const bad = checkAllowed(STUDY_COLUMNS, s);
    if (bad.length) { errors.push(...bad.map(b => `${id}: ${b}`)); continue; }
    if (s.clinician_review !== 'approved') { excluded.push(`${id}: clinician_review is ${s.clinician_review || 'pending'}.`); continue; }
    const clear = s.distribution_clearance!;
    if (!(clear === channel || clear === 'web+android')) { excluded.push(`${id}: distribution_clearance is ${clear || 'pending'}, not ${channel}.`); continue; }
    if ((s.source_type === 'test_fixture') !== lib.fixture) { errors.push(`${id}: test fixtures can never be part of a release.`); continue; }
    const ef = efFromRow(s);
    if (typeof ef === 'string') { errors.push(`${id}: ${ef}`); continue; }
    const mine = clipRows.filter(c => c.study_id === id);
    const mismatch = mine.find(c => ledger.clips[c.clip_id!] && !sameEF(ledger.clips[c.clip_id!]!.filenameEF, ef));
    if (mismatch && s.ef_conflict_resolution !== 'use_spreadsheet') { errors.push(`${id}: studies.csv and the filename of ${mismatch.clip_id} give different EFs. Check the source report, then set ef_conflict_resolution to use_spreadsheet if studies.csv is right.`); continue; }
    for (const k of ['teaching_pearl', 'pearl_source', 'attribution']) for (const t of textConcerns(s[k] ?? '')) warnings.push(`${id}: ${k} contains what looks like ${t}. Confirm it identifies no one.`);

    const clips: Clip[] = [];
    for (const c of mine) {
      const r = buildClip(lib, c, ledger.clips[c.clip_id!], crf, warnings);
      if ('excluded' in r) excluded.push(`${c.clip_id}: ${r.excluded}`);
      else if ('errors' in r) errors.push(...r.errors.map(e => `${c.clip_id}: ${e}`));
      else { clips.push(r.clip); r.files.forEach(([rel, sha]) => files.set(rel, sha)); }
    }
    if (!clips.length) { excluded.push(`${id}: no approved clips.`); continue; }
    clips.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    const body = {
      id, ef, method: (s.ef_method || 'unknown') as EFMethod, sourceType: (s.source_type || 'unknown') as SourceType,
      globalFunction: (s.wall_motion_summary || 'unknown') as GlobalFunction,
      ...(s.teaching_pearl && { pearl: s.teaching_pearl }), ...(s.pearl_source && { pearlSource: s.pearl_source }), ...(s.attribution && { attribution: s.attribution }),
      clips,
    };
    studies.push({ ...body, version: sha256(JSON.stringify(body)).slice(0, 12) });
  }

  if (errors.length) throw new PlainError(`The release was not built. The previous release is unchanged. Fix these first:\n${errors.map(e => '  - ' + e).join('\n')}`);
  if (!studies.length) throw new PlainError(`The release was not built because no case is fully approved.\n${excluded.map(e => '  - ' + e).join('\n')}`);
  studies.sort((a, b) => a.id.localeCompare(b.id));

  const contentVersion = 'v-' + sha256(JSON.stringify([SCHEMA_VERSION, channel, studies])).slice(0, 12);
  const index: CaseIndex = { schemaVersion: SCHEMA_VERSION, contentVersion, kind: lib.fixture ? 'fixture' : 'release', channel, createdAt: new Date().toISOString().slice(0, 10), studies };
  const invalid = validateIndex(index);
  if (invalid.length) throw new Error('Internal check failed:\n' + invalid.join('\n'));

  const dir = lib.at('releases', contentVersion), tmp = dir + '.tmp';
  rmSync(tmp, { recursive: true, force: true });
  for (const d of ['media', 'poster', 'frame']) mkdirSync(path.join(tmp, d), { recursive: true });
  const assets: Asset[] = [];
  for (const [rel, sha] of [...files].sort()) {
    const data = readFileSync(lib.at('teaching', rel));
    if (sha256(data) !== sha) throw new PlainError(`${rel} changed after it was prepared. Delete it and run prepare again.`);
    copyFileSync(lib.at('teaching', rel), path.join(tmp, rel));
    assets.push({ path: rel, bytes: data.length, sha256: sha });
  }
  const text = JSON.stringify(index);
  writeFileSync(path.join(tmp, 'index.json'), text);
  assets.unshift({ path: 'index.json', bytes: Buffer.byteLength(text), sha256: sha256(text) });
  const manifest: PackManifest = { schemaVersion: SCHEMA_VERSION, contentVersion, kind: index.kind, totalBytes: assets.reduce((n, a) => n + a.bytes, 0), assets };
  writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.dirname(dir), { recursive: true });
  // Rename is the last step, so a failed build never leaves a half-written release.
  renameSync(tmp, dir);
  atomicWrite(lib.at('releases', 'latest.json'), JSON.stringify({ contentVersion }));

  const size = (p: string) => assets.filter(a => a.path.startsWith(p)).reduce((n, a) => n + a.bytes, 0);
  const exact = studies.filter(s => s.ef.type === 'exact').length;
  const report = [
    `RELEASE PACK ${contentVersion} for ${channel}${lib.fixture ? ' (TEST FIXTURES, NOT FOR RELEASE)' : ''}`, '',
    `Studies: ${studies.length} (${exact} with an exact EF, ${studies.filter(s => s.ef.type === 'range').length} with a range, ${studies.filter(s => s.ef.type === 'unknown').length} unknown)`,
    `Clips: ${studies.reduce((n, s) => n + s.clips.length, 0)}, of which ${studies.flatMap(s => s.clips).filter(c => c.regional).length} have approved regional labels`,
    `Media: ${mb(size('media/'))}. Thumbnails: ${mb(size('poster/'))}. Teaching frames: ${mb(size('frame/'))}. Total: ${mb(manifest.totalBytes)}`,
    ...(manifest.totalBytes > 150e6 ? ['', 'This pack is over 150 MB. Consider optional packs with a bundled starter set. See docs/architecture.md. Nothing was removed.'] : []),
    ...(warnings.length ? ['', 'Check these:', ...warnings.map(w => '  - ' + w)] : []),
    '', excluded.length ? `Left out of this release:\n${excluded.map(e => '  - ' + e).join('\n')}` : 'Every case was included.', '',
  ].join('\n');
  return { dir, index, manifest, report };
}

type ClipBuild = { excluded: string } | { errors: string[] } | { clip: Clip; files: [string, string][] };

function buildClip(lib: Library, c: Row, rec: { sha256: string; prepared?: Prepared } | undefined, crf: number, warnings: string[]): ClipBuild {
  const bad = checkAllowed(CLIP_COLUMNS, c);
  if (bad.length) return { errors: bad };
  if (c.clip_review !== 'approved') return { excluded: `clip_review is ${c.clip_review || 'pending'}.` };
  const view = c.view!;
  if (!isView(view) || !c.clip_id!.startsWith(`${c.study_id}_${view}_`)) return { errors: ['The study, clip and view columns do not match each other.'] };
  const notPass = DEID_COLUMNS.filter(k => c[k] !== 'pass');
  if (notPass.length) return { excluded: `de-identification review is not complete (${notPass.join(', ')}).` };
  const p = rec?.prepared;
  if (!rec || !p) return { excluded: 'no teaching copy exists. Run prepare.' };
  if (p.recipe !== recipeOf(lib, c, rec.sha256, crf)) return { excluded: 'the source, crop, masks, teaching frames or quality setting changed after the teaching copy was made. Run prepare and review it again.' };
  if (c.review_code !== p.reviewCode) return { excluded: c.review_code ? 'the review code does not match the current teaching copy. Review it again.' : 'review_code is blank. Copy it from the review page.' };
  for (const f of [p.media, p.poster, ...p.teachingFrames.map(t => t.out)]) if (!existsSync(lib.at('teaching', f))) return { excluded: 'a teaching file is missing. Run prepare.' };

  const errors: string[] = [];
  const files: [string, string][] = [[p.media, p.mediaSha], [p.poster, p.posterSha]];
  const n = p.times.length;
  const mid = (text: string | undefined, name: string): number | undefined => {
    if (!text) return undefined;
    const i = Number(text);
    if (!Number.isInteger(i) || i < 1 || i > n) { errors.push(`${name} "${text}" must be a frame number from 1 to ${n}.`); return undefined; }
    return +((p.times[i - 1]! + (p.times[i] ?? p.duration)) / 2).toFixed(4);
  };
  const ed = mid(c.ed_frame, 'ed_frame'), es = mid(c.es_frame, 'es_frame');
  const phases = c.phase_review === 'approved' && (ed !== undefined || es !== undefined) ? { ...(ed !== undefined && { ed }), ...(es !== undefined && { es }) } : undefined;

  const parsed = parseSegments(c.segments ?? '', view);
  // Unapproved labels are drafts. They never ship, so a mistake in one is a warning.
  if (c.regional_review === 'approved') errors.push(...parsed.errors);
  else warnings.push(...parsed.errors.map(e => `${c.clip_id}: draft regional label. ${e}`));
  let regional: Clip['regional'];
  const vis = (c.regional_visibility || 'unknown') as RegionalVisibility;
  if (c.regional_review === 'approved') {
    const motions = Object.values(parsed.segments);
    const abnormal = motions.some(m => m !== 'normal');
    const allReviewed = VIEW_SEGMENTS[view].length > 0 && VIEW_SEGMENTS[view].every(s => parsed.segments[s]);
    if (vis === 'unknown') errors.push('regional_review is approved but regional_visibility is unknown.');
    if (vis === 'visible' && !abnormal) errors.push('regional_visibility is visible but no abnormal segment is listed.');
    if ((vis === 'reviewed_normal' || vis === 'not_visible') && (abnormal || !allReviewed)) errors.push(`${vis} needs every segment of ${view} reviewed as normal. List them, or use ALL:normal if that is what the reviewer found.`);
    const captions = splitList(c.teaching_captions);
    if (captions.length > p.teachingFrames.length) errors.push('There are more captions than teaching frames.');
    if (vis !== 'unknown') regional = {
      visibility: vis, segments: parsed.segments, ...(c.regional_explanation && { explanation: c.regional_explanation }),
      frames: p.teachingFrames.map((t, i) => ({ src: t.out, caption: captions[i] ?? '' })),
    };
    files.push(...p.teachingFrames.map(t => [t.out, t.sha] as [string, string]));
    for (const k of ['regional_explanation', 'teaching_captions']) for (const t of textConcerns(c[k] ?? '')) warnings.push(`${c.clip_id}: ${k} contains what looks like ${t}. Confirm it identifies no one.`);
  }
  if (errors.length) return { errors };
  return {
    files,
    clip: {
      id: c.clip_id!, view, src: p.media, poster: p.poster, bytes: p.bytes, width: p.width, height: p.height,
      duration: +p.duration.toFixed(4), frames: n, frameStep: +(p.duration / n).toFixed(5), quality: (c.quality || 'unknown') as Quality,
      ...(phases && { phases }), ...(regional && { regional }),
    },
  };
}

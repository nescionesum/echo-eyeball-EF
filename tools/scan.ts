/** Reads the incoming folder and proposes new spreadsheet rows. Never edits media and never overwrites annotations. */
import path from 'node:path';
import { formatEF, type ReferenceEF } from '../src/shared/model.ts';
import { parseFilename, sameEF, type ParsedName } from '../src/shared/filename.ts';
import type { Row } from './csv.ts';
import { hashFile, walk, type Library } from './library.ts';
import { probe } from './media.ts';
import { blankRow, CLIP_COLUMNS, STUDY_COLUMNS } from './schema.ts';

export interface ScanOptions { dryRun?: boolean; sameExam?: string[]; acceptChanged?: string[] }
export interface Finding { level: 'problem' | 'note'; where: string; text: string }
export interface ScanResult { newStudies: string[]; newClips: string[]; unchanged: number; findings: Finding[] }

export function efFromRow(r: Row): ReferenceEF | string {
  const num = (k: string) => { const v = r[k]?.trim(); return v && /^\d{1,3}(\.\d+)?$/.test(v) && Number(v) <= 100 ? Number(v) : null; };
  if (r.ef_type === 'unknown') return r.ef_value || r.ef_low || r.ef_high ? 'ef_type is unknown but an EF value is filled in.' : { type: 'unknown' };
  if (r.ef_type === 'exact') {
    const v = num('ef_value');
    if (v === null) return `ef_value "${r.ef_value}" is not a number from 0 to 100.`;
    return r.ef_low || r.ef_high ? 'ef_type is exact but a range is also filled in.' : { type: 'exact', value: v };
  }
  if (r.ef_type === 'range') {
    const low = num('ef_low'), high = num('ef_high');
    if (low === null || high === null || low >= high) return `EF range "${r.ef_low}" to "${r.ef_high}" is not valid.`;
    return r.ef_value ? 'ef_type is range but ef_value is also filled in.' : { type: 'range', low, high };
  }
  return `ef_type "${r.ef_type}" is not valid. Use exact, range or unknown.`;
}
const efColumns = (ef: ReferenceEF): Row => ({
  ef_type: ef.type,
  ef_value: ef.type === 'exact' ? String(ef.value) : '',
  ef_low: ef.type === 'range' ? String(ef.low) : '',
  ef_high: ef.type === 'range' ? String(ef.high) : '',
});

interface Candidate extends ParsedName { file: string; rel: string; sha: string }

export async function scan(lib: Library, opts: ScanOptions = {}): Promise<ScanResult> {
  lib.requireExists();
  const studies = lib.studies(), clips = lib.clips(), ledger = lib.ledger();
  const res: ScanResult = { newStudies: [], newClips: [], unchanged: 0, findings: [] };
  const problem = (where: string, text: string) => res.findings.push({ level: 'problem', where, text });
  const note = (where: string, text: string) => res.findings.push({ level: 'note', where, text });
  const upper = (a?: string[]) => new Set((a ?? []).map(s => s.trim().toUpperCase()));
  const sameExam = upper(opts.sameExam), accept = upper(opts.acceptChanged);

  const found: Candidate[] = [];
  const presentKeys = new Set<string>();
  for (const file of walk(lib.incoming)) {
    const rel = path.relative(lib.incoming, file);
    const parsed = parseFilename(path.basename(file));
    if (!parsed.ok) { parsed.errors.forEach(e => problem(rel, e)); continue; }
    presentKeys.add(parsed.value.clipKey);
    parsed.notes.forEach(n => note(rel, n));
    try {
      const p = await probe(file);
      if (!(p.duration > 0)) throw new Error('The video has no duration.');
    } catch (e) {
      problem(rel, `The file cannot be read as video. It may be damaged or in an unsupported format. (${(e as Error).message.split('\n').at(-1)})`);
      continue;
    }
    found.push({ ...parsed.value, file, rel, sha: await hashFile(file) });
  }

  const blocked = new Set<Candidate>();
  const group = <K,>(key: (c: Candidate) => K) => { const m = new Map<K, Candidate[]>(); found.forEach(c => m.set(key(c), [...(m.get(key(c)) ?? []), c])); return m; };

  for (const [key, list] of group(c => c.clipKey)) if (list.length > 1) {
    list.forEach(c => blocked.add(c));
    problem(key, `${list.length} files share this study, view and clip number: ${list.map(c => c.rel).join(', ')}. Give each clip its own number.`);
  }
  for (const list of group(c => c.sha).values()) {
    const keys = new Set(list.map(c => c.clipKey));
    if (keys.size > 1) { list.forEach(c => blocked.add(c)); problem([...keys].join(', '), 'These labels point to identical video files. Keep one, or replace the wrong file.'); }
  }
  // Also catch a copy of a clip that was imported earlier under another label.
  for (const c of found) {
    const other = Object.entries(ledger.clips).find(([k, r]) => k !== c.clipKey && r.sha256 === c.sha && !presentKeys.has(k));
    if (other) { blocked.add(c); problem(c.rel, `This video was already imported as ${other[0]}.`); }
  }

  const studyRow = new Map(studies.rows.map(r => [r.study_id!.toUpperCase(), r]));
  const clipRow = new Map(clips.rows.map(r => [r.clip_id!.toUpperCase(), r]));
  for (const [name, rows, col] of [['studies.csv', studies.rows, 'study_id'], ['clips.csv', clips.rows, 'clip_id']] as const) {
    const seen = new Set<string>();
    for (const r of rows) { const id = r[col]!.toUpperCase(); if (seen.has(id)) problem(name, `${id} appears on more than one row. Keep one.`); seen.add(id); }
  }

  for (const [id, list] of group(c => c.studyId)) {
    const row = studyRow.get(id);
    const distinct = list.filter((c, i) => list.findIndex(o => sameEF(o.ef, c.ef)) === i);
    const names = distinct.map(c => `${formatEF(c.ef)} in ${c.rel}`).join('; ');
    const resolved = row?.ef_conflict_resolution === 'use_spreadsheet';
    if (distinct.length > 1) {
      if (resolved) note(id, `Filenames disagree on EF (${names}). The spreadsheet value is used, as you confirmed.`);
      else { list.forEach(c => blocked.add(c)); problem(id, `Filenames disagree on EF: ${names}. Check the source report and correct the filenames.${row ? ' If studies.csv is right, set ef_conflict_resolution to use_spreadsheet.' : ''}`); }
    } else if (row) {
      const ef = efFromRow(row);
      if (typeof ef === 'string') problem(id, `studies.csv: ${ef}`);
      else if (!sameEF(ef, list[0]!.ef)) {
        if (resolved) note(id, `The filename says ${formatEF(list[0]!.ef)} and studies.csv says ${formatEF(ef)}. The spreadsheet value is used, as you confirmed.`);
        else { list.forEach(c => blocked.add(c)); problem(id, `The filename says ${formatEF(list[0]!.ef)} and studies.csv says ${formatEF(ef)}. Check the source report. If studies.csv is right, set ef_conflict_resolution to use_spreadsheet.`); }
      }
    }
    const fresh = list.filter(c => !clipRow.has(c.clipKey) && !blocked.has(c));
    if (row && fresh.length && !sameExam.has(id)) {
      fresh.forEach(c => blocked.add(c));
      problem(id, `This study ID is already in the library and ${fresh.length} new clip${fresh.length > 1 ? 's use' : ' uses'} it: ${fresh.map(c => c.rel).join(', ')}. If they come from the same examination, run scan again with --same-exam ${id}. If not, give the new examination a different ID.`);
    }
  }

  for (const c of found) {
    const rec = ledger.clips[c.clipKey];
    if (blocked.has(c)) continue;
    if (clipRow.has(c.clipKey)) {
      if (rec && rec.sha256 !== c.sha) {
        if (!accept.has(c.clipKey)) { problem(c.clipKey, `The video file changed since it was imported. If this is intended, run scan again with --accept-changed ${c.clipKey}. It then needs a new teaching copy and a new review.`); continue; }
        ledger.clips[c.clipKey] = { ...rec, sha256: c.sha, sourceFile: c.rel, filenameEF: c.ef };
        note(c.clipKey, 'The replacement video was accepted. Run prepare, then review the clip again.');
      } else ledger.clips[c.clipKey] = { ...rec, sha256: c.sha, sourceFile: c.rel, filenameEF: c.ef };
      res.unchanged++;
      continue;
    }
    if (!studyRow.has(c.studyId)) {
      const row = { ...blankRow(STUDY_COLUMNS), study_id: c.studyId, ...efColumns(c.ef) };
      studies.rows.push(row); studyRow.set(c.studyId, row); res.newStudies.push(c.studyId);
    }
    clips.rows.push({ ...blankRow(CLIP_COLUMNS), study_id: c.studyId, clip_id: c.clipKey, view: c.view });
    ledger.clips[c.clipKey] = { sha256: c.sha, sourceFile: c.rel, filenameEF: c.ef };
    res.newClips.push(c.clipKey);
  }
  for (const [key, r] of clipRow) if (!presentKeys.has(key) && r.clip_review !== 'rejected') {
    note(key, 'The original file is no longer in the incoming folder. The spreadsheet row was kept. To remove this clip from the app, set clip_review to rejected.');
  }

  if (!opts.dryRun) {
    lib.saveTable('studies.csv', studies);
    lib.saveTable('clips.csv', clips);
    lib.saveLedger(ledger);
  }
  return res;
}

export function scanReport(r: ScanResult, dryRun: boolean): string {
  const list = (level: Finding['level']) => r.findings.filter(f => f.level === level).map(f => `  - ${f.where}\n      ${f.text}`).join('\n');
  const problems = r.findings.filter(f => f.level === 'problem').length;
  const verb = dryRun ? 'would be added' : 'added';
  return [
    dryRun ? 'DRY RUN. Nothing was changed.' : 'SCAN COMPLETE',
    '',
    `New studies ${verb}: ${r.newStudies.length}${r.newStudies.length ? ` (${r.newStudies.join(', ')})` : ''}`,
    `New clips ${verb}: ${r.newClips.length}${r.newClips.length ? ` (${r.newClips.join(', ')})` : ''}`,
    `Clips already in the library: ${r.unchanged}`,
    '',
    problems ? `Problems to fix (${problems}). These files were left out:\n${list('problem')}` : 'No problems found.',
    ...(r.findings.some(f => f.level === 'note') ? ['', `Notes:\n${list('note')}`] : []),
    '',
  ].join('\n');
}

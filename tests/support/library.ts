/**
 * Runs the real import pipeline on generated geometric patterns in a temporary folder.
 * The numbers are software test values. No patient or study is represented, and nothing here ships.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Row } from '../../tools/csv.ts';
import { Library } from '../../tools/library.ts';
import { drawPattern, type PatternOptions } from '../../tools/pattern.ts';

let seed = 0;
const made: string[] = [];
process.on('exit', () => made.forEach(d => rmSync(d, { recursive: true, force: true })));
export function tempLibrary(): Library { const l = new Library(mkdtempSync(path.join(tmpdir(), 'ef-lib-'))); made.push(l.root); l.init(); return l; }
export const addClip = (lib: Library, name: string, o: PatternOptions = {}) => drawPattern(lib.at('incoming', name), { width: 160, height: 120, frames: 20, seed: ++seed, label: 'TEST', ...o });

export function editStudies(lib: Library, f: (r: Row) => object | void) { const t = lib.studies(); t.rows.forEach(r => Object.assign(r, f(r) ?? {})); lib.saveTable('studies.csv', t); }
export function editClips(lib: Library, f: (r: Row) => object | void) { const t = lib.clips(); t.rows.forEach(r => Object.assign(r, f(r) ?? {})); lib.saveTable('clips.csv', t); }
/** Marks everything as reviewed, the way a person would after opening the review page. */
export function approveAll(lib: Library) {
  const ledger = lib.ledger();
  editStudies(lib, () => ({ clinician_review: 'approved', distribution_clearance: 'web+android' }));
  editClips(lib, r => ({ clip_review: 'approved', deid_frames: 'pass', deid_overlays: 'pass', deid_audio: 'pass', deid_metadata: 'pass', deid_thumbnail: 'pass', review_code: ledger.clips[r.clip_id!]?.prepared?.reviewCode ?? '' }));
}
/** Skips the visual comparison, which has its own test. */
export function approveSetting(lib: Library, crf = 19) { const l = lib.ledger(); l.quality = { candidates: [crf], comparedAt: 'test', approvedCrf: crf }; lib.saveLedger(l); }

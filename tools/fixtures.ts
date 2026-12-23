/** Builds the clearly labeled nonclinical pack that lets the app run before any real clips are supplied. */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from './compile.ts';
import { Library, REPO, sha256 } from './library.ts';
import { drawPattern } from './pattern.ts';
import { prepare } from './prepare.ts';
import { approveQuality, compareQuality } from './quality.ts';
import { scan, scanReport } from './scan.ts';

const root = path.join(REPO, 'build', 'fixtures');

const stampFile = path.join(root, 'stamp');
const inputs = sha256(['fixtures', 'pattern', 'compile', 'prepare', 'quality', 'media', 'schema'].map(f => readFileSync(path.join(REPO, 'tools', `${f}.ts`), 'utf8')).join() + readFileSync(path.join(REPO, 'src/shared/model.ts'), 'utf8'));

/** EF values here are placeholders for testing the software. They describe no person. */
const CLIPS: [string, number][] = [
  ['T3S4_A4C_EF50_01', 1], ['T3S4_PLAX_EF50_01', 2], ['T3S4_PSAX-MID_EF50_01', 3], ['T3S4_A4C_EF50_02', 4],
  ['T5S6_A2C_EF30-35_01', 5], ['T5S6_A3C_EF30-35_01', 6], ['T7S8_PSAX_EFUNK_01', 7], ['T9S2_A4C_EF33_01', 8], ['T9S2_PLAX_EF33_01', 9],
];

async function main() {
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === inputs) { console.log('Test fixtures are up to date.'); return; }
  rmSync(root, { recursive: true, force: true });
  const lib = new Library(root, { fixture: true });
  lib.init();
  for (const [name, seed] of CLIPS) await drawPattern(lib.at('incoming', `${name}.mp4`), { seed });
  const r = await scan(lib);
  if (r.findings.length) throw new Error(scanReport(r, false));
  await compareQuality(lib, { sample: 1 });
  approveQuality(lib, 19);
  const made = await prepare(lib);
  if (made.problems.length) throw new Error(made.report);

  const s = lib.studies(), c = lib.clips(), ledger = lib.ledger();
  for (const row of s.rows) Object.assign(row, { source_type: 'test_fixture', clinician_review: 'approved', distribution_clearance: 'web+android', teaching_pearl: 'Placeholder text. This is a test pattern, not a patient study.' });
  for (const row of c.rows) {
    Object.assign(row, { clip_review: 'approved', deid_frames: 'pass', deid_overlays: 'pass', deid_audio: 'pass', deid_metadata: 'pass', deid_thumbnail: 'pass', review_code: ledger.clips[row.clip_id!]!.prepared!.reviewCode });
    if (row.clip_id === 'T3S4_A4C_01') Object.assign(row, { ed_frame: '1', es_frame: '23', phase_review: 'approved', regional_visibility: 'visible', segments: 'mid_inferoseptal:hypokinesis; apical_septal:akinesis; basal_inferoseptal:normal', regional_review: 'approved', regional_explanation: 'Placeholder labels for testing the software.' });
    if (row.clip_id === 'T9S2_A4C_01') Object.assign(row, { regional_visibility: 'reviewed_normal', segments: 'ALL:normal', regional_review: 'approved', regional_explanation: 'Placeholder labels for testing the software.' });
  }
  lib.saveTable('studies.csv', s); lib.saveTable('clips.csv', c);
  console.log(compile(lib).report);
  writeFileSync(stampFile, inputs);
}
await main();

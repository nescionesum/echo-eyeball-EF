/** Builds two versions of the app from the real import pipeline, plus the fixture build. Test patterns only. */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { compile } from '../../tools/compile.ts';
import { REPO } from '../../tools/library.ts';
import { prepare } from '../../tools/prepare.ts';
import { scan } from '../../tools/scan.ts';
import { verifyDist } from '../../tools/verify-dist.ts';
import { drawPattern } from '../../tools/pattern.ts';
import { addClip, approveAll, approveSetting, editClips, editStudies, tempLibrary } from '../support/library.ts';

const vite = (out: string, dir?: string) => execFileSync(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--logLevel', 'warn'], { cwd: REPO, stdio: 'inherit', env: { ...process.env, ...(dir ? { EF_CONTENT_DIR: dir } : {}) } });

export default async function setup() {
  const out = path.join(REPO, 'build/e2e');
  rmSync(out, { recursive: true, force: true });
  const lib = tempLibrary();
  const size = { width: 320, height: 240, frames: 30 };
  for (const n of ['K7Q9_A4C_EF52_01', 'K7Q9_A4C_EF52_02', 'K7Q9_PLAX_EF52_01', 'K7Q9_PSAX-MID_EF52_01', 'B2C3_A4C_EF25_01', 'B2C3_PLAX_EF25_01', 'M8W3_A2C_EF50-55_01', 'M8W3_A3C_EF50-55_01', 'R4N7_A4C_EFUNK_01', 'D4F5_A4C_EF61_01']) await addClip(lib, `${n}.mp4`, size);
  await scan(lib); approveSetting(lib); await prepare(lib); approveAll(lib);
  editStudies(lib, r => ({ teaching_pearl: `Secret note ${r.study_id}`, ef_method: 'biplane_simpson' }));
  editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { ed_frame: '1', es_frame: '15', phase_review: 'approved', regional_visibility: 'visible', segments: 'mid_inferoseptal:hypokinesis; apical_septal:akinesis; basal_inferoseptal:normal', regional_review: 'approved', regional_explanation: 'Secret explanation' } : undefined);
  const a = compile(lib);
  vite(path.join(out, 'a'), a.dir);
  editStudies(lib, r => r.study_id === 'K7Q9' ? { ef_value: '48', ef_conflict_resolution: 'use_spreadsheet' } : undefined);
  const b = compile(lib);
  vite(path.join(out, 'b'), b.dir);
  for (const d of ['a', 'b']) { const { errors } = await verifyDist(path.join(out, d), true); if (errors.length) throw new Error(errors.join('\n')); }
  execFileSync(process.execPath, [path.join(REPO, 'node_modules/tsx/dist/cli.mjs'), 'tools/fixtures.ts'], { cwd: REPO, stdio: 'ignore' });
  vite(path.join(out, 'fixture'));
  const tool = (...a: string[]) => execFileSync(process.execPath, [path.join(REPO, 'node_modules/tsx/dist/cli.mjs'), ...a], { cwd: REPO, stdio: 'ignore' });
  tool('tools/build-app.ts', '--outDir', path.join(out, 'app')); tool('tools/example-pack.ts');
  for (const [i, f] of ['one', 'two', 'three'].entries()) await drawPattern(path.join(out, `${f}.mp4`), { ...size, seed: 40 + i });
}

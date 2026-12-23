/** Makes an example case pack from test patterns, to show the folder layout and to test importing. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CASE_TEMPLATE, PACK_TEMPLATE } from '../src/shared/casefile.ts';
import { REPO } from './library.ts';
import { drawPattern } from './pattern.ts';
import { writeZip } from './zip-write.ts';

const tmp = mkdtempSync(path.join(tmpdir(), 'ef-example-')), files: Record<string, string | Uint8Array> = {};
const clip = async (to: string, seed: number) => { const f = path.join(tmp, `${seed}.mp4`); await drawPattern(f, { seed }); files[to] = readFileSync(f); };
const why = 'Teaching: Placeholder text. This is a test pattern, not a patient study.\n';
files['README.txt'] = 'Example case packs for Eyeball EF Lab. The videos are test patterns, not echocardiograms, and are never scored.\nEach top folder is one pack. Each folder inside it is one case.\n';
files['EF practice/pack.txt'] = 'Pack: Example, EF practice\nPack ID: example-ef\nAbout: Test patterns that show the folder layout\nTest pack: yes\n';
files['EF practice/Case 1/case.txt'] = `Title: Example with a wall motion finding\nEF: 35\nEF method: biplane Simpson\nFunction: both\nQuality: good\nRWMA: mid inferoseptal = hypokinesis\nRWMA: apical = akinesis\nOther segments: normal\n${why}`;
await clip('EF practice/Case 1/a4c.mp4', 21); await clip('EF practice/Case 1/plax.mp4', 22);
files['EF practice/Case 2/case.txt'] = `Title: Example with a range\nEF: 55-60\nEF method: visual\nFunction: normal\nRWMA: none\n${why}`;
await clip('EF practice/Case 2/psax-mid.mp4', 23); await clip('EF practice/Case 2/a2c.mp4', 24);
files['Valve practice/pack.txt'] = 'Pack: Example, valve practice\nPack ID: example-valves\nAbout: Test patterns that show valve findings\nTest pack: yes\n';
files['Valve practice/Case 1/case.txt'] = `Title: Example with valve findings\nEF: unknown\nValve: aortic stenosis = severe\nValve: mitral regurgitation = mild\nFindings: Placeholder findings.\n${why}`;
await clip('Valve practice/Case 1/plax.mp4', 25);
files['Templates/README.txt'] = 'Copy these files into your own folders and rename them case.txt and pack.txt.\n';
files['Templates/case-template.txt.example'] = CASE_TEMPLATE; files['Templates/pack-template.txt.example'] = PACK_TEMPLATE;
rmSync(tmp, { recursive: true, force: true });
const out = path.join(REPO, 'build/example-case-packs.zip');
mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, writeZip(files));
console.log(`Wrote ${out}`);

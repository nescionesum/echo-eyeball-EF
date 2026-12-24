/** Builds the app without bundled cases: simulated loops, plus case packs that learners add themselves. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION, type CaseIndex, type PackManifest } from '../src/shared/model.ts';
import { REPO, sha256 } from './library.ts';
import { verifyDist } from './verify-dist.ts';

const dir = path.join(REPO, 'build', 'empty-pack');
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const index: CaseIndex = { schemaVersion: SCHEMA_VERSION, contentVersion: 'none', kind: 'release', channel: 'web+android', createdAt: new Date().toISOString().slice(0, 10), studies: [] };
const text = JSON.stringify(index);
const manifest: PackManifest = { schemaVersion: SCHEMA_VERSION, contentVersion: 'none', kind: 'release', totalBytes: text.length, assets: [{ path: 'index.json', bytes: text.length, sha256: sha256(text) }] };
writeFileSync(path.join(dir, 'index.json'), text);
writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
execFileSync(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), 'build', ...process.argv.slice(2)], { cwd: REPO, stdio: 'inherit', env: { ...process.env, EF_CONTENT_DIR: dir } });
const out = process.argv.indexOf('--outDir');
const { errors, report } = await verifyDist(path.resolve(REPO, out > 0 ? process.argv[out + 1]! : 'dist'), true);
console.log(report);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; } else console.log('The app without built-in cases is ready.');

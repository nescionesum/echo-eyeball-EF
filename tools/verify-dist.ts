/** Last gate before anything ships. Checks the built files themselves, not the inputs. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { formatEF, OPAQUE_PATH, validateIndex, type CaseIndex, type PackManifest } from '../src/shared/model.ts';
import { mb, REPO, sha256, walk } from './library.ts';
import { checkClean } from './media.ts';

export async function verifyDist(dist: string, release: boolean): Promise<{ errors: string[]; report: string }> {
  const errors: string[] = [];
  const read = (p: string) => readFileSync(path.join(dist, p));
  if (!existsSync(path.join(dist, 'content/index.json'))) return { errors: ['There is no build to check. Build the app first.'], report: '' };
  const index = JSON.parse(read('content/index.json').toString()) as CaseIndex;
  const manifest = JSON.parse(read('content/manifest.json').toString()) as PackManifest;
  errors.push(...validateIndex(index));
  if (release && index.kind !== 'release') errors.push('This build contains test fixtures. It cannot be released.');
  if (manifest.contentVersion !== index.contentVersion || manifest.kind !== index.kind) errors.push('The manifest and the case index do not match.');

  const listed = new Set(manifest.assets.map(a => a.path));
  for (const a of manifest.assets) {
    if (!existsSync(path.join(dist, 'content', a.path))) { errors.push(`${a.path} is missing.`); continue; }
    const data = read(`content/${a.path}`);
    if (data.length !== a.bytes || sha256(data) !== a.sha256) errors.push(`${a.path} does not match its checksum.`);
    if (a.path !== 'index.json' && !OPAQUE_PATH.test(a.path)) errors.push(`${a.path} is not an opaque name.`);
    if (a.path.endsWith('.mp4')) errors.push(...(await checkClean(path.join(dist, 'content', a.path))).map(e => `${a.path}: ${e}`));
  }
  for (const s of index.studies) for (const c of s.clips) for (const p of [c.src, c.poster, ...(c.regional?.frames.map(f => f.src) ?? [])]) if (!listed.has(p)) errors.push(`${c.id} refers to ${p}, which is not in the manifest.`);

  let app = 0;
  const allowed = /\.(html|js|css|webmanifest|png|svg|json|mp4|jpg)$/;
  for (const f of walk(dist)) {
    const rel = path.relative(dist, f).split(path.sep).join('/');
    if (!allowed.test(rel)) errors.push(`${rel} is not a file type that belongs in the app.`);
    if (rel.startsWith('content/')) { if (rel !== 'content/manifest.json' && !listed.has(rel.slice(8))) errors.push(`${rel} is not part of the case pack.`); }
    else {
      app += read(rel).length;
      if (/\.(mp4|jpg)$/.test(rel)) errors.push(`${rel}: media is only allowed inside the case pack.`);
    }
  }
  const media = manifest.assets.filter(a => a.path.endsWith('.mp4')).reduce((n, a) => n + a.bytes, 0);
  const report = [
    `Pack ${index.contentVersion} (${index.kind}, ${index.channel}): ${index.studies.length} studies, EFs ${index.studies.map(s => formatEF(s.ef)).join(', ')}`,
    `App files: ${mb(app)}. Clips: ${mb(media)}. Whole case pack: ${mb(manifest.totalBytes)}. Total web build: ${mb(app + manifest.totalBytes)}`,
  ].join('\n');
  return { errors, report };
}

if (process.argv[1]?.endsWith('verify-dist.ts')) {
  const { errors, report } = await verifyDist(path.join(REPO, 'dist'), process.argv.includes('--release'));
  if (report) console.log(report);
  if (errors.length) { console.error(`\nThe build failed its checks:\n${errors.map(e => '  - ' + e).join('\n')}`); process.exitCode = 1; }
  else console.log('Build checks passed.');
}

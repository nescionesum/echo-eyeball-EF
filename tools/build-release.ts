/** Builds the web app with the newest release pack from the case library. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openLibrary, PlainError, REPO } from './library.ts';
import { verifyDist } from './verify-dist.ts';

try {
  const lib = openLibrary(process.argv[2]);
  const latest = lib.at('releases', 'latest.json');
  if (!existsSync(latest)) throw new PlainError(`No release pack in ${lib.root}. Run "npm run cases -- compile" first.`);
  const { contentVersion } = JSON.parse(readFileSync(latest, 'utf8')) as { contentVersion: string };
  execFileSync(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: REPO, stdio: 'inherit', env: { ...process.env, EF_CONTENT_DIR: lib.at('releases', contentVersion) } });
  const { errors, report } = await verifyDist(path.join(REPO, 'dist'), true);
  console.log(report);
  if (errors.length) throw new PlainError(`The build failed its checks:\n${errors.map(e => '  - ' + e).join('\n')}`);
  console.log('Release checks passed. The web build is in dist.');
} catch (e) {
  console.error(e instanceof PlainError ? `\n${e.message}\n` : e);
  process.exitCode = 1;
}

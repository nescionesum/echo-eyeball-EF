import { parseArgs } from 'node:util';
import { studyIdProblems } from '../src/shared/filename.ts';
import type { Channel } from '../src/shared/model.ts';
import { compile } from './compile.ts';
import { newId } from './id.ts';
import { openLibrary, PlainError, rememberLibrary, type Library } from './library.ts';
import { prepare } from './prepare.ts';
import { approveQuality, compareQuality } from './quality.ts';
import { scan, scanReport } from './scan.ts';

const HELP = `Case import tool. All work happens on this computer.

  npm run cases -- init [folder]            Create a case library outside this project
  npm run cases -- new-id [count]           Suggest unused random study IDs
  npm run cases -- scan --dry-run           Check the incoming folder without changing anything
  npm run cases -- scan                     Add new clips to the spreadsheets
        --same-exam K7Q9                    Confirm that new clips belong to an existing study
        --accept-changed K7Q9_A4C_01        Accept a replaced video file
  npm run cases -- quality                  Compare encode settings on a sample
  npm run cases -- approve-quality 19       Approve one setting for batch conversion
  npm run cases -- prepare                  Make teaching copies and the review page
  npm run cases -- compile                  Build a release pack from approved rows
        --channel web+android|web|android

  Use --library <folder> to work with a different library.
`;

const list = (v?: string[]) => (v ?? []).flatMap(s => s.split(',')).map(s => s.trim()).filter(Boolean);

async function main() {
  const { values: v, positionals: [cmd, arg] } = parseArgs({
    allowPositionals: true,
    options: {
      library: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'same-exam': { type: 'string', multiple: true },
      'accept-changed': { type: 'string', multiple: true }, channel: { type: 'string' },
    },
  });
  const save = (lib: Library, kind: string, text: string) => { console.log(text); console.log(`Report saved to ${lib.report(kind, text)}`); };
  if (cmd === 'init') {
    const lib = openLibrary(arg ?? v.library); lib.init(); rememberLibrary(lib);
    console.log(`Case library ready at ${lib.root}\nPut labeled clips in ${lib.incoming}`);
    return;
  }
  const lib = openLibrary(v.library);
  switch (cmd) {
    case 'new-id': {
      const used = new Set(lib.studies().rows.map(r => r.study_id));
      for (let n = Math.min(200, Number(arg ?? 5)); n > 0;) { const id = newId(); if (!used.has(id) && !studyIdProblems(id).length) { used.add(id); console.log(id); n--; } }
      return;
    }
    case 'scan': {
      const r = await scan(lib, { dryRun: v['dry-run'], sameExam: list(v['same-exam']), acceptChanged: list(v['accept-changed']) });
      const text = scanReport(r, !!v['dry-run']);
      if (v['dry-run']) console.log(text); else save(lib, 'scan', text);
      if (r.findings.some(f => f.level === 'problem')) process.exitCode = 2;
      return;
    }
    case 'quality': save(lib, 'quality', await compareQuality(lib)); return;
    case 'approve-quality': approveQuality(lib, Number(arg)); console.log(`Setting ${arg} approved for batch conversion.`); return;
    case 'prepare': { const r = await prepare(lib); save(lib, 'prepare', r.report); if (r.problems.length) process.exitCode = 2; return; }
    case 'compile': {
      if (v.channel && !['web+android', 'web', 'android'].includes(v.channel)) throw new PlainError('Channel must be web+android, web or android.');
      const r = compile(lib, { channel: v.channel as Channel | undefined });
      save(lib, 'compile', r.report); return;
    }
    default: console.log(HELP); if (cmd) process.exitCode = 1;
  }
}
main().catch(e => {
  console.error(e instanceof PlainError ? `\n${e.message}\n` : e);
  process.exitCode = 1;
});

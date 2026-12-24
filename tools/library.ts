import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReferenceEF } from '../src/shared/model.ts';
import { formatTable, readTable, type Table } from './csv.ts';
import { CLIP_COLUMNS, helpText, names, STUDY_COLUMNS } from './schema.ts';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POINTER = path.join(REPO, '.ef-library');

/** A message meant for the person running the tool. Printed without a stack trace. */
export class PlainError extends Error {}

export interface Prepared {
  recipe: string;
  reviewCode: string;
  media: string; poster: string;
  mediaSha: string; posterSha: string;
  bytes: number; width: number; height: number; duration: number;
  /** Start time of every frame in the exported file. */
  times: number[];
  method: 'copied' | 'encoded';
  teachingFrames: { file: string; out: string; sha: string }[];
}
export interface ClipRecord { sourceFile: string; sha256: string; filenameEF: ReferenceEF; prepared?: Prepared }
export interface Ledger {
  version: 1;
  clips: Record<string, ClipRecord>;
  quality?: { candidates: number[]; comparedAt: string; approvedCrf?: number; approvedAt?: string };
}

export class Library {
  readonly root: string;
  readonly fixture: boolean;
  constructor(root: string, opts: { fixture?: boolean } = {}) {
    this.root = path.resolve(root);
    this.fixture = opts.fixture ?? false;
    const rel = path.relative(REPO, this.root);
    const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    if (inside && !this.fixture) throw new PlainError('The case library must be outside the project folder, so that patient-derived media cannot be committed or packaged by accident.');
  }
  at = (...p: string[]) => path.join(this.root, ...p);
  get incoming() { return this.at('incoming'); }
  get teaching() { return this.at('teaching'); }

  init() {
    for (const d of ['incoming', 'annotations', 'teaching/media', 'teaching/poster', 'teaching/frame', 'review', 'quality', 'reports', 'backups', 'releases']) mkdirSync(this.at(d), { recursive: true });
    writeFileSync(this.at('SPREADSHEET-HELP.txt'), helpText());
    const s = this.at('studies.csv'), c = this.at('clips.csv');
    if (!existsSync(s)) writeFileSync(s, formatTable({ columns: names(STUDY_COLUMNS), rows: [] }));
    if (!existsSync(c)) writeFileSync(c, formatTable({ columns: names(CLIP_COLUMNS), rows: [] }));
  }
  requireExists() {
    if (!existsSync(this.incoming)) throw new PlainError(`No case library at ${this.root}. Create one with: npm run cases -- init "${this.root}"`);
  }

  studies = () => readTable(this.at('studies.csv'), names(STUDY_COLUMNS));
  clips = () => readTable(this.at('clips.csv'), names(CLIP_COLUMNS));

  ledger(): Ledger {
    const f = this.at('library-state.json');
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as Ledger : { version: 1, clips: {} };
  }
  saveLedger(l: Ledger) { atomicWrite(this.at('library-state.json'), JSON.stringify(l, null, 1)); }

  /** Backs up the current spreadsheet, then replaces it. */
  saveTable(name: 'studies.csv' | 'clips.csv', t: Table) {
    const file = this.at(name);
    const text = formatTable(t);
    if (existsSync(file)) {
      if (readFileSync(file, 'utf8') === text) return;
      copyFileSync(file, this.at('backups', `${stamp()}-${name}`));
    }
    try { atomicWrite(file, text); }
    catch (e) {
      if (['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw new PlainError(`${name} is open in another program. Close it and run the command again.`);
      throw e;
    }
  }
  report(kind: string, text: string) {
    const f = this.at('reports', `${stamp()}-${kind}.txt`);
    writeFileSync(f, text);
    return f;
  }
}

export function openLibrary(arg?: string): Library {
  const root = arg ?? process.env.EF_LIBRARY ?? (existsSync(POINTER) ? readFileSync(POINTER, 'utf8').trim() : path.join(homedir(), 'EyeballEF-Library'));
  return new Library(root);
}
export const rememberLibrary = (lib: Library) => writeFileSync(POINTER, lib.root + '\n');

export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
export function atomicWrite(file: string, data: string | Uint8Array) {
  const tmp = file + '.tmp';
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}
export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
export async function hashFile(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}
export function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(e => e.isFile() && !e.name.startsWith('.') && !/^(thumbs\.db|desktop\.ini)$/i.test(e.name))
    .map(e => path.join(e.parentPath, e.name)).sort();
}
export const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)} MB`;

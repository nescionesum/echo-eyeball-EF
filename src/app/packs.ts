/** Case packs added from a ZIP. Videos and labels are stored in this browser or app only. */
import { regionalFor, parseCase, parsePack, slug, viewFrom, type CaseFile, type PackFile } from '../shared/casefile.ts';
import type { Clip, Study } from '../shared/model.ts';
import { crc32, openZip, ZipError, type ZipEntry } from './zip.ts';
import { mp4Info } from './mp4.ts';

export interface PackRecord { id: string; name: string; about?: string; version: string; gen: string; addedAt: string; bytes: number; studies: Study[] }
export interface Report { packs: PackRecord[]; problems: string[]; notes: string[]; audio: number; labels: number; replaces: string[] }
export interface PackProgress { done: number; total: number }

const VIDEO = /\.(mp4|m4v|mov|webm)$/i, OTHER_VIDEO = /\.(avi|mkv|wmv|mpe?g|dcm|dicom|gif)$/i;
export const isPackClip = (src: string) => src.startsWith('pack:');

/* ---------- Storage ---------- */

let opened: Promise<IDBDatabase> | null = null;
const db = () => opened ??= new Promise((ok, fail) => {
  const r = indexedDB.open('ef-packs', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('packs', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null; }; ok(r.result); };
  r.onerror = () => { opened = null; fail(r.error); };
});
async function tx<T>(stores: string[], mode: IDBTransactionMode, work: (s: (name: string) => IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((ok, fail) => {
    const t = d.transaction(stores, mode), r = work(n => t.objectStore(n));
    t.oncomplete = () => ok(r ? r.result : undefined);
    t.onerror = t.onabort = () => fail(t.error ?? new Error('storage'));
  });
}
const under = (gen: string) => IDBKeyRange.bound(`${gen}/`, `${gen}/\uffff`);
export const listPacks = async () => ((await tx<PackRecord[]>(['packs'], 'readonly', s => s('packs').getAll())) ?? []).sort((a, b) => a.name.localeCompare(b.name));
export const readClip = (src: string) => tx<Blob | undefined>(['files'], 'readonly', s => s('files').get(src.slice(5)));
export const removePack = (p: PackRecord) => tx(['packs', 'files'], 'readwrite', s => { s('packs').delete(p.id); s('files').delete(under(p.gen)); });
const discard = (gens: string[]) => tx(['files'], 'readwrite', s => { for (const g of gens) s('files').delete(under(g)); });
export const discardReport = (r: Report) => discard(r.packs.map(p => p.gen));

/** Removes files left behind when the app was closed during an import. */
export async function tidy() {
  const keep = new Set((await listPacks()).map(p => p.gen)), keys = (await tx<IDBValidKey[]>(['files'], 'readonly', s => s('files').getAllKeys())) ?? [];
  const orphans = new Set(keys.map(k => String(k).split('/')[0]!).filter(g => !keep.has(g)));
  if (orphans.size) await discard([...orphans]);
}

/** Switches to the new packs in one step. The old version of a pack stays until this succeeds. */
export async function install(r: Report) {
  const old = new Map((await listPacks()).map(p => [p.id, p]));
  await tx(['packs', 'files'], 'readwrite', s => { for (const p of r.packs) { const o = old.get(p.id); if (o) s('files').delete(under(o.gen)); s('packs').put(p); } });
}

/* ---------- Import ---------- */

const folder = (p: string) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const inside = (dir: string, root: string) => root === '' || dir === root || dir.startsWith(`${root}/`);
const MIME: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm' };

/** Loads a clip off screen to learn its length and to prove that this device can play it. */
function probe(file: Blob, signal: AbortSignal): Promise<{ duration: number; width: number; height: number } | null> {
  return new Promise(ok => {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    const end = (r: Parameters<typeof ok>[0]) => { clearTimeout(timer); signal.removeEventListener('abort', stop); v.onloadeddata = v.onerror = v.ondurationchange = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); ok(r); };
    const stop = () => end(null), timer = setTimeout(stop, 30000);
    const done = () => { if (v.videoWidth && Number.isFinite(v.duration) && v.duration > 0) end({ duration: v.duration, width: v.videoWidth, height: v.videoHeight }); };
    signal.addEventListener('abort', stop);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.ondurationchange = () => { if (v.readyState >= 2) done(); };
    // Recorded WebM files report no length until the end is reached.
    v.onloadeddata = () => { if (v.duration === Infinity) v.currentTime = 1e7; else if (v.videoWidth) done(); else stop(); };
    v.onerror = stop; v.src = url;
  });
}

const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 12);

/** Reads and stores every usable case, but does not show them until install() is called. */
export async function readPack(file: File, onProgress: (p: PackProgress) => void, signal: AbortSignal): Promise<Report> {
  const report: Report = { packs: [], problems: [], notes: [], audio: 0, labels: 0, replaces: [] };
  const gens: string[] = [];
  try {
    const entries = (await openZip(file)).filter(e => !/(^|\/)(__MACOSX|\.[^/]*|Thumbs\.db|desktop\.ini)(\/|$)/i.test(e.path));
    const texts = entries.filter(e => /\.txt$/i.test(e.path)), isPack = (e: ZipEntry) => /^pack\.txt$/i.test(base(e.path));
    const packRoots: { root: string; info: PackFile }[] = [];
    for (const e of texts.filter(isPack)) { const p = parsePack(await (await e.read()).text()); packRoots.push({ root: folder(e.path), info: p.value }); report.notes.push(...p.notes.map(n => `${e.path}: ${n}`)); }
    const rootOf = (dir: string) => packRoots.filter(p => inside(dir, p.root)).sort((a, b) => b.root.length - a.root.length)[0];
    const dirs = [...new Set(entries.filter(e => VIDEO.test(e.path) || OTHER_VIDEO.test(e.path) || (/\.txt$/i.test(e.path) && !isPack(e) && !/^readme/i.test(base(e.path)))).map(e => folder(e.path)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const total = entries.filter(e => VIDEO.test(e.path)).reduce((n, e) => n + e.size, 0);
    let done = 0;
    const est = await navigator.storage?.estimate?.();
    if (est?.quota && est.quota - (est.usage ?? 0) < total * 1.1) throw new ZipError(`Not enough free space. This pack needs ${Math.ceil(total * 1.1 / 1e6)} MB.`);
    const existing = new Map((await listPacks()).map(p => [p.id, p]));
    onProgress({ done, total });

    for (const dir of dirs) {
      const here = entries.filter(e => folder(e.path) === dir), label = dir || 'Top folder';
      const videos = here.filter(e => VIDEO.test(e.path)), size = videos.reduce((n, e) => n + e.size, 0), skip = (m: string) => { report.problems.push(`${label}: ${m}`); };
      const finish = () => { done += size; onProgress({ done, total }); };
      const unsupported = here.filter(e => OTHER_VIDEO.test(e.path)).map(e => base(e.path));
      if (unsupported.length) skip(`${unsupported.join(', ')} cannot be used. Convert to MP4 (H.264).${unsupported.some(n => /\.(dcm|dicom)$/i.test(n)) ? ' DICOM files carry patient data. Do not share them.' : ''}`);
      const txt = here.filter(e => /\.txt$/i.test(e.path) && !isPack(e) && !/^readme/i.test(base(e.path)));
      const caseTxt = txt.find(e => /^case\.txt$/i.test(base(e.path))) ?? (txt.length === 1 ? txt[0] : undefined);
      if (!caseTxt) { skip(txt.length ? 'has several text files and none is named case.txt.' : 'has no case.txt.'); finish(); continue; }
      const text = await (await caseTxt.read()).text(), parsed = parseCase(text), c = parsed.value;
      report.notes.push(...parsed.notes.map(n => `${label}: ${n}`));
      if (parsed.errors.length) { parsed.errors.forEach(skip); finish(); continue; }
      if (!videos.length) { skip('has no video.'); finish(); continue; }

      const root = rootOf(dir), name = root?.info.name || base(root?.root ?? '') || file.name.replace(/\.zip$/i, ''), id = slug(root?.info.id || name);
      let pack = report.packs.find(p => p.id === id);
      if (!pack) {
        pack = { id, name, ...(root?.info.about && { about: root.info.about }), version: '', gen: crypto.randomUUID(), addedAt: new Date().toISOString(), bytes: 0, studies: [] };
        gens.push(pack.gen); report.packs.push(pack);
      }
      const key = `${id}/${slug(c.id || dir.slice(root?.root ? root.root.length + 1 : 0) || name)}`;
      if (pack.studies.some(s => s.id === key)) { skip('has the same ID as another case in this pack.'); finish(); continue; }
      const { clips, prints } = await readClips(videos, c, key, pack, report, label, () => { signal.throwIfAborted(); }, n => { done += n; onProgress({ done, total }); }, signal);
      if (!clips.length) { skip('has no playable video, so the case was left out.'); continue; }
      pack.studies.push(await toStudy(key, c, clips, root?.info.test ?? false, text, prints));
    }
    report.packs = report.packs.filter(p => p.studies.length);
    for (const p of report.packs) { p.version = await sha(p.studies.map(s => s.id + s.version).join()); const o = existing.get(p.id); if (o) report.replaces.push(o.name); }
    if (!dirs.length) report.problems.push('No case folders were found in this ZIP.');
    return report;
  } catch (e) {
    await discard(gens).catch(() => {});
    if (signal.aborted) throw new ZipError('The import was cancelled. Nothing was added.');
    if (e instanceof ZipError) throw e;
    if (e instanceof DOMException && e.name === 'QuotaExceededError') throw new ZipError('The device ran out of space. Nothing was added.');
    throw new ZipError('The file could not be read. If it is in cloud storage, download it to this device first.');
  }
}

async function readClips(videos: ZipEntry[], c: CaseFile, key: string, pack: PackRecord, report: Report, label: string, check: () => void, step: (n: number) => void, signal: AbortSignal) {
  const clips: Clip[] = [], prints: string[] = [];
  for (const name of [...Object.keys(c.views), ...c.notVisibleIn]) if (!videos.some(v => base(v.path).toLowerCase() === name)) report.notes.push(`${label}: case.txt names "${name}", but that video is not in the folder.`);
  for (const e of videos.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))) {
    check();
    const file = base(e.path);
    try {
      const data = await e.read(), info = await mp4Info(data), blob = new Blob([data], { type: MIME[file.split('.').pop()!.toLowerCase()]! }), shape = await probe(blob, signal);
      check();
      if (!shape) { report.problems.push(`${label}: ${file} cannot be played on this device. Convert it to MP4 (H.264).`); continue; }
      const view = c.views[file.toLowerCase()] ?? viewFrom(file) ?? 'OTHER';
      if (view === 'OTHER') report.notes.push(`${label}: no view was found in the name "${file}". It is shown as "Other view". Add a View line to case.txt.`);
      if (info?.audio) report.audio++;
      if (info?.labels) report.labels++;
      const path = `${pack.gen}/${crypto.randomUUID()}`;
      await tx(['files'], 'readwrite', s => { s('files').put(blob, path); });
      const frameStep = info?.frameStep ?? 1 / 30, regional = regionalFor(c, view, file);
      pack.bytes += blob.size; prints.push(`${file}:${view}:${crc32(new Uint8Array(await data.arrayBuffer()))}`);
      clips.push({ id: `${key}/${clips.length + 1}`, view, src: `pack:${path}`, poster: '', bytes: blob.size, ...shape, frames: info?.frames ?? Math.round(shape.duration / frameStep), frameStep, quality: c.quality, ...(regional && { regional }) });
    } catch (err) { if (!(err instanceof ZipError)) throw err; report.problems.push(`${label}: ${file} ${err.message}`); }
    finally { step(e.size); }
  }
  return { clips, prints };
}

async function toStudy(id: string, c: CaseFile, clips: Clip[], test: boolean, text: string, prints: string[]): Promise<Study> {
  return {
    id, version: await sha(text + prints.join()), ef: c.ef, method: c.method, sourceType: test ? 'test_fixture' : 'pack', globalFunction: c.globalFunction, clips,
    ...(c.title && { title: c.title }), ...(c.findings && { findings: c.findings }), ...(c.valves.length && { valves: c.valves }), ...(c.teaching && { pearl: c.teaching }), ...(c.credit && { attribution: c.credit }),
  };
}

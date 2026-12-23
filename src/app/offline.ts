/**
 * Complete, verified offline copies for the web version.
 *
 * Media files are named by content hash and shared between versions. A new version becomes active
 * only after every file has been stored and re-read correctly, so a failed update leaves the
 * previous set in use.
 */
import { SCHEMA_VERSION, validateIndex, type Asset, type CaseIndex, type PackManifest } from '../shared/model.ts';
import { MEDIA_CACHE, META_CACHE } from './cache-names.ts';

export type OfflineErrorKind = 'cancelled' | 'storage' | 'network' | 'corrupt' | 'changed';
export class OfflineError extends Error {
  readonly kind: OfflineErrorKind;
  constructor(kind: OfflineErrorKind, message: string) { super(message); this.kind = kind; }
}
export interface Progress { done: number; total: number; phase: 'downloading' | 'checking' }

export interface OfflineEnv {
  base: string;
  caches: CacheStorage;
  fetch: typeof fetch;
  estimate?: () => Promise<StorageEstimate>;
  /** Remembers that a copy once existed, so a cleared cache can be explained. */
  flag: { get(): string | null; set(v: string | null): void };
  wait?: (ms: number) => Promise<void>;
}

const TYPES: Record<string, string> = { mp4: 'video/mp4', jpg: 'image/jpeg', png: 'image/png', json: 'application/json' };
export async function digest(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const isQuota = (e: unknown) => e instanceof Error && /quota/i.test(e.name + e.message);

export class OfflineStore {
  private env: OfflineEnv;
  constructor(env: OfflineEnv) { this.env = env; }
  private url = (p: string) => new URL(`content/${p}`, this.env.base).href;
  private activeUrl = () => this.url('__active');
  /** The index changes between versions, so its key includes the version. Hashed media names never collide. */
  private key = (m: PackManifest, a: Asset) => this.url(a.path === 'index.json' ? `__index/${m.contentVersion}` : a.path);

  async active(): Promise<PackManifest | null> {
    const r = await (await this.env.caches.open(META_CACHE)).match(this.activeUrl());
    return r ? await r.json() as PackManifest : null;
  }
  async activeIndex(): Promise<CaseIndex | null> {
    const m = await this.active();
    if (!m) return null;
    const r = await (await this.env.caches.open(MEDIA_CACHE)).match(this.url(`__index/${m.contentVersion}`));
    const index = r ? await r.json() as CaseIndex : null;
    return index && !validateIndex(index).length ? index : null;
  }
  async remoteManifest(signal?: AbortSignal): Promise<PackManifest> {
    let r: Response;
    try { r = await this.env.fetch(this.url('manifest.json'), { cache: 'no-store', signal }); }
    catch (e) { throw signal?.aborted ? new OfflineError('cancelled', 'Download cancelled.') : new OfflineError('network', 'The case list could not be reached. Check your connection.'); }
    if (!r.ok) throw new OfflineError('network', `The server answered with error ${r.status}.`);
    const m = await r.json() as PackManifest;
    if (m.schemaVersion !== SCHEMA_VERSION) throw new OfflineError('changed', 'These cases need a newer version of the app. Reload the page while online.');
    return m;
  }

  /** Lists files that are missing or damaged. A quick check compares sizes. A full check compares hashes. */
  async problems(m: PackManifest, full: boolean, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<Asset[]> {
    const cache = await this.env.caches.open(MEDIA_CACHE);
    const bad: Asset[] = [];
    let done = 0;
    for (const a of m.assets) {
      if (signal?.aborted) throw new OfflineError('cancelled', 'Download cancelled.');
      if (!await this.stored(cache, m, a, full)) bad.push(a);
      onProgress?.(done += a.bytes);
    }
    return bad;
  }
  private async stored(cache: Cache, m: PackManifest, a: Asset, full: boolean): Promise<boolean> {
    try {
      const r = await cache.match(this.key(m, a));
      if (!r) return false;
      if (!full) return (await r.blob()).size === a.bytes;
      return await digest(await r.arrayBuffer()) === a.sha256;
    } catch { return false; }
  }

  async download(onProgress: (p: Progress) => void, signal: AbortSignal): Promise<PackManifest> {
    const m = await this.remoteManifest(signal);
    const previous = await this.active();
    const cache = await this.env.caches.open(MEDIA_CACHE);
    const need: Asset[] = [];
    let done = 0;
    for (const a of m.assets) if (await this.stored(cache, m, a, true)) done += a.bytes; else need.push(a);
    const report = (n: number) => onProgress({ done: n, total: m.totalBytes, phase: 'downloading' });
    report(done);

    const bytes = need.reduce((n, a) => n + a.bytes, 0);
    const est = await this.env.estimate?.().catch(() => undefined);
    if (est?.quota !== undefined && est.quota - (est.usage ?? 0) < bytes * 1.05) {
      throw new OfflineError('storage', `Not enough space. This download needs ${(bytes / 1e6).toFixed(1)} MB and the browser allows ${(Math.max(0, est.quota - (est.usage ?? 0)) / 1e6).toFixed(1)} MB more.${previous ? ' Your existing offline copy still works.' : ''}`);
    }

    const added: string[] = [];
    try {
      for (const a of need) {
        const start = done;
        const data = await this.fetchAsset(a, n => report(start + n), signal);
        const key = this.key(m, a);
        await cache.put(key, new Response(data, { headers: { 'content-type': TYPES[a.path.split('.').at(-1)!] ?? 'application/octet-stream', 'content-length': String(a.bytes) } }));
        added.push(key);
        done = start + a.bytes;
        report(done);
      }
      const bad = await this.problems(m, true, n => onProgress({ done: n, total: m.totalBytes, phase: 'checking' }), signal);
      if (bad.length) {
        for (const a of bad) await cache.delete(this.key(m, a));
        throw new OfflineError('corrupt', `${bad.length} file${bad.length > 1 ? 's' : ''} did not pass verification. Try again.`);
      }
      await (await this.env.caches.open(META_CACHE)).put(this.activeUrl(), new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }));
    } catch (e) {
      if (isQuota(e)) {
        // Give the space back. Files belonging to the working set are never in this list.
        for (const k of added) await cache.delete(k);
        throw new OfflineError('storage', `The device ran out of space during the download.${previous ? ' Your existing offline copy still works.' : ''}`);
      }
      throw e; // Verified files stay stored, so a retry continues where it stopped.
    }
    this.env.flag.set(m.contentVersion);
    const keep = new Set(m.assets.map(a => this.key(m, a)));
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
    return m;
  }

  private async fetchAsset(a: Asset, onBytes: (n: number) => void, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await this.env.fetch(this.url(a.path), { cache: 'no-store', signal });
        if (r.status === 404) throw new OfflineError('changed', 'The case set changed on the server during the download. Try again.');
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        const out = new Uint8Array(a.bytes);
        let n = 0;
        const reader = r.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (n + value.length > a.bytes) { void reader.cancel(); throw new OfflineError('corrupt', 'A file is larger than expected.'); }
          out.set(value, n); n += value.length; onBytes(n);
        }
        if (n !== a.bytes) throw new Error('The connection closed early.');
        if (await digest(out) !== a.sha256) throw new OfflineError('corrupt', 'A downloaded file did not match its checksum.');
        return out;
      } catch (e) {
        if (signal.aborted) throw new OfflineError('cancelled', 'Download cancelled. Files that finished are kept, so you can continue later.');
        if (e instanceof OfflineError && e.kind === 'changed') throw e;
        if (attempt >= 3) throw e instanceof OfflineError ? e : new OfflineError('network', 'The connection was interrupted. Files that finished are kept. Try again to continue.');
        onBytes(0);
        await (this.env.wait ?? (ms => new Promise(r => setTimeout(r, ms))))(400 * attempt);
      }
    }
  }

  async remove(): Promise<void> {
    await this.env.caches.delete(META_CACHE);
    await this.env.caches.delete(MEDIA_CACHE);
    this.env.flag.set(null);
  }
  /** True when a copy existed and the browser cleared it. */
  async wasCleared(): Promise<boolean> { return !!this.env.flag.get() && !await this.active(); }
}

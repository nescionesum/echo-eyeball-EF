import { beforeEach, describe, expect, it } from 'vitest';
import type { CaseIndex, PackManifest } from '../../src/shared/model.ts';
import { digest, OfflineStore, type OfflineEnv, type Progress } from '../../src/app/offline.ts';
import { parseRange, respondWithRange } from '../../src/app/range.ts';

/** A small in-memory Cache Storage with an optional size limit. */
class FakeCaches {
  stores = new Map<string, Map<string, { body: ArrayBuffer; headers: [string, string][] }>>();
  limit = Infinity;
  used() { let n = 0; for (const s of this.stores.values()) for (const v of s.values()) n += v.body.byteLength; return n; }
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    const m = this.stores.get(name)!;
    return {
      match: async (k: string) => { const v = m.get(k); return v && new Response(v.body.slice(0), { headers: v.headers }); },
      put: async (k: string, r: Response) => { const body = await r.arrayBuffer(); if (this.used() + body.byteLength > this.limit) throw new DOMException('x', 'QuotaExceededError'); m.set(k, { body, headers: [...r.headers] }); },
      delete: async (k: string | { url: string }) => m.delete(typeof k === 'string' ? k : k.url),
      keys: async () => [...m.keys()].map(url => ({ url })),
    };
  }
  async delete(name: string) { return this.stores.delete(name); }
}

const enc = (s: string) => new TextEncoder().encode(s);
const name = (c: string) => `media/${c.repeat(24)}.mp4`;
async function pack(version: string, media: Record<string, string>) {
  const index: CaseIndex = { schemaVersion: 1, contentVersion: version, kind: 'release', channel: 'web', createdAt: '2026-01-01', studies: [] };
  const files: Record<string, Uint8Array<ArrayBuffer>> = { 'index.json': enc(JSON.stringify(index)) };
  for (const [k, v] of Object.entries(media)) files[name(k)] = enc(v);
  const assets = await Promise.all(Object.entries(files).map(async ([path, b]) => ({ path, bytes: b.length, sha256: await digest(b) })));
  const manifest: PackManifest = { schemaVersion: 1, contentVersion: version, kind: 'release', totalBytes: assets.reduce((s, a) => s + a.bytes, 0), assets };
  return { ...files, 'manifest.json': enc(JSON.stringify(manifest)) } as Record<string, Uint8Array<ArrayBuffer>>;
}

let caches: FakeCaches, server: Record<string, Uint8Array<ArrayBuffer>>, fail: (p: string) => Response | Error | undefined, requests: string[], flag: string | null, env: OfflineEnv;
const store = () => new OfflineStore(env);
const go = (s = store(), on: (p: Progress) => void = () => {}, signal = new AbortController().signal) => s.download(on, signal);
beforeEach(async () => {
  caches = new FakeCaches(); server = await pack('v1', { a: 'clip-a', b: 'clip-b' }); fail = () => undefined; requests = []; flag = null;
  env = {
    base: 'https://x.test/app/', caches: caches as unknown as CacheStorage, wait: async () => {}, flag: { get: () => flag, set: v => { flag = v; } },
    fetch: (async (u: string, o?: RequestInit) => {
      const p = String(u).replace('https://x.test/app/content/', ''); requests.push(p);
      if (o?.signal?.aborted) throw new DOMException('x', 'AbortError');
      const f = fail(p); if (f instanceof Error) throw f; if (f) return f;
      return server[p] ? new Response(server[p]) : new Response('', { status: 404 });
    }) as typeof fetch,
  };
});

describe('offline copies', () => {
  it('becomes active only after every file is verified', async () => {
    const seen: Progress[] = [];
    await go(store(), p => seen.push(p));
    expect((await store().active())?.contentVersion).toBe('v1');
    expect(await store().problems((await store().active())!, true)).toEqual([]);
    expect(seen.at(-1)).toMatchObject({ phase: 'checking' }); expect(seen.at(-1)!.done).toBe(seen.at(-1)!.total);
  });
  it('continues after an interrupted download', async () => {
    fail = p => p === name('b') ? new TypeError('network') : undefined;
    await expect(go()).rejects.toMatchObject({ kind: 'network' });
    expect(await store().active()).toBeNull();
    fail = () => undefined; requests = []; await go();
    expect(requests).not.toContain(name('a')); expect(requests).toContain(name('b'));
  });
  it('rejects a truncated or altered file', async () => {
    fail = p => p === name('b') ? new Response('clip-') : undefined;
    await expect(go()).rejects.toMatchObject({ kind: 'network' });
    fail = p => p === name('b') ? new Response('clip-X') : undefined;
    await expect(go()).rejects.toMatchObject({ kind: 'corrupt' });
    expect(await store().active()).toBeNull();
  });
  it('keeps the previous set when an update fails, then switches completely', async () => {
    await go();
    server = await pack('v2', { b: 'clip-b', c: 'clip-c' });
    fail = p => p === name('c') ? new TypeError('network') : undefined;
    await expect(go()).rejects.toBeTruthy();
    const old = (await store().active())!;
    expect(old.contentVersion).toBe('v1'); expect(await store().problems(old, true)).toEqual([]); expect((await store().activeIndex())?.contentVersion).toBe('v1');
    fail = () => undefined; requests = []; await go();
    expect(requests).not.toContain(name('b'));
    expect((await store().activeIndex())?.contentVersion).toBe('v2');
    expect([...caches.stores.get('ef-media-v1')!.keys()].some(k => k.endsWith(name('a')))).toBe(false);
  });
  it('can be cancelled', async () => {
    const c = new AbortController();
    await expect(go(store(), () => c.abort(), c.signal)).rejects.toMatchObject({ kind: 'cancelled' });
    expect(await store().active()).toBeNull();
  });
  it('refuses to start without enough space', async () => {
    env.estimate = async () => ({ quota: 100, usage: 95 });
    await expect(go()).rejects.toMatchObject({ kind: 'storage' });
  });
  it('gives space back and keeps the old set when space runs out midway', async () => {
    await go();
    const before = caches.used();
    server = await pack('v2', { a: 'clip-a', c: 'clip-c', d: 'd'.repeat(5000) }); caches.limit = before + 400;
    await expect(go()).rejects.toMatchObject({ kind: 'storage' });
    expect(caches.used()).toBe(before);
    expect(await store().problems((await store().active())!, true)).toEqual([]);
  });
  it('notices missing files, repairs them, and explains a cleared cache', async () => {
    await go();
    const media = caches.stores.get('ef-media-v1')!; media.delete([...media.keys()].find(k => k.endsWith(name('a')))!);
    expect(await store().problems((await store().active())!, false)).toHaveLength(1);
    requests = []; await go(); expect(requests.filter(r => r.startsWith('media'))).toEqual([name('a')]);
    caches.stores.clear(); expect(await store().wasCleared()).toBe(true);
    await go(); await store().remove(); expect(await store().wasCleared()).toBe(false); expect(caches.used()).toBe(0);
  });
  it('stops when the server set changes mid-download', async () => {
    delete server[name('b')]; await expect(go()).rejects.toMatchObject({ kind: 'changed' });
  });
});

describe('byte ranges', () => {
  it('parses the forms players send', () => {
    expect(parseRange('bytes=0-', 10)).toEqual({ start: 0, end: 9 }); expect(parseRange('bytes=2-4', 10)).toEqual({ start: 2, end: 4 });
    expect(parseRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 }); expect(parseRange('bytes=5-99', 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange('bytes=10-', 10)).toBe('invalid'); expect(parseRange(null, 10)).toBeNull(); expect(parseRange('bytes=0-1,3-4', 10)).toBeNull();
  });
  it('answers with the right part', async () => {
    const file = () => new Response('0123456789', { headers: { 'content-type': 'video/mp4' } });
    const r = await respondWithRange(file(), 'bytes=2-4');
    expect([r.status, r.headers.get('content-range'), await r.text()]).toEqual([206, 'bytes 2-4/10', '234']);
    expect((await respondWithRange(file(), 'bytes=50-')).status).toBe(416); expect((await respondWithRange(file(), null)).status).toBe(200);
  });
});

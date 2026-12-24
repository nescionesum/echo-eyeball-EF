/// <reference lib="webworker" />
/** Serves the app shell and downloaded cases. Built separately so it is a single classic script. */
import { MEDIA_CACHE, SHELL_PREFIX } from './cache-names.ts';
import { respondWithRange } from './range.ts';

declare const __SHELL__: string[];
declare const __SHELL_VERSION__: string;
const sw = self as unknown as ServiceWorkerGlobalScope;
const SHELL = SHELL_PREFIX + __SHELL_VERSION__;
const url = (p: string) => new URL(p, sw.registration.scope).href;

// Installation fails if any file is missing, which leaves the previous working version in charge.
sw.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await cache.addAll(__SHELL__.map(p => new Request(url(p), { cache: 'reload' })));
})()));

sw.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(SHELL_PREFIX) && k !== SHELL) await caches.delete(k);
  await sw.clients.claim();
})()));

sw.addEventListener('message', e => {
  if (e.data === 'activate') void sw.skipWaiting();
  if (e.data === 'check-shell') e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const missing = [];
    for (const p of __SHELL__) if (!await cache.match(url(p))) missing.push(p);
    e.ports[0]?.postMessage({ ok: missing.length === 0 });
  })());
  // Restores shell files after the browser cleared part of its storage.
  if (e.data === 'repair-shell') e.waitUntil((async () => {
    try { await (await caches.open(SHELL)).addAll(__SHELL__.map(p => new Request(url(p), { cache: 'reload' }))); e.ports[0]?.postMessage({ ok: true }); }
    catch { e.ports[0]?.postMessage({ ok: false }); }
  })());
});

sw.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(sw.registration.scope)) return;
  const path = request.url.slice(sw.registration.scope.length).replace(/[?#].*$/, '');
  if (/^content\/(media|poster|frame)\//.test(path)) {
    e.respondWith((async () => {
      const hit = await (await caches.open(MEDIA_CACHE)).match(url(path));
      return hit ? respondWithRange(hit, request.headers.get('range')) : fetch(request);
    })());
    return;
  }
  if (path.startsWith('content/')) return;
  const key = request.mode === 'navigate' ? 'index.html' : path;
  if (!__SHELL__.includes(key)) return;
  e.respondWith((async () => await (await caches.open(SHELL)).match(url(key)) ?? fetch(request))());
});

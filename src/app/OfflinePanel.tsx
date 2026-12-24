import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { PackManifest } from '../shared/model.ts';
import { digest, OfflineError, OfflineStore, type Progress } from './offline.ts';
import { isNative } from './platform.ts';

const FLAG = 'ef.offline.v1';
export const offline = 'caches' in globalThis && !isNative() ? new OfflineStore({
  base: document.baseURI.replace(/[?#].*$/, ''), caches, fetch: (...a) => fetch(...a),
  estimate: navigator.storage?.estimate ? () => navigator.storage.estimate() : undefined,
  flag: { get: () => { try { return localStorage.getItem(FLAG); } catch { return null; } }, set: v => { try { if (v) localStorage.setItem(FLAG, v); else localStorage.removeItem(FLAG); } catch { /* optional */ } } },
}) : null;

export type OfflineState =
  | { s: 'checking' } | { s: 'unsupported' } | { s: 'bundled'; checked?: boolean } | { s: 'none'; cleared: boolean }
  | { s: 'ready' } | { s: 'damaged'; missing: number } | { s: 'working'; p: Progress | null };

/** Asks the service worker about the app's own files. */
async function shell(message: 'check-shell' | 'repair-shell'): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>(r => setTimeout(() => r(null), 8000))]);
  const sw = reg?.active;
  if (!sw) return false;
  return new Promise(resolve => {
    const c = new MessageChannel();
    const t = setTimeout(() => resolve(false), 30000);
    c.port1.onmessage = e => { clearTimeout(t); resolve((e.data as { ok: boolean }).ok); };
    sw.postMessage(message, [c.port2]);
  });
}

export function useOffline(onContent: () => void) {
  const [state, setState] = useState<OfflineState>({ s: 'checking' });
  const [error, setError] = useState('');
  const [set, setSet] = useState<PackManifest | null>(null);
  const [remote, setRemote] = useState<PackManifest | null>(null);
  const abort = useRef<AbortController | null>(null);

  const check = useCallback(async (full = false) => {
    if (isNative()) { setState({ s: 'bundled' }); return; }
    if (!offline || !('serviceWorker' in navigator) || !import.meta.env.PROD) { setState({ s: 'unsupported' }); return; }
    setState({ s: 'checking' });
    try {
      const m = await offline.active();
      setSet(m);
      if (!m) setState({ s: 'none', cleared: await offline.wasCleared() });
      else {
        const missing = (await offline.problems(m, full)).length + (await shell('check-shell') ? 0 : 1);
        setState(missing ? { s: 'damaged', missing } : { s: 'ready' });
      }
    } catch { setState({ s: 'unsupported' }); }
    try { setRemote(await offline.remoteManifest()); } catch { /* offline is normal here */ }
  }, []);
  useEffect(() => { void check(); }, [check]);

  const download = async () => {
    if (!offline || abort.current) return;
    abort.current = new AbortController();
    setError(''); setState({ s: 'working', p: null });
    let message = '';
    try {
      void navigator.storage?.persist?.();
      if (!await shell('check-shell') && !await shell('repair-shell')) throw new OfflineError('network', 'The app files could not be stored. Reload the page while online and try again.');
      let last = 0;
      await offline.download(p => { const now = performance.now(); if (now - last > 100 || p.done === p.total) { last = now; setState({ s: 'working', p }); } }, abort.current.signal);
      onContent();
    } catch (e) { message = e instanceof OfflineError ? e.message : 'The download failed. Try again.'; }
    abort.current = null;
    await check();
    setError(message);
  };
  const remove = async () => { await offline?.remove(); setError(''); onContent(); await check(); };
  /** Android: reads every bundled file and compares it with the manifest. */
  const verifyBundled = async () => {
    setState({ s: 'checking' }); setError('');
    try {
      const m = await (await fetch('./content/manifest.json')).json() as PackManifest;
      for (const a of m.assets) if (await digest(await (await fetch(`./content/${a.path}`)).arrayBuffer()) !== a.sha256) throw new Error();
      setSet(m); setState({ s: 'bundled', checked: true });
    } catch { setState({ s: 'bundled' }); setError('A bundled file is damaged. Reinstall the app.'); }
  };
  return { state, error, set, remote, check, download, cancel: () => abort.current?.abort(), remove, verifyBundled };
}
export type Offline = ReturnType<typeof useOffline>;

const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
export const offlineLabel = (o: Offline) => o.state.s === 'ready' || (o.state.s === 'bundled' && o.state.checked) ? 'Ready offline' : o.state.s === 'working' ? 'Downloading' : 'Offline use';

export function OfflinePanel({ o, install }: { o: Offline; install: (() => void) | null }) {
  const { state: st, set, remote } = o;
  const update = remote && set && remote.contentVersion !== set.contentVersion;
  const size = remote ? ` (${mb(remote.totalBytes)})` : '';
  return <>
    {st.s === 'checking' && <p role="status">Checking stored files.</p>}
    {st.s === 'unsupported' && <p>Offline use is not available in this browser or on this address. It needs HTTPS and a browser that supports service workers. Private browsing may block it.</p>}
    {st.s === 'bundled' && <><p role="status">{st.checked ? <><b class="good">Ready offline.</b> All {set!.assets.length} case files passed verification ({mb(set!.totalBytes)}).</> : 'The app and its built-in cases are already on this device. Case packs you add are stored here too.'}</p><button type="button" class="wide" onClick={() => void o.verifyBundled()}>Check all files</button></>}
    {st.s === 'none' && <><p>{st.cleared ? 'The browser cleared your offline copy. Download it again to use the app without a connection.' : 'Download the app and every case so that they work without a connection.'}</p>
      <button type="button" class="primary wide" onClick={() => void o.download()}>Download for offline use{size}</button>
      {o.error && <button type="button" class="wide" onClick={() => void o.remove()}>Discard partial download</button>}</>}
    {st.s === 'working' && <><p role="status">{st.p ? `${st.p.phase === 'checking' ? 'Verifying' : 'Downloading'}: ${mb(st.p.done)} of ${mb(st.p.total)}` : 'Starting.'}</p>
      <progress max={st.p?.total ?? 1} value={st.p?.done ?? 0} aria-label="Download progress" /><button type="button" class="wide" onClick={o.cancel}>Cancel</button></>}
    {st.s === 'ready' && <p role="status"><b class="good">Ready offline.</b> All {set!.assets.length} case files and the app itself are stored ({mb(set!.totalBytes)}).</p>}
    {st.s === 'damaged' && <><p role="status">Part of the offline copy is missing or damaged. Repair it while online. Only the affected files are downloaded.</p><button type="button" class="primary wide" onClick={() => void o.download()}>Repair offline copy</button></>}
    {update && st.s !== 'working' && <><p>A newer case set is available{size}. Your current set keeps working until the update is complete and verified.</p><button type="button" class="primary wide" onClick={() => void o.download()}>Update offline copy</button></>}
    {o.error && <p class="notice" role="alert">{o.error}</p>}
    {(st.s === 'ready' || st.s === 'damaged') && <div class="chips"><button type="button" onClick={() => void o.check(true)}>Verify every file</button><button type="button" onClick={() => void o.remove()}>Remove offline copy</button></div>}
    {install && <button type="button" class="wide" onClick={install}>Install app on this device</button>}
  </>;
}

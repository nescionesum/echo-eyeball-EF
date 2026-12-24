import { render } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { validateIndex, type CaseIndex } from '../shared/model.ts';
import { CasesPage } from './Cases.tsx';
import { chosen, everything, hasActual, simulatedOn } from './library.ts';
import { listPacks, tidy, type PackRecord } from './packs.ts';
import { Explore } from './Explore.tsx';
import { Guess } from './Guess.tsx';
import { Icon, type IconName } from './icons.tsx';
import { About, Guide, Help } from './Info.tsx';
import { offline, offlineLabel, OfflinePanel, useOffline } from './OfflinePanel.tsx';
import { isNative, wireBackButton } from './platform.ts';
import { ProgressPage } from './ProgressPage.tsx';
import { Regional } from './Regional.tsx';
import { reconcile, type Round } from './round.ts';
import { Store, type Settings } from './store.ts';
import { Dialog } from './ui.tsx';
import './style.css';

const PAGES = { explore: ['Explore', 'sliders'], guess: ['Guess the EF', 'target'], regional: ['Regional motion', 'wall'], progress: ['Progress', 'chart'], cases: ['Cases', 'folder'] } as const satisfies Record<string, readonly [string, IconName]>;
type Page = keyof typeof PAGES;
const pageFromHash = (): Page => { const h = location.hash.replace(/^#\/?/, ''); return Object.hasOwn(PAGES, h) ? h as Page : 'guess'; };

/** Browsers can deny storage. The app then keeps history in memory for the visit. */
function storage(): Storage | Map<string, string> {
  try { localStorage.setItem('ef.test', '1'); localStorage.removeItem('ef.test'); return localStorage; } catch { return new Map(); }
}
const raw = storage();
const store = new Store(raw instanceof Map ? { getItem: k => raw.get(k) ?? null, setItem: (k, v) => void raw.set(k, v), removeItem: k => void raw.delete(k) } : raw);

async function loadCases(): Promise<CaseIndex> {
  const saved = await offline?.activeIndex().catch(() => null);
  if (saved) return saved;
  const r = await fetch('./content/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('The case list could not be loaded.');
  const index = await r.json() as CaseIndex;
  const bad = validateIndex(index);
  if (bad.length) throw new Error(bad[0]);
  return index;
}

interface InstallEvent extends Event { prompt(): Promise<void> }

function App() {
  const [bundled, setBundled] = useState<CaseIndex | null>(null);
  const [packs, setPacks] = useState<PackRecord[] | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState<Page>(pageFromHash);
  const [dialog, setDialog] = useState<'guide' | 'help' | 'offline' | 'about' | null>(null);
  const [settings, setSettings] = useState<Settings>(() => store.settings());
  const [savedRound, setRound] = useState<Round | null>(() => store.round());
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [, refresh] = useState(0);
  const load = useCallback(() => { setError(''); loadCases().then(setBundled, e => setError(navigator.onLine === false ? 'You are offline and no offline copy is stored on this device. Connect once and choose Offline use.' : (e as Error).message)); }, []);
  const off = useOffline(load);

  useEffect(load, [load]);
  // Storage can be blocked in private browsing. The app then runs without added packs.
  const loadPacks = useCallback(() => listPacks().then(setPacks, () => setPacks([])), []);
  useEffect(() => { void loadPacks(); void tidy().catch(() => {}); }, [loadPacks]);
  useEffect(() => {
    const hash = () => setPage(pageFromHash());
    const prompt = (e: Event) => { e.preventDefault(); setInstall(e as InstallEvent); };
    addEventListener('hashchange', hash); addEventListener('beforeinstallprompt', prompt);
    void wireBackButton();
    if (import.meta.env.PROD && !isNative() && 'serviceWorker' in navigator) {
      // Reload only when a running version is replaced, not on the first visit.
      let had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
      navigator.serviceWorker.register('./sw.js').then(reg => {
        const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting); };
        offer();
        reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer));
      }).catch(() => {});
    }
    return () => { removeEventListener('hashchange', hash); removeEventListener('beforeinstallprompt', prompt); };
  }, []);

  const all = useMemo(() => bundled && packs && everything(bundled, packs), [bundled, packs]);
  const index = useMemo(() => bundled && packs && chosen(bundled, packs, settings), [bundled, packs, settings.actual, settings.simulated, settings.offPacks]);
  const round = useMemo(() => all && savedRound ? reconcile(savedRound, all) : null, [all, savedRound]);
  const saveSettings = (s: Settings) => { setSettings(s); store.saveSettings(s); refresh(n => n + 1); };
  const saveRound = (r: Round | null) => { setRound(r); store.saveRound(r); refresh(n => n + 1); };
  const go = (p: Page) => { location.hash = `/${p}`; };
  const fixture = bundled?.kind === 'fixture';
  const actual = !!bundled && !!packs && hasActual(bundled, packs);
  const types = { settings, simulated: simulatedOn(settings, actual), hasActual: actual, onSettings: saveSettings };

  return <>
    <header><div class="wrap bar">
      <div class="brand"><svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16C2 6 13 2 20 10C31-2 43 12 33 23L20 35 9 25M2 20H12L16 13 21 26 25 17 28 20H37" /></svg><h1>Eyeball EF Lab</h1></div>
      <div class="row tools">
        <button type="button" class="ghost" aria-label={offlineLabel(off)} onClick={() => setDialog('offline')}><Icon name="offline" /><span>{offlineLabel(off)}</span></button>
        <button type="button" class="ghost" aria-label="EF guide" onClick={() => setDialog('guide')}><Icon name="book" /><span>EF guide</span></button>
        <button type="button" class="ghost" aria-label="How to use" onClick={() => setDialog('help')}><Icon name="help" /><span>How to use</span></button>
      </div></div></header>
    <div class="wrap content">
      {fixture && <p class="banner" role="note"><b>Test build.</b> The built-in cases are nonclinical test patterns with placeholder values. They are not scored.</p>}
      {waiting && <p class="banner">A new version of the app is ready. <button type="button" onClick={() => waiting.postMessage('activate')}>Reload now</button></p>}
      {store.error && <p class="banner" role="alert">{store.error}</p>}
      <nav class="mode" aria-label="Sections">{(Object.keys(PAGES) as Page[]).map(p => <a key={p} href={`#/${p}`} aria-current={p === page ? 'page' : undefined}><Icon name={PAGES[p][1]} /><span>{PAGES[p][0]}</span></a>)}</nav>
      {error && !bundled ? <main class="narrow"><div class="panel pad" role="alert"><h2>Cases are not available</h2><p>{error}</p><button type="button" class="primary wide" onClick={load}>Try again</button></div></main>
        : !index || !all || !bundled || !packs ? <p class="loading" role="status">Loading cases.</p>
        : page === 'explore' ? <Explore index={index} roundActive={!!round && round.position < round.items.length} {...types} />
        : page === 'guess' ? <Guess index={index} all={all} store={store} {...types} round={round} onRound={saveRound} />
        : page === 'regional' ? <Regional index={index} store={store} {...types} />
        : page === 'cases' ? <CasesPage bundled={bundled} packs={packs} {...types} onChange={loadPacks} />
        : <ProgressPage index={index} all={all} store={store} settings={settings} onReset={() => { setRound(null); refresh(n => n + 1); }}
            onPracticeMissed={() => { saveSettings({ ...settings, source: 'missed' }); saveRound(null); go('guess'); }} />}
      <footer><span>For education only. Do not use for clinical decisions.</span><button type="button" class="ghost" onClick={() => setDialog('about')}>Sources and about</button></footer>
    </div>
    {dialog === 'guide' && <Dialog title="EF guide" onClose={() => setDialog(null)}><Guide /></Dialog>}
    {dialog === 'help' && <Dialog title="How to use the lab" onClose={() => setDialog(null)}><Help /></Dialog>}
    {dialog === 'offline' && <Dialog title="Offline use" onClose={() => setDialog(null)}><OfflinePanel o={off} install={install && (() => { void install.prompt(); setInstall(null); })} /></Dialog>}
    {dialog === 'about' && bundled && <Dialog title="Sources and about" onClose={() => setDialog(null)}><About index={bundled} /></Dialog>}
  </>;
}
render(<App />, document.getElementById('app')!);

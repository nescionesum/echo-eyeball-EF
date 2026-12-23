import { useRef, useState } from 'preact/hooks';
import { CASE_TEMPLATE, PACK_TEMPLATE } from '../shared/casefile.ts';
import type { CaseIndex } from '../shared/model.ts';
import { discardReport, install, readPack, removePack, type PackProgress, type PackRecord, type Report } from './packs.ts';
import { saveFile } from './platform.ts';
import type { Settings } from './store.ts';
import { CaseTypes, Dialog } from './ui.tsx';

const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const cases = (n: number) => `${n} ${n === 1 ? 'case' : 'cases'}`;

export function CasesPage({ bundled, packs, settings, simulated, hasActual, onSettings, onChange }: { bundled: CaseIndex; packs: PackRecord[]; settings: Settings; simulated: boolean; hasActual: boolean; onSettings(s: Settings): void; onChange(): Promise<void> }) {
  const [work, setWork] = useState<PackProgress | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<PackRecord | null>(null);
  const abort = useRef<AbortController | null>(null), input = useRef<HTMLInputElement>(null);

  const open = async (file: File) => {
    setError(''); setMessage(''); setReport(null); setWork({ done: 0, total: 0 });
    abort.current = new AbortController();
    void navigator.storage?.persist?.();
    try { setReport(await readPack(file, setWork, abort.current.signal)); } catch (e) { setError((e as Error).message); }
    setWork(null);
  };
  const add = async () => {
    const r = report!;
    try { await install(r); setMessage(`Added ${cases(r.packs.reduce((n, p) => n + p.studies.length, 0))}.`); onSettings({ ...settings, actual: true, offPacks: settings.offPacks.filter(id => !r.packs.some(p => p.id === id)) }); }
    catch { setError('The pack could not be saved. Free some space and try again.'); await discardReport(r).catch(() => {}); }
    setReport(null); await onChange();
  };
  const cancel = async () => { const r = report!; setReport(null); await discardReport(r).catch(() => {}); };
  const tick = (id: string, on: boolean) => onSettings({ ...settings, offPacks: on ? settings.offPacks.filter(x => x !== id) : [...settings.offPacks, id] });
  const template = async (name: string, text: string) => { try { setMessage(await saveFile(name, text, 'text/plain')); } catch { setError('The file could not be saved.'); } };
  const row = (id: string, name: string, detail: string, about?: string, pack?: PackRecord) => (
    <li class="pack" key={id}><label class="switch"><input type="checkbox" checked={!settings.offPacks.includes(id)} onChange={e => tick(id, e.currentTarget.checked)} /><span>{name}<small>{detail}</small>{about && <small>{about}</small>}</span></label>
      {pack && <div class="chips"><button type="button" onClick={() => setRemoving(pack)} aria-label={`Remove ${name}`}>Remove</button></div>}</li>
  );
  return (
    <main class="narrow"><div class="panel pad">
      <h2>Cases</h2>
      <CaseTypes settings={settings} simulated={simulated} hasActual={hasActual} onSettings={onSettings} />
      <h3 class="gap">Case packs</h3>
      {packs.length + bundled.studies.length === 0 ? <p>No packs yet.</p> : <ul>
        {bundled.studies.length > 0 && row('bundled', 'Built-in cases', cases(bundled.studies.length))}
        {packs.map(p => row(p.id, p.name, `${cases(p.studies.length)}, ${mb(p.bytes)}`, p.about, p))}
      </ul>}
      <input ref={input} type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden data-testid="pack-file" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void open(f); }} />
      {!work && !report && <button type="button" class="primary wide" onClick={() => input.current!.click()}>Add case pack (ZIP)</button>}
      {work && <div class="report"><p role="status">{work.total ? `Checking and copying: ${mb(work.done)} of ${mb(work.total)}` : 'Opening the ZIP.'}</p><progress max={work.total || 1} value={work.done} aria-label="Import progress" /><button type="button" class="wide" onClick={() => abort.current?.abort()}>Cancel</button></div>}
      {report && <div class="report" role="status">
        <h3>{report.packs.length ? 'Ready to add' : 'Nothing to add'}</h3>
        {report.packs.length > 0 && <ul>{report.packs.map(p => <li key={p.id}><b>{p.name}</b>: {cases(p.studies.length)}, {mb(p.bytes)}{report.replaces.includes(p.name) && '. Replaces the version you have'}</li>)}</ul>}
        {report.problems.length > 0 && <><h3 class="gap">Left out</h3><ul>{report.problems.map(t => <li key={t}>{t}</li>)}</ul></>}
        {report.notes.length > 0 && <><h3 class="gap">Check these</h3><ul>{report.notes.map(t => <li key={t}>{t}</li>)}</ul></>}
        {(report.audio > 0 || report.labels > 0) && <p class="notice">{report.audio > 0 && `${report.audio} video file(s) contain sound. `}{report.labels > 0 && `${report.labels} video file(s) contain hidden text labels, such as a title or comment. `}The app plays no sound and shows no hidden labels, but anyone who receives the ZIP can read them.</p>}
        {report.packs.length > 0 && <button type="button" class="primary wide" onClick={() => void add()}>Add to this device</button>}
        <button type="button" class="wide" onClick={() => void cancel()}>{report.packs.length ? 'Cancel' : 'Close'}</button>
      </div>}
      {error && <p class="notice" role="alert">{error}</p>}
      <p role="status">{message}</p>
      <details><summary>How to make a case pack</summary>
        <p>Make one folder per case. Put the videos (MP4, MOV or WebM) and a text file named case.txt in it. Put the view in each file name, such as a4c.mp4 or psax-mid.mp4. ZIP the folders together.</p>
        <p>To combine packs in one ZIP, make one folder per pack and put a pack.txt in each. Every pack then gets its own tick box.</p>
        <p>Share only videos without names, dates or other identifiers, including text burned into the picture.</p>
        <pre>{CASE_TEMPLATE}</pre>
        <div class="chips"><button type="button" onClick={() => void template('case.txt', CASE_TEMPLATE)}>Save case.txt template</button><button type="button" onClick={() => void template('pack.txt', PACK_TEMPLATE)}>Save pack.txt template</button></div>
      </details>
      {removing && <Dialog title="Remove this pack?" onClose={() => setRemoving(null)}><p>{removing.name} is deleted from this device. Your past results are kept.</p><button type="button" class="danger wide" onClick={async () => { await removePack(removing).catch(() => setError('The pack could not be removed.')); setRemoving(null); await onChange(); }}>Remove pack</button></Dialog>}
    </div></main>
  );
}

import { useState } from 'preact/hooks';
import { formatEF, type CaseIndex } from '../shared/model.ts';
import { gradeEF } from '../shared/scoring.ts';
import { biasText } from './Guess.tsx';
import { saveFile } from './platform.ts';
import { exportCSV, missedStudies, summarize, type Settings, type Store } from './store.ts';
import { Dialog } from './ui.tsx';

export function ProgressPage({ index, all, store, settings, onPracticeMissed, onReset }: { index: CaseIndex; all: CaseIndex; store: Store; settings: Settings; onPracticeMissed(): void; onReset(): void }) {
  const h = store.history();
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const missed = missedStudies(h.ef, settings.tolerance);
  const missedHere = index.studies.filter(s => missed.has(s.id)).length;
  const current = new Map(all.studies.map(s => [s.id, s.version]));
  const pc = (n: number, d: number) => d ? `${n} of ${d} (${Math.round(n / d * 100)}%)` : 'None yet';
  const rows = [
    ...(['multi', 'single'] as const).map(p => ({ p, title: p === 'multi' ? 'Multiple views' : 'Single view', s: summarize(h.ef.filter(a => !a.sim && a.practice === p)) })),
    { p: 'sim', title: 'Simulated', s: summarize(h.ef.filter(a => a.sim)) },
  ];
  const regions = [{ title: 'Actual videos', reg: h.regional.filter(a => !a.sim) }, { title: 'Simulated loops', reg: h.regional.filter(a => a.sim) }];
  const download = async (kind: 'csv' | 'json') => {
    const text = kind === 'csv' ? exportCSV(h.ef) : JSON.stringify({ exportedAt: new Date().toISOString(), ...h }, null, 1);
    try { setMessage(await saveFile(`eyeball-ef-history.${kind}`, text, kind === 'csv' ? 'text/csv' : 'application/json')); }
    catch { setMessage('The file could not be saved.'); }
  };
  return (
    <main class="single"><div class="panel pad">
      <h2>EF estimates</h2>
      <div class="scroll"><table>
        <thead><tr><td></td>{rows.map(r => <th key={r.p} scope="col">{r.title}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Within ±5 points</th>{rows.map(r => <td key={r.p}>{pc(r.s.within5, r.s.scored)}</td>)}</tr>
          <tr><th scope="row">Within ±10 points</th>{rows.map(r => <td key={r.p}>{pc(r.s.within10, r.s.scored)}</td>)}</tr>
          <tr><th scope="row">Mean absolute error</th>{rows.map(r => <td key={r.p}>{r.s.meanAbsError === null ? 'None yet' : `${r.s.meanAbsError.toFixed(1)} points`}</td>)}</tr>
          <tr><th scope="row">Tendency</th>{rows.map(r => <td key={r.p}>{r.s.bias === null ? 'None yet' : biasText(r.s.bias)}</td>)}</tr>
          <tr><th scope="row">Over / under</th>{rows.map(r => <td key={r.p}>{r.s.over} / {r.s.under}</td>)}</tr>
          <tr><th scope="row">Cannot assess</th>{rows.map(r => <td key={r.p}>{r.s.cannotAssess}</td>)}</tr>
          <tr><th scope="row">Range cases, not scored</th>{rows.map(r => <td key={r.p}>{r.s.unscored}</td>)}</tr>
        </tbody></table></div>
      <p class="fine">Simulated loops are counted apart from actual videos. Tolerances are teaching choices. These figures describe practice on this library, not clinical competence.</p>
      <button type="button" class="primary" disabled={!missedHere} onClick={onPracticeMissed}>{missedHere ? `Practice ${missedHere} missed ${missedHere === 1 ? 'case' : 'cases'}` : 'No missed cases'}</button>
      <h2 class="gap">Regional wall motion</h2>
      {regions.map(({ title, reg }) => { const judged = reg.filter(a => a.visibilityCorrect !== null), sum = (k: 'graded' | 'located' | 'motionCorrect' | 'falsePositives') => reg.reduce((n, a) => n + a[k], 0); return <section key={title}><h3 class="gap">{title}</h3>
        <ul class="plain"><li>Presence judged correctly: {pc(judged.filter(a => a.visibilityCorrect).length, judged.length)}</li><li>Abnormal segments located: {pc(sum('located'), sum('graded'))}</li><li>Motion type correct: {pc(sum('motionCorrect'), sum('graded'))}</li><li>Normal segments marked abnormal: {sum('falsePositives')}</li><li>Not assessable: {reg.length - judged.length}</li></ul></section>; })}
      {h.ef.length > 0 && <details><summary>Recent attempts</summary><div class="scroll"><table class="history"><thead><tr><th scope="col">Date</th><th scope="col">Practice</th><th scope="col">Estimate</th><th scope="col">Reported then</th><th scope="col">Error</th></tr></thead><tbody>
        {h.ef.slice(-50).reverse().map(a => { const r = gradeEF(a.response, a.reference); return <tr key={a.id}><td>{new Date(a.at).toLocaleDateString()}</td><td>{a.practice === 'multi' ? 'Multiple' : 'Single'}{a.sim && ', simulated'}</td><td>{a.response.kind === 'estimate' ? `${a.response.value}%` : 'Cannot assess'}</td><td>{formatEF(a.reference)}{!current.has(a.studyId) ? <small> Case since removed</small> : current.get(a.studyId) !== a.studyVersion && <small> Case since updated</small>}</td><td>{r.kind === 'scored' ? `${r.error > 0 ? '+' : ''}${r.error}` : 'Not scored'}</td></tr>; })}
      </tbody></table></div></details>}
      <h2 class="gap">Your data</h2>
      <p>History stays on this device. Exports contain case IDs, your answers and times. For case packs, the case ID comes from the ID line or the folder name.</p>
      <div class="chips"><button type="button" onClick={() => void download('csv')}>Export EF history (CSV)</button><button type="button" onClick={() => void download('json')}>Export all (JSON)</button><button type="button" onClick={() => setConfirm(true)}>Reset progress</button></div>
      <p role="status">{message}</p>
      {confirm && <Dialog title="Reset progress?" onClose={() => setConfirm(false)}><p>This deletes {h.ef.length + h.regional.length} saved attempts and any unfinished round on this device. It cannot be undone. Settings are kept.</p>
        <button type="button" class="danger wide" onClick={() => { store.reset(); onReset(); setConfirm(false); setMessage('Progress was reset.'); }}>Delete my history</button></Dialog>}
    </div></main>
  );
}

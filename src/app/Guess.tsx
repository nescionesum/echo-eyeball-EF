import { useMemo, useState } from 'preact/hooks';
import { formatEF, isFixture, isSim, type CaseIndex, type Study } from '../shared/model.ts';
import { gradeEF, isWithin, snap, type EFResponse } from '../shared/scoring.ts';
import { VIEWS } from '../shared/views.ts';
import { refName } from './library.ts';
import { Player } from './Player.tsx';
import { buildRound, pool, type Round } from './round.ts';
import { missedStudies, summarize, type EFAttempt, type Settings, type Store } from './store.ts';
import { CaseTypes, Choice, EFInput, FocusHeading, StudyNotes, useTopOnMount, ViewSelect } from './ui.tsx';

/** `index` holds the ticked cases. `all` holds every case, so an unfinished round survives a change of ticks. */
interface Props { index: CaseIndex; all: CaseIndex; simulated: boolean; hasActual: boolean; store: Store; settings: Settings; onSettings(s: Settings): void; round: Round | null; onRound(r: Round | null): void }

export function Guess(p: Props) {
  if (!p.round) return <Setup {...p} />;
  if (p.round.position >= p.round.items.length) return <Results {...p} round={p.round} />;
  const item = p.round.items[p.round.position]!;
  return <Case key={`${p.round.id}-${item.studyId}`} {...p} round={p.round} />;
}

function Setup({ index, simulated, hasActual, store, settings: s, onSettings, onRound }: Props) {
  const history = useMemo(() => { const h = store.history().ef; return { attempted: new Set(h.map(a => a.studyId)), missed: missedStudies(h, s.tolerance) }; }, [s.tolerance]);
  const n = pool(index, s, history).length;
  const set = (x: Partial<Settings>) => onSettings({ ...s, ...x });
  const views = VIEWS.filter(v => index.studies.some(st => st.clips.some(c => c.view === v)));
  return (
    <main class="narrow"><div class="panel pad setup">
      <h2>Set up a round</h2>
      <CaseTypes settings={s} simulated={simulated} hasActual={hasActual} onSettings={onSettings} />
      <Choice label="Practice" value={s.practice} options={[['multi', 'Multiple views'], ['single', 'Single view']]} onChange={practice => set({ practice })} />
      <p class="fine">{s.practice === 'multi' ? 'You see every available view of each study. Studies with only one view are left out.' : 'You see one view of each study. The other views appear after you answer.'}</p>
      {s.practice === 'single' && <ViewSelect label="View" any="Any view" value={s.singleView} views={views} onChange={singleView => set({ singleView })} />}
      <Choice label="Length" value={s.length} options={[[5, '5 cases'], [10, '10'], [20, '20'], ['all', 'Whole library']]} onChange={length => set({ length })} />
      <Choice label="Cases" value={s.source} options={[['all', 'All'], ['new', 'Not yet tried'], ['missed', 'Missed before']]} onChange={source => set({ source })} />
      <Choice label="Tolerance" value={s.tolerance} options={[[10, '±10 points'], [5, '±5 points']]} onChange={tolerance => set({ tolerance })} />
      <p class="fine">Tolerance is a teaching choice, not a clinical accuracy standard.</p>
      <Choice label="Answer with" value={s.input} options={[['slider', 'Slider'], ['buttons', 'Large buttons']]} onChange={input => set({ input })} />
      <Choice label="Step" value={s.step} options={[[5, '5 points'], [1, '1 point']]} onChange={step => set({ step })} />
      <label class="switch"><input type="checkbox" checked={s.includeRanges} onChange={e => set({ includeRanges: e.currentTarget.checked })} />Include studies reported as a range (feedback only, not scored)</label>
      <button type="button" class="primary wide" disabled={!n} onClick={() => onRound(buildRound(index, s, history))}>{n ? `Start with ${s.length === 'all' ? n : Math.min(n, s.length)} ${Math.min(n, s.length === 'all' ? n : s.length) === 1 ? 'case' : 'cases'}` : 'No cases fit these choices'}</button>
    </div></main>
  );
}

function Case({ all: index, store, settings, onSettings, round, onRound }: Props & { round: Round }) {
  const item = round.items[round.position]!;
  const study = index.studies.find(s => s.id === item.studyId)!;
  const answered = item.response !== undefined;
  // Before an answer, only the clips chosen for this round reach the page.
  const clips = answered ? study.clips : study.clips.filter(c => item.clipIds.includes(c.id));
  const [clipId, setClipId] = useState(item.clipIds[0]!);
  const [guess, setGuess] = useState(50);
  const [status, setStatus] = useState<Record<string, 'ok' | 'broken'>>({});
  const seen = item.clipIds.some(id => status[id] === 'ok');
  const broken = item.clipIds.some(id => status[id] === 'broken');
  const value = snap(guess, settings.step);

  const put = (change: Partial<typeof item>, advance: boolean) => onRound({ ...round, position: round.position + (advance ? 1 : 0), items: round.items.map((x, i) => i === round.position ? { ...x, ...change } : x) });
  const submit = (response: EFResponse) => {
    if (answered || !seen) return;
    if (!isFixture(study)) store.addEF({
      id: crypto.randomUUID(), at: new Date().toISOString(), roundId: round.id, practice: round.practice,
      studyId: study.id, studyVersion: study.version, contentVersion: index.contentVersion, reference: study.ef, response, ...(isSim(study) && { sim: true as const }),
    });
    put({ response }, false);
  };
  const last = round.position + 1 === round.items.length;
  const top = useTopOnMount();
  return (
    <main ref={top} class={answered ? '' : 'pinned'}>
      <div class="main-col">
        <Player clips={clips} selected={clipId} onSelect={setClipId} onStatus={(id, st) => setStatus(x => ({ ...x, [id]: st }))} outline={answered} />
      </div>
      <aside class="panel">
        <div class="bar"><b>Case {round.position + 1} of {round.items.length}</b><small>{round.practice === 'single' ? 'Single view' : 'Multiple views'}</small></div>
        {!answered ? <>
          <h2 class="gap">Your estimate</h2>
          <EFInput label="Estimated EF" value={value} step={settings.step} mode={settings.input} onChange={setGuess} />
          <div class="chips"><button type="button" aria-pressed={settings.step === 1} onClick={() => onSettings({ ...settings, step: settings.step === 1 ? 5 : 1 })}>1-point steps</button>
            <button type="button" aria-pressed={settings.input === 'buttons'} onClick={() => onSettings({ ...settings, input: settings.input === 'slider' ? 'buttons' : 'slider' })}>Large buttons</button></div>
          <button type="button" class="primary wide" disabled={!seen} onClick={() => submit({ kind: 'estimate', value })}>Submit {value}%</button>
          <button type="button" class="wide" disabled={!seen} onClick={() => submit({ kind: 'cannot_assess' })}>Cannot assess</button>
          {broken && <div class="notice" role="status"><p>{seen ? 'One clip did not play. You can answer from the others or skip.' : 'This case could not be shown.'} Skipping does not affect your results.</p><button type="button" class="wide" onClick={() => put({ skipped: true }, true)}>Skip this case</button></div>}
          <p class="fine">One attempt per study in each round.</p>
        </> : <>
          <Feedback study={study} response={item.response!} settings={settings} />
          <button type="button" class="primary wide" onClick={() => put({}, true)}>{last ? 'See results' : 'Next case'}</button>
        </>}
        <button type="button" class="ghost wide" onClick={() => onRound(null)}>End round</button>
      </aside>
    </main>
  );
}

const pts = (n: number) => `${n} percentage point${n === 1 ? '' : 's'}`;

export function Feedback({ study, response, settings }: { study: Study; response: EFResponse; settings: Settings }) {
  const fixture = isFixture(study), sim = isSim(study), ref = sim ? 'model value' : 'reported value';
  const r = gradeEF(response, study.ef);
  let title: string, detail: string, good = false;
  if (r.kind === 'scored') {
    good = isWithin(r.absError, settings.tolerance);
    title = good ? `Within ±${settings.tolerance} points` : `Outside ±${settings.tolerance} points`;
    detail = r.direction === 'exact' ? `Your estimate matches the ${ref}.` : `Your estimate is ${pts(r.absError)} ${r.direction === 'over' ? 'higher than' : 'lower than'} the ${ref} (${r.direction === 'over' ? 'overestimate' : 'underestimate'}).`;
  } else if (r.kind === 'range') {
    title = r.position === 'inside' ? 'Inside the reported range' : `${r.position === 'below' ? 'Below' : 'Above'} the reported range`;
    detail = 'The report gives a range, so this case is not scored.';
  } else if (r.kind === 'cannot_assess') {
    title = 'Marked as cannot assess'; detail = 'This is counted separately and does not affect your accuracy.';
  } else { title = 'No reference value'; detail = 'The reported EF is unknown, so this case is not scored.'; }
  return (
    <div class="feedback" role="status">
      <FocusHeading><span class={good ? 'good' : r.kind === 'scored' ? 'off' : ''}>{title}</span></FocusHeading>
      {response.kind === 'estimate' && <div class="versus"><div><small>Your estimate</small><b>{response.value}%</b></div><div><small>{refName(study)}</small><b data-testid="reported">{formatEF(study.ef)}</b></div></div>}
      <p>{detail}</p>
      {fixture && <p class="notice">Test fixture. Not scored and not saved.</p>}
      <StudyNotes study={study} />
      <p class="fine">{sim ? 'The model EF is calculated from the outline drawn in the four-chamber view. Use LV outline above to compare it with end-diastole.' : 'The reported LVEF comes from the whole study. One clip can look different. Replay the views above to compare.'}</p>
    </div>
  );
}

function Results({ round, settings, onRound, store }: Props & { round: Round }) {
  const mine: EFAttempt[] = store.history().ef.filter(a => a.roundId === round.id);
  const s = summarize(mine);
  const skipped = round.items.filter(i => i.skipped).length;
  return (
    <main class="narrow"><div class="panel pad">
      <FocusHeading>Round complete</FocusHeading>
      {round.fixture ? <p>These were test fixtures, so nothing was scored or saved.</p> : <>
        <p class="big">{settings.tolerance === 5 ? s.within5 : s.within10} of {s.scored}</p>
        <p>scored cases within ±{settings.tolerance} points.</p>
        {s.meanAbsError !== null && <p>Average error: {s.meanAbsError.toFixed(1)} points. {biasText(s.bias!)}</p>}
        <p class="fine">Cannot assess: {s.cannotAssess}. Range cases, not scored: {s.unscored}. Skipped because a clip failed: {skipped}.</p></>}
      <button type="button" class="primary wide" onClick={() => onRound(null)}>Set up another round</button>
    </div></main>
  );
}
export const biasText = (b: number) => Math.abs(b) < 0.05 ? 'No overall tendency to over- or underestimate.' : `On average you ${b > 0 ? 'overestimate' : 'underestimate'} by ${Math.abs(b).toFixed(1)} points.`;

import { useMemo, useState } from 'preact/hooks';
import type { CaseIndex, Clip } from '../shared/model.ts';
import { GLOBAL_FUNCTION, isFixture, isSim, REGIONAL_VISIBILITY } from '../shared/model.ts';
import { gradeRegional, type RegionalResponse, type RegionalTruth, type SegmentAnswer, type SegmentOutcome } from '../shared/scoring.ts';
import { ABNORMAL_MOTIONS, MOTION_INFO, SEGMENTS, VIEW_SEGMENTS, VIEWS, type Segment, type View } from '../shared/views.ts';
import { contentUrl, Player } from './Player.tsx';
import { regionalPool } from './round.ts';
import type { Settings, Store } from './store.ts';
import { CaseTypes, FocusHeading, useTopOnMount, ViewSelect } from './ui.tsx';

/** Reviewed labels for one clip. Render only after submission, or in Explore. */
export function RegionalFindings({ clip }: { clip: Clip }) {
  const r = clip.regional;
  if (!r) return <p>Regional wall motion was not reviewed for this clip.</p>;
  const reviewed = Object.entries(r.segments) as [Segment, keyof typeof MOTION_INFO][];
  const unreviewed = VIEW_SEGMENTS[clip.view].filter(s => !r.segments[s]);
  return (
    <div class="findings">
      <h3>{REGIONAL_VISIBILITY[r.visibility]}</h3>
      {reviewed.length > 0 && <ul>{reviewed.map(([s, m]) => <li key={s}>{SEGMENTS[s]}: <b>{MOTION_INFO[m].label}</b></li>)}</ul>}
      {unreviewed.length > 0 && <p class="fine">Not reviewed in this view: {unreviewed.map(s => SEGMENTS[s].toLowerCase()).join(', ')}.</p>}
      {r.explanation && <p>{r.explanation}</p>}
      {r.frames.map((f, i) => <figure key={f.src}><img src={contentUrl(f.src)} alt={f.caption || `Annotated teaching frame ${i + 1}`} /><figcaption>{f.caption}</figcaption></figure>)}
    </div>
  );
}

const OUTCOME: Record<SegmentOutcome, string> = {
  correct: 'Correct location and motion', wrong_motion: 'Correct location, different motion', missed: 'Missed',
  reviewed_normal: 'Reviewed as normal', global_pattern: 'Part of a global pattern', not_reviewed: 'Not reviewed, so not graded', learner_not_assessable: 'You marked this not assessable',
};

export function Regional({ index, store, settings, simulated, hasActual, onSettings }: { index: CaseIndex; store: Store; settings: Settings; simulated: boolean; hasActual: boolean; onSettings(s: Settings): void }) {
  const [view, setView] = useState<View | 'any'>('any');
  const [queue, setQueue] = useState<ReturnType<typeof regionalPool> | null>(null);
  const [pos, setPos] = useState(0);
  const available = useMemo(() => regionalPool(index, view).length, [index, view]);
  const views = VIEWS.filter(v => index.studies.some(s => s.clips.some(c => c.view === v && c.regional && c.regional.visibility !== 'not_assessable')));
  if (!queue || pos >= queue.length) return (
    <main class="narrow"><div class="panel pad setup">
      {queue ? <FocusHeading>Practice complete</FocusHeading> : <h2>Regional wall motion</h2>}
      <p>Decide whether a clip shows a regional abnormality, then name the segments and the type of motion. This is separate from EF practice.</p>
      <p class="fine">Labels come from the case files, or from the model for simulated loops. Segments nobody reviewed are never graded. A finding in one view may not show in another. Findings do not identify a coronary artery.</p>
      <CaseTypes settings={settings} simulated={simulated} hasActual={hasActual} onSettings={onSettings} />
      <ViewSelect label="View" any="Any view" value={view} views={views} onChange={setView} />
      <button type="button" class="primary wide" disabled={!available} onClick={() => { setQueue(regionalPool(index, view)); setPos(0); }}>{available ? `Start with ${available} ${available === 1 ? 'clip' : 'clips'}` : 'No reviewed clips yet'}</button>
    </div></main>
  );
  const item = queue[pos]!;
  return <Question key={`${pos}-${item.clip.id}`} index={index} store={store} {...item} place={`Clip ${pos + 1} of ${queue.length}`} last={pos + 1 === queue.length} onNext={() => setPos(pos + 1)} onEnd={() => { setQueue(null); setPos(0); }} />;
}

function Question({ index, store, study, clip, place, last, onNext, onEnd }: { index: CaseIndex; store: Store; place: string; last: boolean; onNext(): void; onEnd(): void } & ReturnType<typeof regionalPool>[number]) {
  const [choice, setChoice] = useState<'abnormal' | 'none' | 'not_assessable' | null>(null);
  const [marks, setMarks] = useState<Partial<Record<Segment, SegmentAnswer>>>({});
  const [status, setStatus] = useState<'ok' | 'broken' | null>(null);
  const [answer, setAnswer] = useState<RegionalResponse | null>(null);
  const [shown, setShown] = useState(clip.id);
  const truth = clip.regional as RegionalTruth;
  const marked = Object.values(marks).some(m => m && m !== 'not_assessable');
  const ready = status === 'ok' && (choice === 'none' || choice === 'not_assessable' || (choice === 'abnormal' && marked));
  const submit = () => {
    if (!ready || answer) return;
    const response: RegionalResponse = choice === 'abnormal' ? { kind: 'abnormal', segments: marks } : { kind: choice as 'none' | 'not_assessable' };
    if (!isFixture(study)) {
      const { segments: _, ...score } = gradeRegional(response, truth);
      store.addRegional({ id: crypto.randomUUID(), at: new Date().toISOString(), studyId: study.id, clipId: clip.id, studyVersion: study.version, contentVersion: index.contentVersion, response, ...score, ...(isSim(study) && { sim: true as const }) });
    }
    setAnswer(response);
  };
  const result = answer && gradeRegional(answer, truth);
  const top = useTopOnMount();
  return (
    <main ref={top} class={answer ? '' : 'pinned'}>
      <div class="main-col"><Player clips={answer ? study.clips : [clip]} selected={shown} onSelect={setShown} onStatus={(id, s) => { if (id === clip.id && !answer) setStatus(s); }} outline={!!answer} />
        {answer && <div class="panel pad below"><h2>{isSim(study) ? 'Model' : 'Reviewed'} findings in {clip.view}</h2><RegionalFindings clip={clip} /><p>{GLOBAL_FUNCTION[study.globalFunction]}.</p>
          {study.clips.some(c => c.id !== clip.id && c.regional) && <><h3>Other clips of this study</h3>{study.clips.filter(c => c.id !== clip.id && c.regional).map(c => <p key={c.id}>{c.view}: {REGIONAL_VISIBILITY[c.regional!.visibility].toLowerCase()}.</p>)}</>}</div>}
      </div>
      <aside class="panel">
        <b>{place}</b>
        {!answer ? <>
          <fieldset class="choice stack"><legend>Is a regional wall motion abnormality visible?</legend><div>
            {([['abnormal', 'Yes'], ['none', 'No'], ['not_assessable', 'Not assessable']] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={choice === v} onClick={() => setChoice(v)}>{t}</button>)}
          </div></fieldset>
          <p class="fine">Choose No for normal motion or for evenly reduced (global) motion.</p>
          {choice === 'abnormal' && <fieldset class="segments"><legend>Mark each abnormal segment</legend>
            {VIEW_SEGMENTS[clip.view].map(s => <label key={s} class="field row"><span>{SEGMENTS[s]}</span>
              <select value={marks[s] ?? ''} onChange={e => { const v = e.currentTarget.value as SegmentAnswer | ''; const { [s]: _, ...rest } = marks; setMarks(v ? { ...rest, [s]: v } : rest); }}>
                <option value="">Not marked</option>{ABNORMAL_MOTIONS.map(m => <option key={m} value={m}>{MOTION_INFO[m].label}</option>)}<option value="not_assessable">Not assessable</option>
              </select></label>)}</fieldset>}
          <button type="button" class="primary wide" disabled={!ready} onClick={submit}>Submit</button>
          {status === 'broken' && <div class="notice"><p>This clip could not be shown. Skipping does not affect your results.</p><button type="button" class="wide" onClick={onNext}>Skip this clip</button></div>}
        </> : <div class="feedback" role="status">
          <FocusHeading><span class={result!.visibilityCorrect ? 'good' : result!.visibilityCorrect === false ? 'off' : ''}>{result!.visibilityCorrect === null ? 'Marked as not assessable' : result!.visibilityCorrect ? `Agrees with the ${isSim(study) ? 'model' : 'reviewer'}` : `Differs from the ${isSim(study) ? 'model' : 'reviewer'}`}</span></FocusHeading>
          <p>{truth.visibility === 'visible' ? 'A regional abnormality is visible in this clip.' : `${REGIONAL_VISIBILITY[truth.visibility]}.`}</p>
          {result!.segments.length > 0 && <ul class="outcomes">{result!.segments.map(s => <li key={s.segment}><b>{SEGMENTS[s.segment]}</b><span>{OUTCOME[s.outcome]}{s.reference && s.reference !== 'normal' ? ` (${MOTION_INFO[s.reference].label.toLowerCase()})` : ''}</span></li>)}</ul>}
          {result!.graded > 0 && <p>Located {result!.located} of {result!.graded} abnormal segments. Motion type correct in {result!.motionCorrect}.</p>}
          {isFixture(study) && <p class="notice">Test fixture. Not scored and not saved.</p>}
          <button type="button" class="primary wide" onClick={onNext}>{last ? 'Finish' : 'Next clip'}</button>
        </div>}
        <button type="button" class="ghost wide" onClick={onEnd}>End practice</button>
      </aside>
    </main>
  );
}

import { useMemo, useState } from 'preact/hooks';
import { formatEF, GLOBAL_FUNCTION, isSim, QUALITIES, viewsOf, type CaseIndex } from '../shared/model.ts';
import { ABNORMAL_MOTIONS, MOTION_INFO, VIEWS } from '../shared/views.ts';
import { refName } from './library.ts';
import { Player } from './Player.tsx';
import { RegionalFindings } from './Regional.tsx';
import { explore, type ExploreFilter } from './round.ts';
import type { Settings } from './store.ts';
import { CaseTypes, EFInput, Field, StudyNotes, ViewSelect } from './ui.tsx';

export function Explore({ index, roundActive, settings, simulated, hasActual, onSettings }: { index: CaseIndex; roundActive: boolean; settings: Settings; simulated: boolean; hasActual: boolean; onSettings(s: Settings): void }) {
  const [filter, setFilter] = useState<ExploreFilter>({ target: null, view: 'any', quality: 'any', motion: 'any' });
  const [picked, setPicked] = useState<string | null>(null);
  const [clipId, setClipId] = useState('');
  const list = useMemo(() => explore(index.studies, filter), [index, filter]);
  const study = list.find(s => s.id === picked) ?? list[0];
  const update = (p: Partial<ExploreFilter>) => { setFilter({ ...filter, ...p }); setPicked(null); setClipId(''); };
  const views = VIEWS.filter(v => index.studies.some(s => s.clips.some(c => c.view === v)));
  const clip = study && (study.clips.find(c => c.id === clipId) ?? study.clips.find(c => (filter.view === 'any' || c.view === filter.view) && (filter.quality === 'any' || c.quality === filter.quality)) ?? study.clips[0]!);
  return (
    <main>
      <div class="main-col">
        {study && clip ? <><Player key={study.id} clips={study.clips} selected={clip.id} onSelect={setClipId} outline />
          <div class="panel pad below"><p>{!clip.sim && `Image quality: ${QUALITIES[clip.quality]}. `}{GLOBAL_FUNCTION[study.globalFunction]}.</p>{clip.regional && <RegionalFindings clip={clip} />}</div></>
          : <div class="panel pad"><h2>No matching case</h2><p>{index.studies.length ? 'No case fits these filters. Change a filter to see more.' : 'No case type is ticked. Tick one to see cases.'}</p></div>}
      </div>
      <aside class="panel">
        {roundActive && <p class="notice">You have an unfinished round. Browsing here can reveal its answers.</p>}
        {study && <><h2>{refName(study)}</h2><p class="big" data-testid="reported">{formatEF(study.ef)}</p><StudyNotes study={study} /></>}
        <div class="group"><CaseTypes settings={settings} simulated={simulated} hasActual={hasActual} onSettings={s => { onSettings(s); setPicked(null); setClipId(''); }} /></div>
        <div class="group">
          <h3>Find the nearest case</h3>
          <EFInput label="Target EF" value={filter.target ?? 50} step={1} mode="slider" onChange={t => update({ target: t })} />
          <div class="chips">{[20, 35, 45, 60].map(t => <button key={t} type="button" aria-pressed={filter.target === t} onClick={() => update({ target: t })}>{t}%</button>)}
            <button type="button" aria-pressed={filter.target === null} onClick={() => update({ target: null })}>Any</button></div>
          <p class="fine">This picks the closest case. It never changes a recording.</p>
        </div>
        <div class="group filters">
          <ViewSelect label="View" any="Any view" value={filter.view} views={views} onChange={view => update({ view })} />
          <Field label="Image quality"><select value={filter.quality} onChange={e => update({ quality: e.currentTarget.value })}><option value="any">Any quality</option>{Object.entries(QUALITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Wall motion"><select value={filter.motion} onChange={e => update({ motion: e.currentTarget.value })}><option value="any">Any wall motion</option>
            <optgroup label="Study summary">{Object.entries(GLOBAL_FUNCTION).filter(([k]) => k !== 'unknown').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</optgroup>
            <optgroup label="Reviewed regional finding">{ABNORMAL_MOTIONS.map(m => <option key={m} value={m}>{MOTION_INFO[m].label}</option>)}</optgroup></select></Field>
        </div>
        <div class="group">
          <h3 aria-live="polite">{list.length} {list.length === 1 ? 'case' : 'cases'}</h3>
          <ul class="case-list">{list.map(s => (
            <li key={s.id}><button type="button" aria-pressed={s === study} onClick={() => { setPicked(s.id); setClipId(''); }}><b>{s.ef.type === 'unknown' ? s.title ?? 'EF unknown' : formatEF(s.ef)}</b><span>{isSim(s) && 'Simulated, '}{viewsOf(s.clips).join(', ')}</span></button></li>
          ))}</ul>
        </div>
      </aside>
    </main>
  );
}

import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { EF_METHODS, isSim, LESIONS, SOURCE_TYPES, VALVES, viewsOf, type Study } from '../shared/model.ts';
import { snap } from '../shared/scoring.ts';
import type { View } from '../shared/views.ts';
import type { Settings } from './store.ts';

/** Lists every view as a filter choice, limited to views that exist in the current set. */
export function ViewSelect({ value, views, any, onChange, label }: { value: View | 'any'; views: View[]; any: string; onChange(v: View | 'any'): void; label: string }) {
  return <Field label={label}><select value={value} onChange={e => onChange(e.currentTarget.value as View | 'any')}><option value="any">{any}</option>{views.map(v => <option key={v} value={v}>{v}</option>)}</select></Field>;
}
export const Field = ({ label, children }: { label: string; children: ComponentChildren }) => <label class="field"><span>{label}</span>{children}</label>;

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <fieldset class="choice"><legend>{label}</legend><div>
      {options.map(([v, text]) => <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div></fieldset>
  );
}

/** Slider or large buttons. Both keep the typed number in view. */
export function EFInput({ value, step, mode, label, disabled, onChange }: { value: number; step: 1 | 5; mode: 'slider' | 'buttons'; label: string; disabled?: boolean; onChange(v: number): void }) {
  // Typed text is kept apart from the value, so an update elsewhere on the page cannot erase it.
  const [draft, setDraft] = useState<string | null>(null);
  const set = (n: number) => { setDraft(null); if (Number.isFinite(n)) onChange(snap(n, step)); };
  const down = value % step ? Math.floor(value / step) * step : value - step;
  const up = value % step ? Math.ceil(value / step) * step : value + step;
  return (
    <div class={`ef-input ${mode}`}>
      <div class="value">
        <button type="button" disabled={disabled || value <= 0} aria-label={`Decrease by ${step}`} onClick={() => set(down)}>−</button>
        <label><input type="number" min="0" max="100" step={step} inputMode="numeric" aria-label={label} value={draft ?? value} disabled={disabled}
          onFocus={e => e.currentTarget.select()} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onInput={e => setDraft(e.currentTarget.value)} onBlur={() => { if (draft) set(+draft); else setDraft(null); }} />%</label>
        <button type="button" disabled={disabled || value >= 100} aria-label={`Increase by ${step}`} onClick={() => set(up)}>+</button>
      </div>
      {mode === 'slider' && <><input type="range" min="0" max="100" step={step} value={value} disabled={disabled} aria-label={`${label} slider`} style={{ '--pct': `${value}%` }} onInput={e => set(+e.currentTarget.value)} />
        <div class="ends" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div></>}
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; const back = document.activeElement as HTMLElement | null; if (!d.open) d.showModal(); d.scrollTop = 0; return () => back?.focus?.(); }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current!.close(); }}>
      <div class="dialog-body"><div class="bar"><h2 id="dialog-title">{title}</h2><button type="button" class="ghost close" aria-label="Close" onClick={() => ref.current!.close()}>×</button></div>{children}</div>
    </dialog>
  );
}

/** Moves focus to new content so keyboard and screen reader users land on it. */
export function FocusHeading({ children, id }: { children: ComponentChildren; id?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: false }), []);
  return <h2 ref={ref} tabIndex={-1} id={id}>{children}</h2>;
}

/** Brings a new question to the top of a phone screen. */
export function useTopOnMount() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (ref.current && ref.current.getBoundingClientRect().top < 0) ref.current.scrollIntoView({ block: 'start' }); }, []);
  return ref;
}

/** Everything that would give away an answer. Render only after submission, or in Explore. */
export function StudyNotes({ study }: { study: Study }) {
  return (
    <dl class="notes">
      {study.title && <div class="wide"><dt>Case</dt><dd>{study.title}</dd></div>}
      {!isSim(study) && <div><dt>Reference method</dt><dd>{EF_METHODS[study.method]}</dd></div>}
      <div><dt>Views</dt><dd>{viewsOf(study.clips).join(', ')}</dd></div>
      <div><dt>Source</dt><dd>{SOURCE_TYPES[study.sourceType]}</dd></div>
      {study.valves && <div class="wide"><dt>Valves</dt><dd>{study.valves.map(v => <span class="line" key={v.valve + v.lesion}>{VALVES[v.valve]} {LESIONS[v.lesion]}: <b>{v.severity}</b></span>)}</dd></div>}
      {study.findings && <div class="wide"><dt>Findings</dt><dd class="text">{study.findings}</dd></div>}
      {study.pearl && <div class="wide"><dt>Teaching note</dt><dd class="text">{study.pearl}{study.pearlSource && <small> Source: <Linked text={study.pearlSource} /></small>}</dd></div>}
      {study.attribution && <div class="wide"><dt>Credit</dt><dd>{study.attribution}</dd></div>}
    </dl>
  );
}
const Linked = ({ text }: { text: string }) => <>{text.split(/(https:\/\/\S+)/).map((t, i) => i % 2 ? <a key={i} href={t} target="_blank" rel="noopener noreferrer">{t}</a> : t)}</>;


/** Tick boxes for the kinds of case to practice with. */
export function CaseTypes({ settings, simulated, hasActual, onSettings }: { settings: Settings; simulated: boolean; hasActual: boolean; onSettings(s: Settings): void }) {
  return (
    <fieldset class="types"><legend>Case type</legend>
      <label class="switch"><input type="checkbox" checked={settings.actual && hasActual} disabled={!hasActual} onChange={e => onSettings({ ...settings, actual: e.currentTarget.checked })} /><span>Actual videos{!hasActual && <small>None added yet. <a href="#/cases">Add a case pack</a></small>}</span></label>
      <label class="switch"><input type="checkbox" checked={simulated} onChange={e => onSettings({ ...settings, simulated: e.currentTarget.checked })} /><span>Simulated loops<small>Computer drawings of A4C and PSAX, not patients</small></span></label>
    </fieldset>
  );
}

/** Combines the bundled cases, the case packs added on this device and the simulated loops. */
import { isSim, type CaseIndex, type Clip, type SimPattern, type Study } from '../shared/model.ts';
import type { Motion, Segment, View } from '../shared/views.ts';
import type { PackRecord } from './packs.ts';
import { SIM_ES, SIM_SECONDS } from './simulator.ts';
import type { Settings } from './store.ts';

const clip = (id: string, view: View, sim: NonNullable<Clip['sim']>, regional?: Clip['regional']): Clip => ({
  id, view, src: '', poster: '', bytes: 0, width: 520, height: 380, duration: SIM_SECONDS, frames: 29, frameStep: SIM_SECONDS / 29, quality: 'unknown',
  phases: { ed: 0, es: SIM_ES * SIM_SECONDS }, sim, ...(regional && { regional }),
});
const base = { version: 'sim-1', method: 'other', sourceType: 'simulated' } as const;
const segs = (list: Segment[], m: Motion) => Object.fromEntries(list.map(s => [s, m])) as Partial<Record<Segment, Motion>>;
const BASE4: Segment[] = ['basal_inferoseptal', 'basal_anterolateral'], APEX4: Segment[] = ['apical_septal', 'apical_lateral', 'apex'], SEPTAL: Segment[] = ['mid_anteroseptal', 'mid_inferoseptal'], LATERAL: Segment[] = ['mid_inferolateral', 'mid_anterolateral'];
const both = (ef: number) => [clip(`sim-${ef}-a`, 'A4C', { view: 'A4C', ef, pattern: 'uniform' }), clip(`sim-${ef}-p`, 'PSAX-MID', { view: 'PSAX', ef, pattern: 'uniform' })];

const MODEL_NOTE = 'Normal walls in this model move as they would at an EF of 60%. The overall EF is lower and is not calculated.';
const regional = (id: string, view: 'A4C' | 'PSAX', pattern: SimPattern, segments: Partial<Record<Segment, Motion>>, explanation: string): Study => ({
  ...base, id: `sim-${id}`, ef: { type: 'unknown' }, globalFunction: 'regional', pearl: MODEL_NOTE,
  clips: [clip(`sim-${id}-1`, view === 'A4C' ? 'A4C' : 'PSAX-MID', { view, ef: 60, pattern }, { visibility: 'visible', segments, explanation, frames: [] })],
});
const A4C_NOTE = 'The midventricle is a transition zone in the model, so it is not graded.';
export const SIM_STUDIES: Study[] = [
  ...Array.from({ length: 66 }, (_, i): Study => ({ ...base, id: `sim-${i + 15}`, ef: { type: 'exact', value: i + 15 }, globalFunction: i + 15 < 53 ? 'global_dysfunction' : 'normal', clips: both(i + 15) })),
  regional('r1', 'A4C', 'apical_akinesis', { ...segs(APEX4, 'akinesis'), ...segs(BASE4, 'normal') }, `The apex stays nearly still while the base contracts. ${A4C_NOTE}`),
  regional('r2', 'A4C', 'apical_dyskinesis', { ...segs(APEX4, 'dyskinesis'), ...segs(BASE4, 'normal') }, `The apex bulges outward while the base contracts. ${A4C_NOTE}`),
  regional('r3', 'PSAX', 'septal_hypokinesis', { ...segs(SEPTAL, 'hypokinesis'), ...segs(LATERAL, 'normal') }, 'The wall next to the crescent-shaped RV moves less than the lateral wall. The anterior and inferior walls are transition zones, so they are not graded.'),
  regional('r4', 'PSAX', 'lateral_hypokinesis', { ...segs(LATERAL, 'hypokinesis'), ...segs(SEPTAL, 'normal') }, 'The wall opposite the RV moves less than the septum. The anterior and inferior walls are transition zones, so they are not graded.'),
  { ...base, id: 'sim-r5', ef: { type: 'unknown' }, globalFunction: 'normal', pearl: 'A normal model at an EF of 60%.', clips: both(60).map((c, i) => ({ ...c, id: `sim-r5-${i}`, regional: { visibility: 'reviewed_normal', segments: {}, explanation: 'Every wall contracts evenly.', frames: [] } })) },
  { ...base, id: 'sim-r6', ef: { type: 'unknown' }, globalFunction: 'global_dysfunction', pearl: 'A globally reduced model at an EF of 30%.', clips: both(30).map((c, i) => ({ ...c, id: `sim-r6-${i}`, regional: { visibility: 'global_only', segments: {}, explanation: 'Every wall contracts poorly and evenly.', frames: [] } })) },
];

export function everything(bundled: CaseIndex, packs: readonly PackRecord[]): CaseIndex {
  return { ...bundled, studies: [...bundled.studies, ...packs.flatMap(p => p.studies), ...SIM_STUDIES] };
}
export const hasActual = (bundled: CaseIndex, packs: readonly PackRecord[]) => bundled.studies.length + packs.reduce((n, p) => n + p.studies.length, 0) > 0;

/** The cases the learner has ticked. Until they choose, simulated loops are on only when there is nothing else. */
export function chosen(bundled: CaseIndex, packs: readonly PackRecord[], s: Pick<Settings, 'actual' | 'simulated' | 'offPacks'>): CaseIndex {
  const real = s.actual ? [...(s.offPacks.includes('bundled') ? [] : bundled.studies), ...packs.filter(p => !s.offPacks.includes(p.id)).flatMap(p => p.studies)] : [];
  return { ...bundled, studies: [...real, ...(simulatedOn(s, hasActual(bundled, packs)) ? SIM_STUDIES : [])] };
}
export const simulatedOn = (s: Pick<Settings, 'simulated'>, actual: boolean) => s.simulated ?? !actual;
export const refName = (s: Study) => isSim(s) ? 'Model EF' : s.sourceType === 'test_fixture' ? 'Placeholder' : 'Reported EF';

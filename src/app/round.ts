import { isFixture, isSim, viewsOf, type CaseIndex, type Clip, type Study } from '../shared/model.ts';
import type { EFResponse } from '../shared/scoring.ts';
import type { View } from '../shared/views.ts';
import type { Settings } from './store.ts';

export type Practice = 'single' | 'multi';
export interface RoundItem {
  studyId: string;
  /** Clips shown before the answer. Single-view practice shows one view only. */
  clipIds: string[];
  response?: EFResponse;
  /** The learner skipped because a clip would not play. Never scored. */
  skipped?: boolean;
}
export interface Round { id: string; startedAt: string; practice: Practice; fixture: boolean; items: RoundItem[]; position: number }

export function shuffle<T>(list: readonly T[], random: () => number = secureRandom): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
export const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** Studies that can be used for the chosen practice. Unknown EFs are never used, because there is nothing to compare with. */
export function eligible(index: CaseIndex, s: Pick<Settings, 'practice' | 'singleView' | 'includeRanges'>): Study[] {
  return index.studies.filter(st => {
    if (st.ef.type === 'unknown' || (st.ef.type === 'range' && !s.includeRanges)) return false;
    const v = viewsOf(st.clips);
    return s.practice === 'multi' ? v.length > 1 : s.singleView === 'any' || v.includes(s.singleView);
  });
}

export interface PoolHistory { attempted: ReadonlySet<string>; missed: ReadonlySet<string> }
export function pool(index: CaseIndex, s: Settings, h: PoolHistory): Study[] {
  return eligible(index, s).filter(st => s.source === 'new' ? !h.attempted.has(st.id) : s.source === 'missed' ? h.missed.has(st.id) : true);
}

/** Simulated loops outnumber recordings, so a mixed round takes at least half from the recordings when it can. */
function draw(from: Study[], length: Settings['length'], random: () => number): Study[] {
  if (length === 'all') return from;
  const real = shuffle(from.filter(s => !isSim(s)), random), sim = shuffle(from.filter(isSim), random);
  const n = Math.min(real.length, Math.max(Math.ceil(length / 2), length - sim.length));
  return [...real.slice(0, n), ...sim.slice(0, length - n)];
}

export function buildRound(index: CaseIndex, s: Settings, h: PoolHistory, random: () => number = secureRandom): Round | null {
  const studies = shuffle(draw(pool(index, s, h), s.length, random), random);
  if (!studies.length) return null;
  return {
    id: crypto.randomUUID(), startedAt: new Date().toISOString(), practice: s.practice, fixture: studies.every(isFixture), position: 0,
    items: studies.map(st => {
      let clips = st.clips;
      if (s.practice === 'single') {
        const views = viewsOf(clips);
        const view: View = s.singleView === 'any' ? views[Math.floor(random() * views.length)]! : s.singleView;
        clips = clips.filter(c => c.view === view);
      }
      return { studyId: st.id, clipIds: clips.map(c => c.id) };
    }),
  };
}

/** Matches a saved round to the current content. Cases that were withdrawn are dropped. */
export function reconcile(round: Round, index: CaseIndex): Round | null {
  const byId = new Map(index.studies.map(s => [s.id, s]));
  let position = round.position;
  const items = round.items.flatMap((it, i) => {
    const have = new Set(byId.get(it.studyId)?.clips.map(c => c.id));
    const clipIds = it.clipIds.filter(id => have.has(id));
    const st = byId.get(it.studyId);
    if (st && clipIds.length && st.ef.type !== 'unknown') return [{ ...it, clipIds }];
    if (i < round.position) position--;
    return [];
  });
  return items.length ? { ...round, items, position: Math.min(position, items.length) } : null;
}

/* ---------- Explore ---------- */

export interface ExploreFilter { target: number | null; view: View | 'any'; quality: string; motion: string }

export function distance(s: Study, target: number): number {
  if (s.ef.type === 'exact') return Math.abs(s.ef.value - target);
  if (s.ef.type === 'range') return target < s.ef.low ? s.ef.low - target : target > s.ef.high ? target - s.ef.high : 0;
  return Infinity;
}
const sortKey = (s: Study) => s.ef.type === 'exact' ? s.ef.value : s.ef.type === 'range' ? (s.ef.low + s.ef.high) / 2 : 1000;

export function explore(studies: readonly Study[], f: ExploreFilter): Study[] {
  const clipOk = (c: Clip) => (f.view === 'any' || c.view === f.view) && (f.quality === 'any' || c.quality === f.quality);
  const motionOk = (s: Study) => f.motion === 'any' || s.globalFunction === f.motion ||
    s.clips.some(c => clipOk(c) && c.regional?.visibility === 'visible' && Object.values(c.regional.segments).includes(f.motion as never));
  return studies.filter(s => s.clips.some(clipOk) && motionOk(s))
    .sort((a, b) => (f.target === null ? sortKey(a) - sortKey(b) : distance(a, f.target) - distance(b, f.target)) || a.id.localeCompare(b.id));
}

/* ---------- Regional practice ---------- */

/** One clip per study, so a second view cannot give away the first. */
export function regionalPool(index: CaseIndex, view: View | 'any', random: () => number = secureRandom): { study: Study; clip: Clip }[] {
  return shuffle(index.studies.flatMap(study => {
    const clips = study.clips.filter(c => c.regional && c.regional.visibility !== 'not_assessable' && (view === 'any' || c.view === view));
    return clips.length ? [{ study, clip: clips[Math.floor(random() * clips.length)]! }] : [];
  }), random);
}

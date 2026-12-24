/** Settings and history, kept on this device only. */
import type { ReferenceEF } from '../shared/model.ts';
import { gradeEF, isWithin, type EFResponse, type RegionalResponse, type Tolerance } from '../shared/scoring.ts';
import { isView, type View } from '../shared/views.ts';
import type { Practice, Round } from './round.ts';

export interface Settings {
  tolerance: Tolerance; step: 1 | 5; input: 'slider' | 'buttons';
  practice: Practice; singleView: View | 'any'; length: 5 | 10 | 20 | 'all'; source: 'all' | 'new' | 'missed';
  includeRanges: boolean;
  /** Which kinds of case to show. null means the learner has not chosen yet. */
  actual: boolean; simulated: boolean | null; offPacks: string[];
}
export const DEFAULTS: Settings = { tolerance: 10, step: 5, input: 'slider', practice: 'multi', singleView: 'any', length: 5, source: 'all', includeRanges: false, actual: true, simulated: null, offPacks: [] };

/** The reference is stored with the attempt, so a later correction cannot rewrite past results. */
export interface EFAttempt {
  id: string; at: string; roundId: string; practice: Practice;
  studyId: string; studyVersion: string; contentVersion: string;
  reference: ReferenceEF; response: EFResponse;
  /** Set for simulated loops, which are always tallied apart from recordings. */
  sim?: true;
}
export interface RegionalAttempt {
  id: string; at: string; studyId: string; clipId: string; studyVersion: string; contentVersion: string;
  response: RegionalResponse;
  visibilityCorrect: boolean | null; graded: number; located: number; motionCorrect: number; falsePositives: number;
  sim?: true;
}
interface History { version: 1; ef: EFAttempt[]; regional: RegionalAttempt[] }

const K = { settings: 'ef.settings.v1', history: 'ef.history.v1', round: 'ef.round.v1' };
export type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class Store {
  /** Set when the last write failed, for example because storage is full. */
  error = '';
  private kv: KV;
  constructor(kv: KV) { this.kv = kv; }

  private read(key: string): unknown {
    try { const t = this.kv.getItem(key); return t ? JSON.parse(t) : null; }
    catch {
      // Keep unreadable data for recovery instead of overwriting it.
      try { const t = this.kv.getItem(key); if (t) this.kv.setItem(`${key}.damaged`, t); } catch { /* nothing more can be done */ }
      return null;
    }
  }
  private write(key: string, value: unknown): boolean {
    try { this.kv.setItem(key, JSON.stringify(value)); this.error = ''; return true; }
    catch { this.error = 'Your progress could not be saved because this device is low on storage. Free some space, then export your history from Progress.'; return false; }
  }

  settings(): Settings {
    const s = { ...DEFAULTS, ...(this.read(K.settings) as Partial<Settings> | null) };
    const pick = <T,>(v: T, ok: readonly T[], d: T) => ok.includes(v) ? v : d;
    return {
      tolerance: pick(s.tolerance, [5, 10], 10), step: pick(s.step, [1, 5], 5), input: pick(s.input, ['slider', 'buttons'], 'slider'),
      practice: pick(s.practice, ['single', 'multi'], 'multi'), singleView: isView(s.singleView) ? s.singleView : 'any',
      length: pick(s.length, [5, 10, 20, 'all'], 5), source: pick(s.source, ['all', 'new', 'missed'], 'all'), includeRanges: s.includeRanges === true,
      actual: s.actual !== false, simulated: typeof s.simulated === 'boolean' ? s.simulated : null, offPacks: Array.isArray(s.offPacks) ? s.offPacks.filter(x => typeof x === 'string') : [],
    };
  }
  saveSettings(s: Settings) { this.write(K.settings, s); }

  history(): History {
    const h = this.read(K.history) as Partial<History> | null;
    return { version: 1, ef: Array.isArray(h?.ef) ? h.ef : [], regional: Array.isArray(h?.regional) ? h.regional : [] };
  }
  /** Reads before writing, so a second open tab does not lose attempts. One attempt per study per round. */
  addEF(a: EFAttempt) { const h = this.history(); if (!h.ef.some(x => x.roundId === a.roundId && x.studyId === a.studyId)) { h.ef.push(a); this.write(K.history, h); } }
  addRegional(a: RegionalAttempt) { const h = this.history(); h.regional.push(a); this.write(K.history, h); }

  round(): Round | null {
    const r = this.read(K.round) as Round | null;
    return r && Array.isArray(r.items) && typeof r.position === 'number' ? r : null;
  }
  saveRound(r: Round | null) { if (r) this.write(K.round, r); else this.kv.removeItem(K.round); }
  reset() { for (const k of Object.values(K)) { if (k !== K.settings) this.kv.removeItem(k); this.kv.removeItem(`${k}.damaged`); } this.error = ''; }
}

/* ---------- Statistics ---------- */

export interface Summary {
  attempts: number; scored: number; within5: number; within10: number;
  meanAbsError: number | null; bias: number | null; over: number; under: number;
  cannotAssess: number; unscored: number;
}
export function summarize(list: readonly EFAttempt[]): Summary {
  const s: Summary = { attempts: list.length, scored: 0, within5: 0, within10: 0, meanAbsError: null, bias: null, over: 0, under: 0, cannotAssess: 0, unscored: 0 };
  let abs = 0, signed = 0;
  for (const a of list) {
    const r = gradeEF(a.response, a.reference);
    if (r.kind === 'cannot_assess') { s.cannotAssess++; continue; }
    if (r.kind !== 'scored') { s.unscored++; continue; }
    s.scored++; abs += r.absError; signed += r.error;
    if (isWithin(r.absError, 5)) s.within5++;
    if (isWithin(r.absError, 10)) s.within10++;
    if (r.direction === 'over') s.over++; else if (r.direction === 'under') s.under++;
  }
  if (s.scored) { s.meanAbsError = abs / s.scored; s.bias = signed / s.scored; }
  return s;
}

/** Studies whose most recent scored attempt was outside the tolerance. */
export function missedStudies(list: readonly EFAttempt[], tolerance: Tolerance): Set<string> {
  const last = new Map<string, boolean>();
  for (const a of list) {
    const r = gradeEF(a.response, a.reference);
    if (r.kind === 'scored') last.set(a.studyId, !isWithin(r.absError, tolerance));
  }
  return new Set([...last].filter(([, missed]) => missed).map(([id]) => id));
}

export function exportCSV(list: readonly EFAttempt[]): string {
  const rows = list.map(a => {
    const r = gradeEF(a.response, a.reference), ref = a.reference;
    return [a.at, a.sim ? 'simulated' : 'actual', a.practice, a.studyId, a.studyVersion, a.contentVersion, a.response.kind, a.response.kind === 'estimate' ? a.response.value : '',
      ref.type, ref.type === 'exact' ? ref.value : '', ref.type === 'range' ? ref.low : '', ref.type === 'range' ? ref.high : '', r.kind === 'scored' ? r.error : ''].join(',');
  });
  return ['time_utc,case_type,practice,study_id,study_version,content_version,response,estimate,reference_type,reference_ef,reference_low,reference_high,error_points', ...rows].join('\r\n') + '\r\n';
}

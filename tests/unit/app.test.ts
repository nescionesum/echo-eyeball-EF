import { describe, expect, it } from 'vitest';
import { validateIndex, type CaseIndex, type Clip, type ReferenceEF, type Study } from '../../src/shared/model.ts';
import type { View } from '../../src/shared/views.ts';
import { buildRound, eligible, explore, reconcile, regionalPool } from '../../src/app/round.ts';
import { DEFAULTS, exportCSV, missedStudies, Store, summarize, type EFAttempt, type KV, type Settings } from '../../src/app/store.ts';

const clip = (study: string, view: View, n = 1, extra: Partial<Clip> = {}): Clip => ({ id: `${study}_${view}_0${n}`, view, src: `media/${'a'.repeat(24)}.mp4`, poster: `poster/${'a'.repeat(24)}.jpg`, bytes: 1, width: 4, height: 3, duration: 1, frames: 30, frameStep: 1 / 30, quality: 'good', ...extra });
const study = (id: string, ef: ReferenceEF, clips: Clip[]): Study => ({ id, version: 'v1', ef, method: 'unknown', sourceType: 'other', globalFunction: 'unknown', clips });
const exact = (value: number) => ({ type: 'exact', value }) as const;
const index: CaseIndex = {
  schemaVersion: 1, contentVersion: 'v-1', kind: 'release', channel: 'web+android', createdAt: '2026-01-01',
  studies: [
    study('AAA1', exact(52), [clip('AAA1', 'A4C'), clip('AAA1', 'A4C', 2), clip('AAA1', 'PLAX')]),
    study('BBB2', exact(25), [clip('BBB2', 'PLAX')]),
    study('CCC3', { type: 'range', low: 50, high: 55 }, [clip('CCC3', 'A4C'), clip('CCC3', 'A2C')]),
    study('DDD4', { type: 'unknown' }, [clip('DDD4', 'A4C'), clip('DDD4', 'PSAX')]),
  ],
};
const none = { attempted: new Set<string>(), missed: new Set<string>() };
const S = (x: Partial<Settings>): Settings => ({ ...DEFAULTS, length: 'all', ...x });
const ids = (l: { id: string }[]) => l.map(s => s.id).sort();
const memory = (limit = Infinity): KV & { data: Map<string, string> } => { const data = new Map<string, string>(); return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { if (v.length > limit) throw new DOMException('full', 'QuotaExceededError'); data.set(k, v); }, removeItem: k => void data.delete(k) }; };
let n = 0;
const attempt = (studyId: string, est: number | null, ref: ReferenceEF, x: Partial<EFAttempt> = {}): EFAttempt => ({ id: String(++n), at: '2026-01-01T00:00:00Z', roundId: `r${n}`, practice: 'multi', studyId, studyVersion: 'v1', contentVersion: 'v-1', reference: ref, response: est === null ? { kind: 'cannot_assess' } : { kind: 'estimate', value: est }, ...x });

describe('rounds', () => {
  it('leaves out ranges by default, unknowns always, and one-view studies from multiview practice', () => {
    expect(ids(eligible(index, S({ practice: 'multi' })))).toEqual(['AAA1']);
    expect(ids(eligible(index, S({ practice: 'multi', includeRanges: true })))).toEqual(['AAA1', 'CCC3']);
    expect(ids(eligible(index, S({ practice: 'single' })))).toEqual(['AAA1', 'BBB2']);
    expect(ids(eligible(index, S({ practice: 'single', singleView: 'A4C' })))).toEqual(['AAA1']);
  });
  it('uses each study once and shows one view in single-view practice', () => {
    for (let i = 0; i < 30; i++) {
      const r = buildRound(index, S({ practice: 'single' }), none)!;
      expect(new Set(r.items.map(x => x.studyId)).size).toBe(r.items.length);
      for (const it of r.items) expect(new Set(it.clipIds.map(c => c.split('_')[1])).size).toBe(1);
    }
    expect(buildRound(index, S({ practice: 'multi' }), none)!.items[0]!.clipIds).toHaveLength(3);
  });
  it('filters by history and returns nothing when nothing fits', () => {
    expect(buildRound(index, S({ practice: 'single', source: 'new' }), { ...none, attempted: new Set(['AAA1']) })!.items.map(x => x.studyId)).toEqual(['BBB2']);
    expect(buildRound(index, S({ source: 'missed' }), none)).toBeNull();
  });
  it('drops withdrawn cases from a saved round without losing the place', () => {
    const r = { ...buildRound(index, S({ practice: 'single' }), none)!, items: [{ studyId: 'GONE', clipIds: ['x'] }, { studyId: 'AAA1', clipIds: ['AAA1_A4C_01'] }, { studyId: 'BBB2', clipIds: ['BBB2_PLAX_01'] }], position: 1 };
    const k = reconcile(r, index)!;
    expect(k.items.map(i => i.studyId)).toEqual(['AAA1', 'BBB2']); expect(k.position).toBe(0);
    expect(reconcile(r, { ...index, kind: 'fixture' })).toBeNull();
  });
});

describe('explore', () => {
  it('finds the nearest real case and never invents one', () => {
    const f = { target: 30, view: 'any', quality: 'any', motion: 'any' } as const;
    expect(explore(index.studies, f)[0]!.id).toBe('BBB2');
    expect(explore(index.studies, { ...f, target: 54 })[0]!.id).toBe('CCC3');
    expect(explore(index.studies, { ...f, target: 0 }).at(-1)!.id).toBe('DDD4');
    expect(explore(index.studies, { ...f, view: 'PSAX-MID' })).toEqual([]);
  });
});

describe('regional pool', () => {
  it('uses reviewed clips only, one per study', () => {
    const regional = { visibility: 'visible', segments: { apex: 'akinesis' }, frames: [] } as const;
    const i = { ...index, studies: [study('AAA1', exact(40), [clip('AAA1', 'A4C', 1, { regional: { ...regional, frames: [] } }), clip('AAA1', 'A4C', 2, { regional: { ...regional, frames: [] } }), clip('AAA1', 'PLAX')]), study('BBB2', exact(60), [clip('BBB2', 'A4C')]), study('CCC3', exact(50), [clip('CCC3', 'A4C', 1, { regional: { visibility: 'not_assessable', segments: {}, frames: [] } })])] };
    expect(regionalPool(i, 'any').map(x => x.study.id)).toEqual(['AAA1']);
  });
});

describe('history', () => {
  it('summarizes both tolerances, error and tendency', () => {
    const s = summarize([attempt('A', 47, exact(52)), attempt('B', 62, exact(52)), attempt('C', 30, exact(52)), attempt('D', null, exact(52)), attempt('E', 50, { type: 'range', low: 50, high: 55 })]);
    expect(s).toMatchObject({ scored: 3, within5: 1, within10: 2, cannotAssess: 1, unscored: 1, over: 1, under: 2 });
    expect(s.meanAbsError).toBeCloseTo(37 / 3); expect(s.bias).toBeCloseTo(-17 / 3);
  });
  it('keeps past results when a reference is corrected', () => {
    const kv = memory(), store = new Store(kv);
    store.addEF(attempt('AAA1', 50, exact(52)));
    const before = summarize(store.history().ef);
    const corrected: CaseIndex = { ...index, contentVersion: 'v-2', studies: [{ ...index.studies[0]!, version: 'v2', ef: exact(30) }] };
    expect(validateIndex(corrected)).toEqual([]);
    expect(summarize(new Store(kv).history().ef)).toEqual(before);
    expect(new Store(kv).history().ef[0]).toMatchObject({ studyVersion: 'v1', reference: exact(52) });
  });
  it('allows one attempt per study per round', () => {
    const store = new Store(memory()); const a = attempt('AAA1', 50, exact(52));
    store.addEF(a); store.addEF({ ...a, id: 'again', response: { kind: 'estimate', value: 52 } });
    expect(store.history().ef).toHaveLength(1);
  });
  it('repeats a case only until it is answered within tolerance', () => {
    const list = [attempt('A', 20, exact(52)), attempt('B', 45, exact(52)), attempt('A', 50, exact(52)), attempt('C', null, exact(52))];
    expect([...missedStudies(list, 5)]).toEqual(['B']); expect([...missedStudies(list, 10)]).toEqual([]);
  });
  it('reports a full device instead of failing silently', () => {
    const store = new Store(memory(50)); store.addEF(attempt('A', 50, exact(52)));
    expect(store.error).toContain('low on storage');
  });
  it('recovers from damaged data and keeps a copy', () => {
    const kv = memory(); kv.data.set('ef.history.v1', '{broken'); const store = new Store(kv);
    expect(store.history().ef).toEqual([]); expect(kv.data.get('ef.history.v1.damaged')).toBe('{broken');
    kv.data.set('ef.settings.v1', '{"tolerance":99,"step":5,"singleView":"XYZ"}'); expect(store.settings()).toMatchObject({ tolerance: 10, singleView: 'any' });
  });
  it('resets history but keeps settings', () => {
    const kv = memory(), store = new Store(kv); store.saveSettings({ ...DEFAULTS, tolerance: 5 }); store.addEF(attempt('A', 50, exact(52))); store.reset();
    expect(store.history().ef).toEqual([]); expect(store.settings().tolerance).toBe(5);
  });
  it('exports without rounding or patient fields', () => expect(exportCSV([attempt('A', 50, exact(52.5))])).toContain(',estimate,50,exact,52.5,,,-2.5'));
});

import { describe, expect, it } from 'vitest';
import { gradeEF, gradeRegional, isWithin, snap } from '../../src/shared/scoring.ts';

const est = (value: number) => ({ kind: 'estimate', value }) as const;
const exact = (value: number) => ({ type: 'exact', value }) as const;
const within = (v: number, ref: number, tol: number) => { const r = gradeEF(est(v), exact(ref)); return r.kind === 'scored' && isWithin(r.absError, tol); };

describe('EF scoring', () => {
  it('includes both ends of each tolerance for a 52% reference', () => {
    expect([46, 47, 57, 58].map(v => within(v, 52, 5))).toEqual([false, true, true, false]);
    expect([41, 42, 62, 63].map(v => within(v, 52, 10))).toEqual([false, true, true, false]);
  });
  it('does not lose boundary answers to floating point', () => {
    expect(within(57.3, 52.3, 5)).toBe(true);
    expect(within(47.1, 52.1, 5)).toBe(true);
    expect(within(58, 52.9, 5)).toBe(false);
  });
  it('never rounds the reference to the input step', () => {
    expect(gradeEF(est(50), exact(52))).toEqual({ kind: 'scored', error: -2, absError: 2, direction: 'under' });
    expect(gradeEF(est(55), exact(52.5))).toMatchObject({ error: 2.5, direction: 'over' });
  });
  it('keeps ranges and unknowns out of exact scoring', () => {
    const range = { type: 'range', low: 50, high: 55 } as const;
    expect([49, 50, 55, 56].map(v => gradeEF(est(v), range))).toEqual(['below', 'inside', 'inside', 'above'].map(position => ({ kind: 'range', position })));
    expect(gradeEF(est(50), { type: 'unknown' })).toEqual({ kind: 'no_reference' });
  });
  it('tracks cannot assess separately', () => expect(gradeEF({ kind: 'cannot_assess' }, exact(20))).toEqual({ kind: 'cannot_assess' }));
  it('snaps input to the step within 0 to 100', () => {
    expect([snap(52, 5), snap(53, 5), snap(52, 1), snap(-4, 5), snap(180, 1)]).toEqual([50, 55, 52, 0, 100]);
  });
});

describe('regional scoring', () => {
  const truth = { visibility: 'visible', segments: { mid_inferoseptal: 'hypokinesis', apical_septal: 'akinesis', basal_inferoseptal: 'normal' } } as const;
  it('grades several segments by location and motion', () => {
    const r = gradeRegional({ kind: 'abnormal', segments: { mid_inferoseptal: 'hypokinesis', apical_septal: 'dyskinesis' } }, truth);
    expect(r).toMatchObject({ visibilityCorrect: true, graded: 2, located: 2, motionCorrect: 1, falsePositives: 0 });
  });
  it('never treats an unreviewed segment as normal', () => {
    const r = gradeRegional({ kind: 'abnormal', segments: { apex: 'akinesis' } }, truth);
    expect(r.falsePositives).toBe(0);
    expect(r.segments.find(s => s.segment === 'apex')?.outcome).toBe('not_reviewed');
  });
  it('reports a reviewed normal segment marked abnormal', () => {
    expect(gradeRegional({ kind: 'abnormal', segments: { basal_inferoseptal: 'akinesis' } }, truth)).toMatchObject({ falsePositives: 1, located: 0, graded: 2 });
  });
  it('does not grade segments the learner could not assess', () => {
    expect(gradeRegional({ kind: 'abnormal', segments: { mid_inferoseptal: 'hypokinesis', apical_septal: 'not_assessable' } }, truth)).toMatchObject({ graded: 1, located: 1 });
    expect(gradeRegional({ kind: 'not_assessable' }, truth).visibilityCorrect).toBeNull();
  });
  it('separates global dysfunction from a regional finding', () => {
    const global = { visibility: 'global_only', segments: { apex: 'hypokinesis' } } as const;
    expect(gradeRegional({ kind: 'none' }, global)).toMatchObject({ visibilityCorrect: true, graded: 0 });
    expect(gradeRegional({ kind: 'abnormal', segments: { apex: 'hypokinesis' } }, global)).toMatchObject({ visibilityCorrect: false, falsePositives: 0 });
  });
});

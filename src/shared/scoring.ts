import type { ReferenceEF } from './model.ts';
import type { AbnormalMotion, Motion, Segment } from './views.ts';

/** Tolerances are educational choices, not clinical accuracy standards. */
export const TOLERANCES = [10, 5] as const;
export type Tolerance = (typeof TOLERANCES)[number];

export type EFResponse = { kind: 'estimate'; value: number } | { kind: 'cannot_assess' };

export type EFResult =
  | { kind: 'scored'; error: number; absError: number; direction: 'over' | 'under' | 'exact' }
  | { kind: 'range'; position: 'below' | 'inside' | 'above' }
  | { kind: 'no_reference' }
  | { kind: 'cannot_assess' };

/** Rounds only to remove floating-point noise. The reference is never rounded to the input step. */
const clean = (n: number) => Math.round(n * 1000) / 1000;

export function gradeEF(response: EFResponse, ref: ReferenceEF): EFResult {
  if (response.kind === 'cannot_assess') return { kind: 'cannot_assess' };
  if (ref.type === 'unknown') return { kind: 'no_reference' };
  const v = response.value;
  if (ref.type === 'range') return { kind: 'range', position: v < ref.low ? 'below' : v > ref.high ? 'above' : 'inside' };
  const error = clean(v - ref.value);
  return { kind: 'scored', error, absError: Math.abs(error), direction: error > 0 ? 'over' : error < 0 ? 'under' : 'exact' };
}

/** Inclusive at both ends. */
export const isWithin = (absError: number, tolerance: number) => absError <= tolerance;

export function snap(value: number, step: 1 | 5): number {
  return Math.min(100, Math.max(0, Math.round(value / step) * step));
}

/* ---------- Regional wall motion ---------- */

export type SegmentAnswer = AbnormalMotion | 'not_assessable';
export type RegionalResponse =
  | { kind: 'not_assessable' }
  | { kind: 'none' }
  | { kind: 'abnormal'; segments: Partial<Record<Segment, SegmentAnswer>> };

export interface RegionalTruth {
  visibility: 'visible' | 'not_visible' | 'reviewed_normal' | 'global_only';
  segments: Partial<Record<Segment, Motion>>;
}

export type SegmentOutcome =
  | 'correct' | 'wrong_motion' | 'missed' | 'reviewed_normal' | 'global_pattern' | 'not_reviewed' | 'learner_not_assessable';

export interface RegionalResult {
  /** null when the learner chose "Not assessable". */
  visibilityCorrect: boolean | null;
  segments: { segment: Segment; outcome: SegmentOutcome; answer?: SegmentAnswer; reference?: Motion }[];
  /** Counts over reference segments that are abnormal and that the learner did not mark "Not assessable". */
  located: number;
  motionCorrect: number;
  graded: number;
  /** Segments the learner marked abnormal that a reviewer read as normal. */
  falsePositives: number;
}

export function gradeRegional(response: RegionalResponse, truth: RegionalTruth): RegionalResult {
  const abnormalPresent = truth.visibility === 'visible';
  if (response.kind === 'not_assessable') return { visibilityCorrect: null, segments: [], located: 0, motionCorrect: 0, graded: 0, falsePositives: 0 };
  const result: RegionalResult = {
    visibilityCorrect: (response.kind === 'abnormal') === abnormalPresent,
    segments: [], located: 0, motionCorrect: 0, graded: 0, falsePositives: 0,
  };
  const answers = response.kind === 'abnormal' ? response.segments : {};
  const all = new Set([...Object.keys(truth.segments), ...Object.keys(answers)] as Segment[]);
  for (const segment of all) {
    const reference = truth.segments[segment];
    const answer = answers[segment];
    let outcome: SegmentOutcome | null = null;
    if (reference === undefined) outcome = 'not_reviewed';
    else if (answer === 'not_assessable') outcome = 'learner_not_assessable';
    else if (!abnormalPresent && reference !== 'normal') { if (answer) outcome = 'global_pattern'; }
    else if (reference === 'normal') { if (answer) { outcome = 'reviewed_normal'; result.falsePositives++; } }
    else {
      result.graded++;
      if (!answer) outcome = 'missed';
      else { result.located++; if (answer === reference) { result.motionCorrect++; outcome = 'correct'; } else outcome = 'wrong_motion'; }
    }
    if (outcome) result.segments.push({ segment, outcome, ...(answer && { answer }), ...(reference && { reference }) });
  }
  return result;
}

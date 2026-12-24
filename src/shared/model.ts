/** The shared case model: what the import tool writes and the app reads. */
import { isMotion, isSegment, isView, VIEW_SEGMENTS, type Motion, type Segment, type View } from './views.ts';

export const SCHEMA_VERSION = 1;

/** EF exactly as the source study reported it. Ranges stay ranges and unknowns stay unknown. */
export type ReferenceEF =
  | { type: 'exact'; value: number }
  | { type: 'range'; low: number; high: number }
  | { type: 'unknown' };

export const EF_METHODS = {
  biplane_simpson: 'Biplane Simpson (method of disks)',
  contrast_biplane: 'Contrast-enhanced biplane Simpson',
  three_d: '3D echocardiography',
  visual: 'Visual estimate',
  linear: 'Linear method (such as Teichholz)',
  cmr: 'Cardiac MRI',
  other: 'Other method',
  unknown: 'Method not known',
} as const;
export type EFMethod = keyof typeof EF_METHODS;

export const SOURCE_TYPES = {
  institutional: 'Institutional teaching file',
  open_license: 'Published under an open license',
  volunteer: 'Consented volunteer study',
  other: 'Other source',
  unknown: 'Source type not recorded',
  test_fixture: 'Nonclinical test fixture',
  pack: 'Case pack added on this device',
  simulated: 'Simulated loop, not a patient',
} as const;
export type SourceType = keyof typeof SOURCE_TYPES;

export const GLOBAL_FUNCTION = {
  normal: 'Normal global function',
  global_dysfunction: 'Global dysfunction',
  regional: 'Regional abnormality',
  global_and_regional: 'Global dysfunction with regional variation',
  unknown: 'Wall motion summary not recorded',
} as const;
export type GlobalFunction = keyof typeof GLOBAL_FUNCTION;

export const QUALITIES = { good: 'Good', fair: 'Fair', poor: 'Poor', unknown: 'Not rated' } as const;
export type Quality = keyof typeof QUALITIES;

/**
 * What a reviewer concluded about regional abnormality in one clip.
 * `not_visible` means the study has a finding that this clip does not show.
 */
export const REGIONAL_VISIBILITY = {
  visible: 'Regional abnormality visible in this clip',
  not_visible: 'Study has a regional abnormality that this clip does not show',
  reviewed_normal: 'Reviewed as normal in this clip',
  global_only: 'Global dysfunction without a regional abnormality',
  not_assessable: 'Regional motion cannot be assessed in this clip',
  unknown: 'Not reviewed',
} as const;
export type RegionalVisibility = keyof typeof REGIONAL_VISIBILITY;

export interface TeachingFrame { src: string; caption: string }

export interface Clip {
  id: string;
  view: View;
  src: string;
  poster: string;
  bytes: number;
  width: number;
  height: number;
  duration: number;
  frames: number;
  /** Seconds between frames on average. Used for frame stepping only. */
  frameStep: number;
  quality: Quality;
  /** Present only when a reviewer approved the markers. Times are the midpoint of the marked frame. */
  phases?: { ed?: number; es?: number };
  /** Present only when a reviewer approved the regional labels. */
  regional?: {
    visibility: Exclude<RegionalVisibility, 'unknown'>;
    /** Only reviewed segments appear here. A missing segment was not reviewed. */
    segments: Partial<Record<Segment, Motion>>;
    explanation?: string;
    frames: TeachingFrame[];
  };
  /** Drawn by the app instead of played from a file. */
  sim?: { view: 'A4C' | 'PSAX'; ef: number; pattern: SimPattern };
}
export type SimPattern = 'uniform' | 'apical_akinesis' | 'apical_dyskinesis' | 'septal_hypokinesis' | 'lateral_hypokinesis';

export const VALVES = { aortic: 'Aortic', mitral: 'Mitral', tricuspid: 'Tricuspid', pulmonic: 'Pulmonic' } as const;
export const LESIONS = { stenosis: 'stenosis', regurgitation: 'regurgitation' } as const;
export const SEVERITIES = ['none', 'trace', 'mild', 'moderate', 'severe'] as const;
export interface ValveFinding { valve: keyof typeof VALVES; lesion: keyof typeof LESIONS; severity: (typeof SEVERITIES)[number] }

export interface Study {
  id: string;
  /** Changes when the reference, labels, teaching text or media change. */
  version: string;
  ef: ReferenceEF;
  method: EFMethod;
  sourceType: SourceType;
  globalFunction: GlobalFunction;
  pearl?: string;
  pearlSource?: string;
  attribution?: string;
  title?: string;
  findings?: string;
  valves?: ValveFinding[];
  clips: Clip[];
}

export interface CaseIndex {
  schemaVersion: number;
  contentVersion: string;
  /** Fixture packs are never scored and never pass the release check. */
  kind: 'release' | 'fixture';
  channel: Channel;
  createdAt: string;
  studies: Study[];
}

export type Channel = 'web+android' | 'web' | 'android';

export interface Asset { path: string; bytes: number; sha256: string }
export interface PackManifest {
  schemaVersion: number;
  contentVersion: string;
  kind: CaseIndex['kind'];
  totalBytes: number;
  assets: Asset[];
}

export const isSim = (s: Study) => s.sourceType === 'simulated';
export const isFixture = (s: Study) => s.sourceType === 'test_fixture';

export function viewsOf(clips: readonly Clip[]): View[] {
  return [...new Set(clips.map(c => c.view))];
}

export function formatEF(ef: ReferenceEF): string {
  if (ef.type === 'exact') return `${ef.value}%`;
  if (ef.type === 'range') return `${ef.low}–${ef.high}%`;
  return 'Unknown';
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const pct = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 100;
const has = (o: object, k: unknown) => typeof k === 'string' && Object.hasOwn(o, k);
/** Media names are content hashes, so a path can never carry an answer. */
export const OPAQUE_PATH = /^(media|poster|frame)\/[0-9a-f]{24}\.(mp4|jpg|png)$/;

/** Structural check used by the compiler before writing and by the app after loading. Returns problems found. */
export function validateIndex(input: unknown): string[] {
  const out: string[] = [];
  if (!isObj(input)) return ['The case index is not an object.'];
  if (input.schemaVersion !== SCHEMA_VERSION) return [`Case index schema ${String(input.schemaVersion)} is not supported by this app (needs ${SCHEMA_VERSION}).`];
  if (typeof input.contentVersion !== 'string' || !input.contentVersion) out.push('Missing content version.');
  if (input.kind !== 'release' && input.kind !== 'fixture') out.push('Unknown pack kind.');
  if (!Array.isArray(input.studies)) return [...out, 'Missing study list.'];
  const ids = new Set<string>();
  const clipIds = new Set<string>();
  for (const s of input.studies as unknown[]) {
    if (!isObj(s) || typeof s.id !== 'string') { out.push('A study has no ID.'); continue; }
    const at = `Study ${s.id}`;
    if (ids.has(s.id)) out.push(`${at}: duplicate study ID.`);
    ids.add(s.id);
    if (typeof s.version !== 'string' || !s.version) out.push(`${at}: missing version.`);
    const ef = s.ef;
    const efOk = isObj(ef) && (
      (ef.type === 'exact' && pct(ef.value)) ||
      (ef.type === 'range' && pct(ef.low) && pct(ef.high) && ef.low < ef.high) ||
      ef.type === 'unknown');
    if (!efOk) out.push(`${at}: invalid EF.`);
    if (!has(EF_METHODS, s.method)) out.push(`${at}: invalid method.`);
    if (!has(SOURCE_TYPES, s.sourceType)) out.push(`${at}: invalid source type.`);
    if (s.sourceType === 'pack' || s.sourceType === 'simulated') out.push(`${at}: this source type cannot be bundled.`);
    if (!has(GLOBAL_FUNCTION, s.globalFunction)) out.push(`${at}: invalid wall motion summary.`);
    if ((input.kind === 'fixture') !== (s.sourceType === 'test_fixture')) out.push(`${at}: fixtures and clinical cases cannot share a pack.`);
    if (!Array.isArray(s.clips) || !s.clips.length) { out.push(`${at}: no clips.`); continue; }
    for (const c of s.clips as unknown[]) {
      if (!isObj(c) || typeof c.id !== 'string') { out.push(`${at}: a clip has no ID.`); continue; }
      const cat = `Clip ${c.id}`;
      if (clipIds.has(c.id)) out.push(`${cat}: duplicate clip ID.`);
      clipIds.add(c.id);
      if (typeof c.view !== 'string' || !isView(c.view)) { out.push(`${cat}: invalid view.`); continue; }
      if (typeof c.src !== 'string' || !OPAQUE_PATH.test(c.src) || typeof c.poster !== 'string' || !OPAQUE_PATH.test(c.poster)) out.push(`${cat}: media path is not opaque.`);
      if (!has(QUALITIES, c.quality)) out.push(`${cat}: invalid quality.`);
      if (typeof c.duration !== 'number' || !(c.duration > 0)) out.push(`${cat}: invalid duration.`);
      if (c.phases !== undefined) {
        const p = c.phases;
        if (!isObj(p) || [p.ed, p.es].some(t => t !== undefined && !(typeof t === 'number' && t >= 0 && t <= (c.duration as number)))) out.push(`${cat}: phase marker outside the clip.`);
      }
      if (c.regional !== undefined) {
        const r = c.regional;
        if (!isObj(r) || !has(REGIONAL_VISIBILITY, r.visibility) || !isObj(r.segments) || !Array.isArray(r.frames)) { out.push(`${cat}: invalid regional labels.`); continue; }
        for (const [seg, motion] of Object.entries(r.segments)) {
          if (!isSegment(seg) || typeof motion !== 'string' || !isMotion(motion)) out.push(`${cat}: invalid segment label ${seg}.`);
          else if (!VIEW_SEGMENTS[c.view].includes(seg)) out.push(`${cat}: ${seg} is not a segment of ${c.view}.`);
        }
      }
    }
  }
  return out;
}

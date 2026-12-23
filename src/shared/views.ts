/** View codes, wall segments and motion types. Single source of truth for the app and the import tool. */

export const VIEWS = ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX-BASE', 'PSAX-MID', 'PSAX-APEX', 'PSAX', 'PSAX-AV', 'A5C', 'SUBC', 'OTHER'] as const;
export type View = (typeof VIEWS)[number];

export const VIEW_INFO: Record<View, { name: string; icon: 'apex' | 'long' | 'short'; note: string }> = {
  A4C: { name: 'Apical four-chamber', icon: 'apex', note: 'Inferoseptum and anterolateral wall.' },
  A2C: { name: 'Apical two-chamber', icon: 'apex', note: 'Inferior and anterior walls.' },
  A3C: { name: 'Apical three-chamber (apical long axis)', icon: 'apex', note: 'Inferolateral wall and anteroseptum.' },
  PLAX: { name: 'Parasternal long axis', icon: 'long', note: 'Anteroseptum and inferolateral wall, base to mid.' },
  'PSAX-BASE': { name: 'Parasternal short axis, base', icon: 'short', note: 'Mitral valve level.' },
  'PSAX-MID': { name: 'Parasternal short axis, mid', icon: 'short', note: 'Papillary muscle level.' },
  'PSAX-APEX': { name: 'Parasternal short axis, apex', icon: 'short', note: 'Below the papillary muscles.' },
  PSAX: { name: 'Parasternal short axis, level not specified', icon: 'short', note: 'The source label gave no level. None is assumed.' },
  'PSAX-AV': { name: 'Parasternal short axis, aortic valve', icon: 'short', note: 'Aortic valve level. Shows no LV wall segments.' },
  A5C: { name: 'Apical five-chamber', icon: 'apex', note: 'Four-chamber view tilted to show the LV outflow tract.' },
  SUBC: { name: 'Subcostal', icon: 'apex', note: 'Subcostal view of the heart.' },
  OTHER: { name: 'Other view', icon: 'apex', note: 'The source gave no recognized view.' },
};

export const SEGMENTS = {
  basal_anterior: 'Basal anterior',
  basal_anteroseptal: 'Basal anteroseptal',
  basal_inferoseptal: 'Basal inferoseptal',
  basal_inferior: 'Basal inferior',
  basal_inferolateral: 'Basal inferolateral',
  basal_anterolateral: 'Basal anterolateral',
  mid_anterior: 'Mid anterior',
  mid_anteroseptal: 'Mid anteroseptal',
  mid_inferoseptal: 'Mid inferoseptal',
  mid_inferior: 'Mid inferior',
  mid_inferolateral: 'Mid inferolateral',
  mid_anterolateral: 'Mid anterolateral',
  apical_anterior: 'Apical anterior',
  apical_septal: 'Apical septal',
  apical_inferior: 'Apical inferior',
  apical_lateral: 'Apical lateral',
  apex: 'Apical cap',
} as const;
export type Segment = keyof typeof SEGMENTS;

/**
 * Segments a label may name in each view. PSAX without a level has none, because a level is never guessed.
 */
export const VIEW_SEGMENTS: Record<View, readonly Segment[]> = {
  A4C: ['basal_inferoseptal', 'mid_inferoseptal', 'apical_septal', 'apex', 'apical_lateral', 'mid_anterolateral', 'basal_anterolateral'],
  A2C: ['basal_inferior', 'mid_inferior', 'apical_inferior', 'apex', 'apical_anterior', 'mid_anterior', 'basal_anterior'],
  A3C: ['basal_inferolateral', 'mid_inferolateral', 'apical_lateral', 'apex', 'apical_septal', 'mid_anteroseptal', 'basal_anteroseptal'],
  PLAX: ['basal_anteroseptal', 'mid_anteroseptal', 'basal_inferolateral', 'mid_inferolateral'],
  'PSAX-BASE': ['basal_anterior', 'basal_anteroseptal', 'basal_inferoseptal', 'basal_inferior', 'basal_inferolateral', 'basal_anterolateral'],
  'PSAX-MID': ['mid_anterior', 'mid_anteroseptal', 'mid_inferoseptal', 'mid_inferior', 'mid_inferolateral', 'mid_anterolateral'],
  'PSAX-APEX': ['apical_anterior', 'apical_septal', 'apical_inferior', 'apical_lateral'],
  PSAX: [],
  'PSAX-AV': [],
  A5C: [],
  SUBC: [],
  OTHER: [],
};

export const MOTIONS = ['normal', 'hypokinesis', 'akinesis', 'dyskinesis'] as const;
export type Motion = (typeof MOTIONS)[number];
export const ABNORMAL_MOTIONS = ['hypokinesis', 'akinesis', 'dyskinesis'] as const;
export type AbnormalMotion = (typeof ABNORMAL_MOTIONS)[number];
export const MOTION_INFO: Record<Motion, { label: string; definition: string }> = {
  normal: { label: 'Normal', definition: 'Normal inward motion and systolic thickening.' },
  hypokinesis: { label: 'Hypokinesis', definition: 'Reduced systolic thickening.' },
  akinesis: { label: 'Akinesis', definition: 'Absent or negligible systolic thickening.' },
  dyskinesis: { label: 'Dyskinesis', definition: 'Systolic thinning or stretching.' },
};

export const isView = (v: string): v is View => (VIEWS as readonly string[]).includes(v);
export const isSegment = (v: string): v is Segment => Object.hasOwn(SEGMENTS, v);
export const isMotion = (v: string): v is Motion => (MOTIONS as readonly string[]).includes(v);

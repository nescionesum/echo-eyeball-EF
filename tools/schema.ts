/** Spreadsheet columns. The same definitions drive the template, the validation and the help file. */
import { EF_METHODS, GLOBAL_FUNCTION, QUALITIES, REGIONAL_VISIBILITY, SOURCE_TYPES } from '../src/shared/model.ts';

export interface Column { name: string; initial?: string; allowed?: readonly string[]; help: string }
const keys = (o: object) => Object.keys(o);
const REVIEW = ['pending', 'approved', 'rejected'];
const DEID = ['pending', 'pass', 'fail'];

export const STUDY_COLUMNS: Column[] = [
  { name: 'study_id', help: 'Random ID for one examination. Filled in from the filename.' },
  { name: 'ef_type', allowed: ['exact', 'range', 'unknown'], help: 'Filled in from the filename.' },
  { name: 'ef_value', help: 'Reported EF when ef_type is exact. Number from 0 to 100.' },
  { name: 'ef_low', help: 'Lower reported value when ef_type is range.' },
  { name: 'ef_high', help: 'Upper reported value when ef_type is range.' },
  { name: 'ef_conflict_resolution', allowed: ['', 'use_spreadsheet'], help: 'Leave blank. Enter use_spreadsheet only after checking the report, when the EF here is right and a filename is wrong.' },
  { name: 'ef_method', initial: 'unknown', allowed: keys(EF_METHODS), help: 'How the reported EF was obtained.' },
  { name: 'source_type', initial: 'unknown', allowed: keys(SOURCE_TYPES), help: 'Where the study came from. Do not name people or sites.' },
  { name: 'wall_motion_summary', initial: 'unknown', allowed: keys(GLOBAL_FUNCTION), help: 'Study-level summary. Separates global dysfunction from regional findings.' },
  { name: 'clinician_review', initial: 'pending', allowed: REVIEW, help: 'A clinician checked the reference EF and teaching text against the source report.' },
  { name: 'distribution_clearance', initial: 'pending', allowed: ['pending', 'web+android', 'web', 'android', 'rejected'], help: 'Channels this study is cleared for.' },
  { name: 'teaching_pearl', help: 'Optional. Shown only after an answer is submitted.' },
  { name: 'pearl_source', help: 'Optional citation or link for the teaching pearl.' },
  { name: 'attribution', help: 'Credit line required by an open license. Shown only after an answer is submitted.' },
];

export const CLIP_COLUMNS: Column[] = [
  { name: 'study_id', help: 'Filled in from the filename.' },
  { name: 'clip_id', help: 'Filled in from the filename: study, view and clip number.' },
  { name: 'view', help: 'Filled in from the filename.' },
  { name: 'clip_review', initial: 'pending', allowed: REVIEW, help: 'Overall decision for this clip. rejected removes it from the next release.' },
  { name: 'deid_frames', initial: 'pending', allowed: DEID, help: 'Every frame was checked for identifiers and answer clues.' },
  { name: 'deid_overlays', initial: 'pending', allowed: DEID, help: 'Burned-in text and graphics were checked. Printed EF, dates, names and site names must be gone.' },
  { name: 'deid_audio', initial: 'pending', allowed: DEID, help: 'The teaching copy was confirmed to have no audio.' },
  { name: 'deid_metadata', initial: 'pending', allowed: DEID, help: 'The metadata list on the review page was checked.' },
  { name: 'deid_thumbnail', initial: 'pending', allowed: DEID, help: 'The thumbnail and any teaching frames were checked.' },
  { name: 'review_code', help: 'Copy the code from the review page. It ties your review to the exact files you looked at.' },
  { name: 'quality', initial: 'unknown', allowed: keys(QUALITIES), help: 'Image quality.' },
  { name: 'regional_visibility', initial: 'unknown', allowed: keys(REGIONAL_VISIBILITY), help: 'What this clip shows about regional abnormality.' },
  { name: 'segments', help: 'Reviewed segments only, such as mid_inferior:hypokinesis; basal_inferior:normal. ALL:normal marks every segment of this view as reviewed and normal.' },
  { name: 'regional_explanation', help: 'Optional explanation shown after an answer is submitted.' },
  { name: 'regional_review', initial: 'pending', allowed: REVIEW, help: 'Regional labels ship only when approved.' },
  { name: 'ed_frame', help: 'Optional end-diastolic frame number, counting from 1, as shown on the review page.' },
  { name: 'es_frame', help: 'Optional end-systolic frame number, counting from 1.' },
  { name: 'phase_review', initial: 'pending', allowed: REVIEW, help: 'Phase buttons appear only when approved.' },
  { name: 'teaching_frames', help: 'Optional image filenames from the annotations folder, separated by semicolons.' },
  { name: 'teaching_captions', help: 'One caption per teaching frame, separated by semicolons.' },
  { name: 'crop', help: 'Optional area to keep, as x:y:width:height in source pixels.' },
  { name: 'masks', help: 'Optional areas to black out permanently, as x:y:width:height, separated by semicolons.' },
];

export const DEID_COLUMNS = ['deid_frames', 'deid_overlays', 'deid_audio', 'deid_metadata', 'deid_thumbnail'] as const;
export const names = (c: Column[]) => c.map(x => x.name);

export function blankRow(cols: Column[]) {
  return Object.fromEntries(cols.map(c => [c.name, c.initial ?? '']));
}

export function checkAllowed(cols: Column[], row: Record<string, string>): string[] {
  return cols.flatMap(c => {
    if (!c.allowed) return [];
    const v = row[c.name] ?? '';
    if (c.allowed.includes(v) || (v === '' && c.initial !== undefined)) return [];
    return [`Column ${c.name} has "${v}". Allowed: ${c.allowed.map(a => a || '(blank)').join(', ')}.`];
  });
}

export function helpText(): string {
  const block = (title: string, cols: Column[]) =>
    `${title}\n${'='.repeat(title.length)}\n` + cols.map(c => `${c.name}\n  ${c.help}${c.allowed ? `\n  Allowed: ${c.allowed.map(a => a || '(blank)').join(', ')}` : ''}`).join('\n') + '\n';
  return `Do not enter patient details, reviewer names or release paperwork in either spreadsheet.\nExtra columns are kept but never enter the app.\n\n${block('studies.csv', STUDY_COLUMNS)}\n${block('clips.csv', CLIP_COLUMNS)}`;
}

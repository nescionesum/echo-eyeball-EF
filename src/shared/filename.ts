import type { ReferenceEF } from './model.ts';
import { isView, VIEWS, type View } from './views.ts';

export const MEDIA_EXTENSIONS = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', 'wmv', 'mpg', 'mpeg'] as const;
export const PATTERN = '<random-study-ID>_<view>_EF<value-or-range>_<clip-number>.<extension>';

export interface ParsedName { studyId: string; view: View; ef: ReferenceEF; clip: number; clipKey: string; ext: string }
export type ParseResult = { ok: true; value: ParsedName; notes: string[] } | { ok: false; errors: string[] };

/** Reasons a study ID is unsafe: it may identify a person, or a spreadsheet would silently rewrite it. */
export function studyIdProblems(id: string): string[] {
  const out: string[] = [];
  if (!/^[A-Z0-9]{4,12}$/.test(id)) out.push(`Study ID "${id}" must be 4 to 12 letters and digits.`);
  else if (/^\d+$/.test(id)) out.push(`Study ID "${id}" is all digits. It could be a date, accession number or record number. Assign a random ID.`);
  else if (/^[A-Z]+$/.test(id)) out.push(`Study ID "${id}" is all letters. It could be a name or initials. Assign a random ID.`);
  else if (/(19|20)\d{6}|\d{7,}/.test(id)) out.push(`Study ID "${id}" contains a long number that could be a date or record number. Assign a random ID.`);
  else if (/^\d+E\d+$/.test(id)) out.push(`Study ID "${id}" would be changed to a number by spreadsheet software. Assign a different random ID.`);
  else if (/^(\d{1,2})?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\d{1,4}$/.test(id)) out.push(`Study ID "${id}" would be changed to a date by spreadsheet software. Assign a different random ID.`);
  return out;
}

export function parseEF(text: string): ReferenceEF | string {
  if (/^UNK$/i.test(text)) return { type: 'unknown' };
  const m = /^(\d{1,3}(?:\.\d)?)(?:-(\d{1,3}(?:\.\d)?))?$/.exec(text);
  if (!m) return `EF "${text}" is not a number, a range such as 50-55, or UNK.`;
  const low = Number(m[1]);
  if (m[2] === undefined) return low <= 100 ? { type: 'exact', value: low } : `EF ${low} is outside 0 to 100.`;
  const high = Number(m[2]);
  if (low > 100 || high > 100) return `EF range ${text} is outside 0 to 100.`;
  if (low >= high) return `EF range ${text} must run from low to high.`;
  return { type: 'range', low, high };
}

export function parseFilename(name: string): ParseResult {
  const dot = name.lastIndexOf('.');
  if (dot < 1) return { ok: false, errors: ['The file has no extension.'] };
  const ext = name.slice(dot + 1).toLowerCase();
  const stem = name.slice(0, dot);
  const errors: string[] = [];
  const notes: string[] = [];
  if (!(MEDIA_EXTENSIONS as readonly string[]).includes(ext)) {
    errors.push(['dcm', 'dicom', 'ima'].includes(ext)
      ? 'DICOM files are not accepted. They carry patient data. Export a de-identified video first.'
      : `".${ext}" is not a supported video type. Use ${MEDIA_EXTENSIONS.join(', ')}.`);
  }
  const parts = stem.split('_');
  if (parts.length !== 4) {
    return { ok: false, errors: [...errors, `The name has ${parts.length} part${parts.length === 1 ? '' : 's'} separated by "_". Expected 4: ${PATTERN}`] };
  }
  const [rawId, rawView, rawEf, rawClip] = parts as [string, string, string, string];
  const studyId = rawId.toUpperCase();
  const view = rawView.toUpperCase();
  if (rawId !== studyId || rawView !== view) notes.push('Lowercase letters were read as uppercase.');
  errors.push(...studyIdProblems(studyId));
  if (!isView(view)) errors.push(`View "${rawView}" is not recognized. Use ${VIEWS.join(', ')}.`);
  let ef: ReferenceEF | string = 'missing';
  if (!/^EF/i.test(rawEf)) errors.push(`"${rawEf}" should start with EF, such as EF52, EF50-55 or EFUNK.`);
  else { ef = parseEF(rawEf.slice(2)); if (typeof ef === 'string') errors.push(ef); }
  if (!/^\d{1,3}$/.test(rawClip) || Number(rawClip) === 0) errors.push(`Clip number "${rawClip}" must be 01 to 999.`);
  if (errors.length || !isView(view) || typeof ef === 'string') return { ok: false, errors };
  const clip = Number(rawClip);
  return { ok: true, notes, value: { studyId, view, ef, clip, ext, clipKey: `${studyId}_${view}_${String(clip).padStart(2, '0')}` } };
}

export const sameEF = (a: ReferenceEF, b: ReferenceEF) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));
const normal = (e: ReferenceEF) => e.type === 'exact' ? [e.value] : e.type === 'range' ? [e.low, e.high] : [];

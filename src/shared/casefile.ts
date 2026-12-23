/** Reads case.txt and pack.txt, the plain text files inside a case pack ZIP. */
import { parseEF } from './filename.ts';
import { EF_METHODS, LESIONS, SEVERITIES, VALVES, type EFMethod, type GlobalFunction, type Quality, type ReferenceEF, type RegionalVisibility, type ValveFinding } from './model.ts';
import { isView, SEGMENTS, VIEW_SEGMENTS, type Motion, type Segment, type View } from './views.ts';

export interface CaseFile {
  id?: string; title?: string; ef: ReferenceEF; method: EFMethod; globalFunction: GlobalFunction; quality: Quality;
  /** null when the file says nothing about regional wall motion. */
  segments: Partial<Record<Segment, Motion>> | null;
  notVisibleIn: string[]; rwmaNote?: string; valves: ValveFinding[]; findings?: string; teaching?: string; credit?: string;
  views: Record<string, View>;
}
export interface PackFile { id?: string; name?: string; about?: string; test: boolean }
export interface Parsed<T> { value: T; errors: string[]; notes: string[] }

interface Line { n: number; key: string; value: string }
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const LONG = new Set(['teaching', 'findings', 'credit', 'about', 'rwma note']);
const ALIASES: Record<string, string> = {
  lvef: 'ef', 'ejection fraction': 'ef', method: 'ef method', 'lv function': 'function', 'wall motion': 'rwma', valves: 'valve', finding: 'findings', interpretation: 'findings',
  'teaching point': 'teaching', 'teaching points': 'teaching', pearl: 'teaching', note: 'teaching', notes: 'teaching', source: 'credit', 'image quality': 'quality', name: 'pack', 'pack name': 'pack', 'case id': 'id',
  'rwma not seen in': 'rwma not visible in', 'other segments': 'other segments',
};
const CASE_KEYS = new Set(['id', 'title', 'ef', 'ef method', 'function', 'quality', 'rwma', 'other segments', 'rwma not visible in', 'rwma note', 'valve', 'findings', 'teaching', 'credit', 'view']);
const PACK_KEYS = new Set(['pack', 'pack id', 'about', 'test pack']);

function lines(text: string, known: Set<string>, notes: string[]): Line[] {
  const out: Line[] = [];
  text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = /^([^:]{1,40}?)\s*:\s*(.*)$/.exec(line);
    let key = m ? squash(m[1]!) : '';
    key = ALIASES[key] ?? key;
    if (m && known.has(key)) { out.push({ n: i + 1, key, value: m[2]! }); return; }
    const last = out.at(-1);
    if (last && LONG.has(last.key)) { last.value = `${last.value}\n${line}`.trim(); return; }
    notes.push(`Line ${i + 1} was not understood and is ignored: "${line.slice(0, 60)}"`);
  });
  return out.filter(l => l.value !== '');
}

const METHODS: [RegExp, EFMethod][] = [[/contrast/, 'contrast_biplane'], [/biplane|simpson|disk|disc/, 'biplane_simpson'], [/3 ?d|three d/, 'three_d'], [/visual|eyeball|gestalt/, 'visual'], [/teich|linear/, 'linear'], [/mri|cmr/, 'cmr'], [/unknown/, 'unknown']];
const FUNCTIONS: [RegExp, GlobalFunction][] = [[/both|global.*regional|regional.*global/, 'global_and_regional'], [/global|reduced|diffuse/, 'global_dysfunction'], [/regional/, 'regional'], [/^(normal|preserved)/, 'normal'], [/unknown/, 'unknown']];
const MOTION: [RegExp, Motion][] = [[/^hypo/, 'hypokinesis'], [/^akin/, 'akinesis'], [/^dyskin/, 'dyskinesis'], [/^normal|^normokin/, 'normal']];
const find = <T,>(list: [RegExp, T][], text: string) => list.find(([re]) => re.test(squash(text)))?.[1];

/** "mid inferoseptal" names one segment. "apical", "inferior" or "septal" name every matching segment. */
export function segmentsNamed(text: string): Segment[] {
  const all = Object.keys(SEGMENTS) as Segment[];
  const t = squash(text).replace(/\b(segments?|walls?|the)\b/g, '').replace(/posterior/g, 'inferolateral').replace(/\b(antero|infero)\s(septal|septum|lateral)/g, '$1$2').replace(/septum/g, 'septal').replace(/\s+/g, ' ').trim();
  if (t === 'all') return all;
  if (t === 'apex' || t === 'apical') return all.filter(s => s === 'apex' || s.startsWith('apical_'));
  if (t === 'apical cap') return ['apex'];
  const m = /^(?:(basal|base|mid|apical|apex)\s?)?(.*)$/.exec(t)!;
  const level = m[1] === 'base' ? 'basal' : m[1] === 'apex' ? 'apical' : m[1], wall = m[2]!;
  const exact = `${level}_${wall}`;
  if (level && Object.hasOwn(SEGMENTS, exact)) return [exact as Segment];
  return all.filter(s => {
    const [l, w] = s.split('_');
    return w && (!level || l === level) && (!wall || w === wall || ((wall === 'septal' || wall === 'lateral') && w.endsWith(wall)));
  });
}

const VIEW_WORDS: [RegExp, View][] = [
  [/(PSAX|PSSA|PSSAX|SAX|SHORT AXIS).*(AV|AORTIC)(?![A-Z])/, 'PSAX-AV'], [/(PSAX|PSSA|PSSAX|SAX|SHORT AXIS).*(BASE|BASAL|MV|MITRAL)/, 'PSAX-BASE'],
  [/(PSAX|PSSA|PSSAX|SAX|SHORT AXIS).*(MID|PAP|PM(?![A-Z]))/, 'PSAX-MID'], [/(PSAX|PSSA|PSSAX|SAX|SHORT AXIS).*(APEX|APICAL)/, 'PSAX-APEX'],
  [/(?<![A-Z])(PSAX|PSSA|PSSAX|SAX|SHORT AXIS)(?![A-Z])/, 'PSAX'], [/(?<![A-Z0-9])(PLAX|PSLA|PSLAX|PARASTERNAL LONG)(?![A-Z])/, 'PLAX'],
  [/(?<![A-Z0-9])(A5C|AP5C?|5CH?)(?![A-Z])|(APICAL )?(5|FIVE) CHAMBER/, 'A5C'], [/(?<![A-Z])(SUBC|SUBCOSTAL|SUBXIPHOID|SUBX|SC4C)(?![A-Z])/, 'SUBC'],
  [/(?<![A-Z0-9])(A4C|AP4C?|4CH?)(?![A-Z])|(APICAL )?(4|FOUR) CHAMBER/, 'A4C'],
  [/(?<![A-Z0-9])(A2C|AP2C?|2CH?)(?![A-Z])|(APICAL )?(2|TWO) CHAMBER/, 'A2C'], [/(?<![A-Z0-9])(A3C|AP3C?|3CH?|APLAX|ALAX)(?![A-Z])|(APICAL )?(3|THREE) CHAMBER/, 'A3C'],
];
export function viewFrom(text: string): View | null {
  const up = text.trim().toUpperCase();
  if (isView(up)) return up;
  const t = up.replace(/\.[A-Z0-9]{2,4}$/, '').replace(/[^A-Z0-9]+/g, ' ');
  return VIEW_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
}

export function parseCase(text: string): Parsed<CaseFile> {
  const errors: string[] = [], notes: string[] = [];
  const value: CaseFile = { ef: { type: 'unknown' }, method: 'unknown', globalFunction: 'unknown', quality: 'unknown', segments: null, notVisibleIn: [], valves: [], views: {} };
  let others = '', none = false, fn = false;
  const named: Partial<Record<Segment, Motion>> = {};
  const seen = new Set<string>();
  for (const { n, key, value: v } of lines(text, CASE_KEYS, notes)) {
    const bad = (m: string) => errors.push(`Line ${n}: ${m}`);
    if (!['rwma', 'valve', 'view'].includes(key)) { if (seen.has(key)) bad(`"${key}" appears twice.`); seen.add(key); }
    if (key === 'ef') { const e = parseEF(v.replace(/%|\s/g, '').replace(/[–—]|to/g, '-').replace(/^(unknown|none|n\/a)$/i, 'UNK')); if (typeof e === 'string') bad(e); else value.ef = e; }
    else if (key === 'ef method') { const m = find(METHODS, v); if (m) value.method = m; else { value.method = 'other'; notes.push(`Line ${n}: EF method "${v}" is listed as "${EF_METHODS.other}".`); } }
    else if (key === 'function') { const f = find(FUNCTIONS, v); if (f) { value.globalFunction = f; fn = true; } else bad(`Function "${v}" should be normal, global, regional, both or unknown.`); }
    else if (key === 'quality') { const q = squash(v); if (q === 'good' || q === 'fair' || q === 'poor' || q === 'unknown') value.quality = q; else bad(`Quality "${v}" should be good, fair, poor or unknown.`); }
    else if (key === 'rwma') {
      if (/^(none|no|normal)$/i.test(v.trim())) { none = true; continue; }
      if (/^(unknown|not reviewed)$/i.test(v.trim())) continue;
      const m = /^(.+?)\s*[=:]\s*(.+)$/.exec(v), motion = m && find(MOTION, m[2]!), segs = m ? m[1]!.split(',').flatMap(x => { const r = segmentsNamed(x); if (!r.length) bad(`"${x.trim()}" is not a known wall segment.`); return r; }) : [];
      if (!m) bad('Write RWMA as "segment = motion", such as "RWMA: mid inferoseptal = hypokinesis", or "RWMA: none".');
      else if (!motion) bad(`Motion "${m[2]}" should be normal, hypokinesis, akinesis or dyskinesis.`);
      else for (const s of segs) { if (named[s] && named[s] !== motion) bad(`${SEGMENTS[s]} is listed with two different motions.`); named[s] = motion; }
    }
    else if (key === 'other segments') { if (/^normal$/i.test(v.trim())) others = 'normal'; else if (!/^(unknown|not reviewed)$/i.test(v.trim())) bad('Other segments should be "normal" or "not reviewed".'); }
    else if (key === 'rwma not visible in') value.notVisibleIn = v.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    else if (key === 'valve') {
      if (/^(none|normal)$/i.test(v.trim())) continue;
      const m = /^(.+?)\s*[=:]\s*(.+)$/.exec(v), t = squash(m?.[1] ?? ''), short: Record<string, string> = { as: 'aortic stenosis', ar: 'aortic regurgitation', ai: 'aortic regurgitation', ms: 'mitral stenosis', mr: 'mitral regurgitation', ts: 'tricuspid stenosis', tr: 'tricuspid regurgitation', ps: 'pulmonic stenosis', pr: 'pulmonic regurgitation', pi: 'pulmonic regurgitation' };
      const full = (short[t] ?? t).replace('pulmonary', 'pulmonic').replace('insufficiency', 'regurgitation');
      const valve = (Object.keys(VALVES) as (keyof typeof VALVES)[]).find(x => full.startsWith(x)), lesion = (Object.keys(LESIONS) as (keyof typeof LESIONS)[]).find(x => full.endsWith(x)), severity = SEVERITIES.find(x => x === squash(m?.[2] ?? ''));
      if (!valve || !lesion || !severity) bad(`Write valve findings as "aortic stenosis = severe". The grade is ${SEVERITIES.join(', ')}. Put anything else under Findings.`);
      else value.valves.push({ valve, lesion, severity });
    }
    else if (key === 'view') {
      const m = /^(.+?)\s*[=:]\s*(.+)$/.exec(v), view = m && viewFrom(m[2]!);
      if (!m) bad('Write View as "file name = view", such as "View: clip1.mp4 = A4C".'); else if (!view) bad(`View "${m[2]}" is not recognized.`); else value.views[m[1]!.toLowerCase()] = view;
    }
    else if (key === 'rwma note') value.rwmaNote = v;
    else value[key as 'id' | 'title' | 'findings' | 'teaching' | 'credit'] = v;
  }
  const abnormal = Object.values(named).some(m => m !== 'normal');
  if (none && abnormal) errors.push('RWMA is both "none" and a list of abnormal segments.');
  if (none || others) for (const s of Object.keys(SEGMENTS) as Segment[]) named[s] ??= 'normal';
  if (Object.keys(named).length) value.segments = named;
  if (!fn && abnormal) value.globalFunction = 'regional';
  if (fn && value.globalFunction === 'normal' && abnormal) errors.push('Function is normal, but RWMA lists abnormal segments.');
  return { value, errors, notes };
}

/** Turns study-wide labels into labels for one clip. A segment the view does not show is never graded there. */
export function regionalFor(c: CaseFile, view: View, file: string): { visibility: Exclude<RegionalVisibility, 'unknown'>; segments: Partial<Record<Segment, Motion>>; explanation?: string; frames: [] } | undefined {
  if (!c.segments || !VIEW_SEGMENTS[view].length) return undefined;
  const here = Object.fromEntries(Object.entries(c.segments).filter(([s]) => VIEW_SEGMENTS[view].includes(s as Segment))) as Partial<Record<Segment, Motion>>;
  const any = Object.values(c.segments).some(m => m !== 'normal');
  const extra = { ...(c.rwmaNote && { explanation: c.rwmaNote }), frames: [] as [] };
  const complete = VIEW_SEGMENTS[view].every(s => here[s]);
  if (!any) return !complete ? undefined : c.globalFunction === 'global_dysfunction' ? { visibility: 'global_only', segments: {}, ...extra } : { visibility: 'reviewed_normal', segments: here, ...extra };
  if (c.notVisibleIn.includes(file.toLowerCase())) return { visibility: 'not_visible', segments: {}, ...extra };
  if (Object.values(here).some(m => m !== 'normal')) return { visibility: 'visible', segments: here, ...extra };
  // Without a complete reading of this view, "not visible" would be a guess.
  return complete ? { visibility: 'not_visible', segments: here, ...extra } : undefined;
}

export function parsePack(text: string): Parsed<PackFile> {
  const notes: string[] = [], value: PackFile = { test: false };
  for (const { key, value: v } of lines(text, PACK_KEYS, notes)) {
    if (key === 'pack') value.name = v; else if (key === 'pack id') value.id = v; else if (key === 'about') value.about = v; else value.test = /^yes$/i.test(v);
  }
  return { value, errors: [], notes };
}

export const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';

export const CASE_TEMPLATE = `# One folder per case. Put this file and the videos in the folder.
# Save it as case.txt. Lines starting with # are ignored. Delete lines you do not need.
# Never include names, dates, record numbers or other identifiers.

Title: 
EF: 35
EF method: biplane Simpson
Function: regional
Quality: good

# One line per finding, or "RWMA: none". Leave it out if nobody reviewed wall motion.
RWMA: mid inferoseptal = hypokinesis
RWMA: apical = akinesis
Other segments: normal
RWMA note: 

# Grades: none, trace, mild, moderate, severe
Valve: mitral regurgitation = moderate

Findings: 
Teaching: 
Credit: 

# Only needed when a file name does not contain its view.
# View: clip1.mp4 = A4C
`;
export const PACK_TEMPLATE = `# Optional. Put this file next to the case folders and save it as pack.txt.
# Keep Pack ID the same when you share a newer version. The app then replaces the old one.

Pack: EF practice
Pack ID: ef-practice
About: 
`;

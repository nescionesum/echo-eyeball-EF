import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CaseIndex } from '../../src/shared/model.ts';
import { compile, parseSegments, textConcerns } from '../../tools/compile.ts';
import { Library, REPO, sha256 } from '../../tools/library.ts';
import { checkClean, frameTimes, probe } from '../../tools/media.ts';
import { prepare } from '../../tools/prepare.ts';
import { approveQuality, compareQuality } from '../../tools/quality.ts';
import { scan } from '../../tools/scan.ts';
import { addClip, approveAll, approveSetting, editClips, editStudies, tempLibrary } from '../support/library.ts';

const problems = (r: Awaited<ReturnType<typeof scan>>) => r.findings.filter(f => f.level === 'problem').map(f => `${f.where}: ${f.text}`).join('\n');

describe('scan', () => {
  it('groups by study ID only, whatever the folder', async () => {
    const lib = tempLibrary();
    await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await addClip(lib, 'K7Q9_PLAX_EF52_01.mp4'); await addClip(lib, 'M8W3_A2C_EF50-55_01.mov'); await addClip(lib, 'R4N7_A4C_EFUNK_01.mp4');
    const r = await scan(lib);
    expect(problems(r)).toBe('');
    expect(r.newStudies).toEqual(['K7Q9', 'M8W3', 'R4N7']);
    const s = lib.studies().rows;
    expect(s[0]).toMatchObject({ ef_type: 'exact', ef_value: '52', clinician_review: 'pending', distribution_clearance: 'pending', ef_method: 'unknown' });
    expect(s[1]).toMatchObject({ ef_type: 'range', ef_value: '', ef_low: '50', ef_high: '55' });
    expect(s[2]).toMatchObject({ ef_type: 'unknown', ef_value: '' });
  });
  it('changes nothing in a dry run', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4');
    const before = readFileSync(lib.at('studies.csv'), 'utf8');
    expect((await scan(lib, { dryRun: true })).newClips).toEqual(['K7Q9_A4C_01']);
    expect(readFileSync(lib.at('studies.csv'), 'utf8')).toBe(before);
    expect(existsSync(lib.at('library-state.json'))).toBe(false);
  });
  it('flags conflicting EFs, duplicate keys, identical videos and unreadable files', async () => {
    const lib = tempLibrary();
    await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await addClip(lib, 'K7Q9_PLAX_EF45_01.mp4');
    await addClip(lib, 'B2C3_A4C_EF30_01.mp4'); await addClip(lib, 'B2C3_A4C_EF30_1.mov');
    await addClip(lib, 'F5G6_A4C_EF40_01.mp4'); copyFileSync(lib.at('incoming', 'F5G6_A4C_EF40_01.mp4'), lib.at('incoming', 'H7J8_A4C_EF60_01.mp4'));
    writeFileSync(lib.at('incoming', 'L9M2_A4C_EF60_01.mp4'), 'not a video');
    const r = await scan(lib), p = problems(r);
    expect(p).toContain('Filenames disagree on EF: 52% in K7Q9_A4C_EF52_01.mp4; 45%');
    expect(p).toContain('files share this study, view and clip number');
    expect(p).toContain('identical video files');
    expect(p).toContain('cannot be read as video');
    expect(r.newClips).toEqual([]);
  });
  it('keeps annotations and extra columns when rescanning, and never edits originals', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4');
    const src = lib.at('incoming', 'K7Q9_A4C_EF52_01.mp4'), hash = sha256(readFileSync(src));
    await scan(lib);
    const t = lib.studies(); t.columns.push('my_notes'); Object.assign(t.rows[0]!, { teaching_pearl: 'Look at the "apex", then the base', ef_method: 'visual', my_notes: 'ask later' }); lib.saveTable('studies.csv', t);
    await addClip(lib, 'M8W3_A2C_EF40_01.mp4');
    await scan(lib);
    expect(lib.studies().rows[0]).toMatchObject({ teaching_pearl: 'Look at the "apex", then the base', ef_method: 'visual', my_notes: 'ask later' });
    expect(lib.studies().rows).toHaveLength(2);
    expect(sha256(readFileSync(src))).toBe(hash);
    expect(readdirSync(lib.at('backups')).length).toBeGreaterThan(0);
  });
  it('stops a possible ID collision until it is confirmed', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib);
    await addClip(lib, 'K7Q9_PLAX_EF52_01.mp4');
    const r = await scan(lib);
    expect(problems(r)).toContain('already in the library'); expect(r.newClips).toEqual([]);
    expect((await scan(lib, { sameExam: ['k7q9'] })).newClips).toEqual(['K7Q9_PLAX_01']);
  });
  it('flags a filename that disagrees with a corrected spreadsheet until resolved', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib);
    editStudies(lib, () => ({ ef_value: '48' }));
    expect(problems(await scan(lib))).toContain('studies.csv says 48%');
    editStudies(lib, () => ({ ef_conflict_resolution: 'use_spreadsheet' }));
    expect(problems(await scan(lib))).toBe('');
    expect(lib.studies().rows[0]!.ef_value).toBe('48');
  });
  it('flags a replaced video', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib);
    await addClip(lib, 'K7Q9_A4C_EF52_01.mp4', { frames: 25 });
    expect(problems(await scan(lib))).toContain('changed since it was imported');
    expect(problems(await scan(lib, { acceptChanged: ['K7Q9_A4C_01'] }))).toBe('');
  });
  it('reads spreadsheets saved with semicolons', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib);
    writeFileSync(lib.at('studies.csv'), readFileSync(lib.at('studies.csv'), 'utf8').replaceAll(',', ';'));
    expect(lib.studies().rows[0]!.ef_value).toBe('52');
  });
  it('refuses a library inside the project', () => expect(() => new Library(path.join(REPO, 'cases'))).toThrow('outside the project'));
});

describe('teaching copies', () => {
  it('needs an approved quality setting that was compared', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib);
    await expect(prepare(lib)).rejects.toThrow('No quality setting');
    expect(() => approveQuality(lib, 19)).toThrow('comparison first');
    expect(await compareQuality(lib, { candidates: [18, 24] })).toContain('No dropped frames');
    expect(() => approveQuality(lib, 19)).toThrow('was not compared');
    approveQuality(lib, 18);
    expect((await prepare(lib)).made).toEqual(['K7Q9_A4C_01']);
  });
  it('removes audio, tags, chapters and extra tracks while keeping every frame time', async () => {
    const lib = tempLibrary();
    await addClip(lib, 'K7Q9_A4C_EF52_01.mkv', { fps: 47 });
    const raw = lib.at('incoming', 'K7Q9_A4C_EF52_01.mkv'), tagged = lib.at('incoming', 'K7Q9_A4C_EF52_01.mov');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-f', 'lavfi', '-t', '0.4', '-i', 'sine', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-metadata', 'title=TEST PERSON', '-metadata', 'comment=EF52', tagged]);
    rmSync(raw);
    await scan(lib); approveSetting(lib);
    const src = await probe(tagged); expect(src.hasAudio).toBe(true); expect(Object.values(src.tags)).toContain('TEST PERSON');
    const r = await prepare(lib); expect(r.problems).toEqual([]);
    const p = lib.ledger().clips.K7Q9_A4C_01!.prepared!, out = lib.at('teaching', p.media);
    expect(p.method).toBe('copied');
    expect(await checkClean(out)).toEqual([]);
    expect(readFileSync(out).includes('TEST PERSON')).toBe(false);
    const a = await frameTimes(tagged), b = await frameTimes(out);
    expect(b).toHaveLength(20); a.forEach((t, i) => expect(b[i]!).toBeCloseTo(t, 2));
    expect(readFileSync(lib.at('review', 'index.html'), 'utf8')).toContain('TEST PERSON'); // shown to the reviewer only
  });
  it('keeps uneven frame timing when recompressing', async () => {
    const lib = tempLibrary();
    await addClip(lib, 'K7Q9_A4C_EF52_01.mkv', { args: ['-vf', "setpts='(N+0.4*mod(N,3))/30/TB'", '-fps_mode', 'passthrough', '-c:v', 'ffv1'] });
    await scan(lib); approveSetting(lib);
    expect((await prepare(lib)).problems).toEqual([]);
    const p = lib.ledger().clips.K7Q9_A4C_01!.prepared!;
    expect(p.method).toBe('encoded');
    const src = await frameTimes(lib.at('incoming', 'K7Q9_A4C_EF52_01.mkv'));
    src.forEach((t, i) => expect(Math.abs(p.times[i]! - t)).toBeLessThan(0.002));
  });
  it('blacks out masked pixels permanently and crops without scaling', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mp4'); await scan(lib); approveSetting(lib);
    editClips(lib, () => ({ masks: '0:0:160:40', crop: '0:0:160:100' }));
    await prepare(lib);
    const out = lib.at('teaching', lib.ledger().clips.K7Q9_A4C_01!.prepared!.media);
    expect(await probe(out)).toMatchObject({ width: 160, height: 100 });
    const px = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', 'crop=160:32:0:0', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 });
    expect(Math.max(...px.subarray(0, 160 * 32 * 5))).toBeLessThan(24);
  });
  it('recompresses when an edit list hides frames', async () => {
    const lib = tempLibrary(); await addClip(lib, 'K7Q9_A4C_EF52_01.mkv', { frames: 60, args: ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '60', '-bf', '0'] });
    const raw = lib.at('incoming', 'K7Q9_A4C_EF52_01.mkv');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '1', '-i', raw, '-c', 'copy', lib.at('incoming', 'K7Q9_A4C_EF52_01.mp4')]); rmSync(raw);
    await scan(lib); approveSetting(lib);
    const r = await prepare(lib);
    expect(r.report).toContain('hidden frames');
    const out = lib.at('teaching', lib.ledger().clips.K7Q9_A4C_01!.prepared!.media);
    expect((await frameTimes(out, ['-ignore_editlist', '1'])).length).toBe(30);
  });
});

describe('release packs', () => {
  let lib: Library;
  beforeAll(async () => {
    lib = tempLibrary();
    for (const n of ['K7Q9_A4C_EF52_01.mp4', 'K7Q9_PLAX_EF52_01.mp4', 'M8W3_A2C_EF50-55_01.mp4', 'R4N7_PSAX_EFUNK_01.mp4']) await addClip(lib, n);
    await scan(lib); approveSetting(lib); await prepare(lib);
  });
  it('ships nothing until a person approves it', () => expect(() => compile(lib)).toThrow('no case is fully approved'));
  it('ships only approved, cleared and fully reviewed clips', () => {
    approveAll(lib);
    editStudies(lib, r => r.study_id === 'M8W3' ? { distribution_clearance: 'web' } : undefined);
    editClips(lib, r => r.clip_id === 'K7Q9_PLAX_01' ? { deid_overlays: 'pending' } : undefined);
    const { index, report } = compile(lib);
    expect(index.studies.map(s => s.id)).toEqual(['K7Q9', 'R4N7']);
    expect(index.studies[0]!.clips.map(c => c.id)).toEqual(['K7Q9_A4C_01']);
    expect(report).toContain('deid_overlays'); expect(report).toContain('distribution_clearance is web');
    expect(compile(lib, { channel: 'web' }).index.studies).toHaveLength(3);
  });
  it('uses opaque names and keeps spreadsheets, review data and source names out', () => {
    approveAll(lib);
    const { dir, manifest } = compile(lib);
    for (const a of manifest.assets.slice(1)) expect(a.path).toMatch(/^(media|poster|frame)\/[0-9a-f]{24}\.\w+$/);
    const text = readFileSync(path.join(dir, 'index.json'), 'utf8');
    expect(text).not.toMatch(/review_code|clinician|clearance|sourceFile|incoming|EF52|R-[0-9a-f]{8}/);
  });
  it('voids a review when the teaching copy changes', async () => {
    approveAll(lib);
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { masks: '0:0:20:20' } : undefined);
    expect(compile(lib).report).toContain('changed after the teaching copy was made');
    await prepare(lib);
    expect(compile(lib).report).toContain('review code does not match');
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { masks: '' } : undefined); await prepare(lib); approveAll(lib);
    expect(compile(lib).report).toContain('Every case was included');
  });
  it('gives the same version to the same content and a new one after a correction', () => {
    const a = compile(lib).index, b = compile(lib).index;
    expect(b.contentVersion).toBe(a.contentVersion);
    editStudies(lib, r => r.study_id === 'K7Q9' ? { ef_value: '50' } : undefined);
    expect(() => compile(lib)).toThrow('give different EFs');
    editStudies(lib, r => r.study_id === 'K7Q9' ? { ef_conflict_resolution: 'use_spreadsheet' } : undefined);
    const c = compile(lib).index;
    expect(c.contentVersion).not.toBe(a.contentVersion);
    const v = (i: CaseIndex, id: string) => i.studies.find(s => s.id === id)!.version;
    expect(v(c, 'K7Q9')).not.toBe(v(a, 'K7Q9')); expect(v(c, 'M8W3')).toBe(v(a, 'M8W3'));
  });
  it('aligns phase markers with exported frames and ships them only when approved', () => {
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { ed_frame: '1', es_frame: '8' } : undefined);
    const clip = () => compile(lib).index.studies[0]!.clips[0]!;
    expect(clip().phases).toBeUndefined();
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { phase_review: 'approved' } : undefined);
    const t = lib.ledger().clips.K7Q9_A4C_01!.prepared!.times;
    expect(clip().phases!.es).toBeGreaterThan(t[7]!); expect(clip().phases!.es).toBeLessThan(t[8]!);
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { es_frame: '99' } : undefined);
    expect(() => compile(lib)).toThrow('frame number from 1 to 20');
    editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { es_frame: '' } : undefined);
  });
  it('checks regional labels and never fills in unreviewed segments', () => {
    const set = (o: object) => editClips(lib, r => r.clip_id === 'K7Q9_A4C_01' ? { regional_review: 'approved', ...o } : undefined);
    set({ regional_visibility: 'visible', segments: 'mid_inferoseptal:hypokinesis; apex:akinesis' });
    expect(compile(lib).index.studies[0]!.clips[0]!.regional!.segments).toEqual({ mid_inferoseptal: 'hypokinesis', apex: 'akinesis' });
    set({ regional_visibility: 'reviewed_normal', segments: 'basal_inferoseptal:normal' }); expect(() => compile(lib)).toThrow('every segment of A4C');
    set({ segments: 'ALL:normal' }); expect(Object.keys(compile(lib).index.studies[0]!.clips[0]!.regional!.segments)).toHaveLength(7);
    set({ segments: 'mid_inferior:normal' }); expect(() => compile(lib)).toThrow('not a segment of A4C');
    expect(parseSegments('apex:akinesis', 'PSAX').errors[0]).toContain('level is unknown');
    set({ regional_review: 'pending' }); expect(compile(lib).index.studies[0]!.clips[0]!.regional).toBeUndefined();
  });
  it('refuses fixtures in a release', () => {
    editStudies(lib, r => r.study_id === 'R4N7' ? { source_type: 'test_fixture' } : undefined);
    expect(() => compile(lib)).toThrow('never be part of a release');
    editStudies(lib, () => ({ source_type: 'unknown' }));
  });
  it('warns about identifying text', () => expect(textConcerns('Seen 03/14/2021, MRN 1234567')).toEqual(['a long number', 'a date', 'a record label']));
  it('survives a file removed from incoming', async () => {
    renameSync(lib.at('incoming', 'M8W3_A2C_EF50-55_01.mp4'), lib.at('M8W3.mp4'));
    const r = await scan(lib);
    expect(r.findings.some(f => f.text.includes('row was kept'))).toBe(true);
    expect(compile(lib).index.studies).toHaveLength(3);
  });
});

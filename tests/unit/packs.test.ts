import { describe, expect, it } from 'vitest';
import { mp4Info } from '../../src/app/mp4.ts';
import { chosen, everything, SIM_STUDIES } from '../../src/app/library.ts';
import { buildRound } from '../../src/app/round.ts';
import { motionFor, outlineEF } from '../../src/app/simulator.ts';
import { DEFAULTS, Store, summarize, type EFAttempt } from '../../src/app/store.ts';
import { openZip } from '../../src/app/zip.ts';
import { CASE_TEMPLATE, PACK_TEMPLATE, parseCase, parsePack, regionalFor, segmentsNamed, viewFrom } from '../../src/shared/casefile.ts';
import { isSim, type CaseIndex, type Study } from '../../src/shared/model.ts';
import { VIEW_SEGMENTS } from '../../src/shared/views.ts';
import { drawPattern } from '../../tools/pattern.ts';
import { writeZip } from '../../tools/zip-write.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ok = (t: string) => { const p = parseCase(t); expect(p.errors).toEqual([]); return p.value; };

describe('case.txt', () => {
  it('reads EF as a number, a range or unknown', () => {
    for (const [t, ef] of [['EF: 35', { type: 'exact', value: 35 }], ['LVEF : 35 %', { type: 'exact', value: 35 }], ['ef: 50 - 55%', { type: 'range', low: 50, high: 55 }], ['EF: 50 to 55', { type: 'range', low: 50, high: 55 }], ['EF: 50–55', { type: 'range', low: 50, high: 55 }], ['EF: unknown', { type: 'unknown' }], ['Title: x', { type: 'unknown' }]] as const) expect(ok(t).ef, t).toEqual(ef);
    for (const t of ['EF: 130', 'EF: about half', 'EF: 60-50', 'EF: 30\nEF: 40']) expect(parseCase(t).errors.length, t).toBeGreaterThan(0);
  });
  it('reads wall motion, valves and long text', () => {
    const c = ok('\uFEFFEF: 35\r\nEF method: Simpson biplane\r\nRWMA: apical = akinetic\r\nRWMA: mid inferoseptal, mid inferior = hypokinesis\r\nOther segments: normal\r\nValve: MR = moderate\r\nValve: aortic insufficiency = trace\r\nFindings: First line.\r\nSecond line: with a colon.\r\n# comment\r\nTeaching: Point.\r\n');
    expect(c.method).toBe('biplane_simpson'); expect(c.globalFunction).toBe('regional');
    expect(c.segments).toMatchObject({ apex: 'akinesis', apical_septal: 'akinesis', mid_inferior: 'hypokinesis', basal_anterior: 'normal' });
    expect(c.valves).toEqual([{ valve: 'mitral', lesion: 'regurgitation', severity: 'moderate' }, { valve: 'aortic', lesion: 'regurgitation', severity: 'trace' }]);
    expect(c.findings).toBe('First line.\nSecond line: with a colon.');
  });
  it('explains mistakes with the line number', () => {
    for (const [t, m] of [['RWMA: yes', 'Write RWMA as'], ['RWMA: mid banana = akinesis', 'not a known wall segment'], ['RWMA: apical = floppy', 'should be normal, hypokinesis'], ['Valve: AS = 4', 'The grade is'], ['Function: great', 'should be normal'], ['RWMA: none\nRWMA: apical = akinesis', 'both "none"'], ['Function: normal\nRWMA: apical = akinesis', 'Function is normal'], ['RWMA: apical = akinesis\nRWMA: apical lateral = normal', 'two different']] as const) expect(parseCase(t).errors.join(), t).toContain(m);
    expect(parseCase('EFF: 35').notes[0]).toContain('Line 1');
  });
  it('accepts its own templates', () => {
    const p = parseCase(CASE_TEMPLATE); expect(p.errors).toEqual([]); expect(p.notes).toEqual([]);
    expect(parsePack(PACK_TEMPLATE)).toMatchObject({ value: { name: 'EF practice', id: 'ef-practice', test: false }, notes: [] });
  });
  it('names groups of segments', () => {
    expect(segmentsNamed('Mid Inferoseptal wall')).toEqual(['mid_inferoseptal']); expect(segmentsNamed('mid infero-septum')).toEqual(['mid_inferoseptal']);
    expect(segmentsNamed('inferior')).toEqual(['basal_inferior', 'mid_inferior', 'apical_inferior']);
    expect(segmentsNamed('septal')).toEqual(['basal_anteroseptal', 'basal_inferoseptal', 'mid_anteroseptal', 'mid_inferoseptal', 'apical_septal']);
    expect(segmentsNamed('basal posterior')).toEqual(['basal_inferolateral']); expect(segmentsNamed('apical cap')).toEqual(['apex']); expect(segmentsNamed('apical')).toHaveLength(5);
  });
  it('finds the view in a file name', () => {
    for (const [f, v] of Object.entries({ 'a4c.mp4': 'A4C', 'A4C2.mov': 'A4C', 'clip_4ch_01.mp4': 'A4C', 'Apical 4 chamber.mp4': 'A4C', 'AP2.mp4': 'A2C', 'aplax.mp4': 'A3C', 'PLAX zoom.mp4': 'PLAX', 'pssa.mp4': 'PSAX', 'psax-mid.mp4': 'PSAX-MID', 'psax pap.mp4': 'PSAX-MID', 'PSAX_AV.mp4': 'PSAX-AV', 'psax base mv.mp4': 'PSAX-BASE', 'psax_apex.webm': 'PSAX-APEX', 'subcostal.mp4': 'SUBC', 'a5c color.mp4': 'A5C', 'video.mp4': null, 'plaxis24ch.mp4': null })) expect(viewFrom(f), f).toBe(v);
  });
  it('labels only what each view can show, and never invents a normal reading', () => {
    const c = ok('RWMA: basal inferior = akinesis\nOther segments: normal');
    expect(regionalFor(c, 'A2C', 'a.mp4')).toMatchObject({ visibility: 'visible', segments: { basal_inferior: 'akinesis' } });
    expect(regionalFor(c, 'A4C', 'a.mp4')!.visibility).toBe('not_visible'); expect(regionalFor(c, 'PSAX', 'a.mp4')).toBeUndefined();
    expect(regionalFor(ok('RWMA: basal inferior = akinesis'), 'A4C', 'a.mp4')).toBeUndefined();
    expect(regionalFor(ok('EF: 35'), 'A4C', 'a.mp4')).toBeUndefined(); expect(regionalFor(ok('RWMA: mid anterior = normal'), 'A2C', 'a.mp4')).toBeUndefined();
    expect(regionalFor(ok('RWMA: none\nFunction: global'), 'A4C', 'a.mp4')!.visibility).toBe('global_only');
    expect(regionalFor(ok('RWMA: apical = akinesis\nRWMA not visible in: A4C.mp4'), 'A4C', 'a4c.mp4')!.visibility).toBe('not_visible');
  });
});

describe('ZIP reader', () => {
  const file = (d: Uint8Array<ArrayBuffer>) => new Blob([d]);
  it('reads stored and compressed files, including ZIPs from other programs', async () => {
    for (const deflate of [true, false]) {
      const z = await openZip(file(writeZip({ 'Case é/case.txt': 'EF: 35', 'b.bin': new Uint8Array(9000).fill(7) }, deflate)));
      expect(z.map(e => e.path)).toEqual(['Case é/case.txt', 'b.bin']); expect(await (await z[0]!.read()).text()).toBe('EF: 35'); expect((await z[1]!.read()).size).toBe(9000);
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'zip-'));
    execFileSync('python3', ['-c', 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED)\nz.writestr("Case 1/","")\nz.writestr("Case 1/case.txt","EF: 40")\nz.comment=b"hello"\nz.close()', path.join(dir, 'a.zip')]);
    const z = await openZip(file(new Uint8Array(readFileSync(path.join(dir, 'a.zip'))))); expect(z).toHaveLength(1); expect(await (await z[0]!.read()).text()).toBe('EF: 40');
  });
  it('refuses damaged, cut short, encrypted and foreign files', async () => {
    const good = writeZip({ 'a.txt': 'hello hello hello' }, false);
    const flipped = good.slice(); flipped[40]! ^= 1; await expect((await openZip(file(flipped)))[0]!.read()).rejects.toThrow('damaged');
    await expect(openZip(file(good.slice(0, 60)))).rejects.toThrow('not a complete ZIP'); await expect(openZip(new Blob(['x']))).rejects.toThrow('not a complete ZIP');
    const locked = good.slice(); const cd = locked.findIndex((_, i) => locked[i] === 0x50 && locked[i + 1] === 0x4b && locked[i + 2] === 1); locked[cd + 8]! |= 1; await expect(openZip(file(locked))).rejects.toThrow('password');
  });
});

it('reads frame timing, sound and hidden labels from video headers', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mp4-')), a = path.join(dir, 'a.mp4'), b = path.join(dir, 'b.mp4');
  await drawPattern(a, { frames: 20, fps: 25 });
  execFileSync('ffmpeg', ['-v', 'error', '-i', a, '-f', 'lavfi', '-i', 'anullsrc', '-shortest', '-c:v', 'copy', '-metadata', 'title=Someone', b]);
  const x = (await mp4Info(new Blob([readFileSync(a)])))!; expect(x.frames).toBe(20); expect(x.frameStep).toBeCloseTo(0.04, 4); expect(x).toMatchObject({ audio: false, labels: false });
  expect(await mp4Info(new Blob([readFileSync(b)]))).toMatchObject({ audio: true, labels: true }); expect(await mp4Info(new Blob(['not a video at all']))).toBeNull();
});

describe('simulated loops', () => {
  it('draw the EF they are labeled with', () => { for (const s of SIM_STUDIES) if (s.ef.type === 'exact') expect(outlineEF(motionFor(s.ef.value)), s.id).toBeCloseTo(s.ef.value, 1); });
  it('use valid labels', () => { for (const s of SIM_STUDIES) for (const c of s.clips) for (const k of Object.keys(c.regional?.segments ?? {})) expect(VIEW_SEGMENTS[c.view]).toContain(k); expect(new Set(SIM_STUDIES.flatMap(s => s.clips.map(c => c.id))).size).toBe(SIM_STUDIES.flatMap(s => s.clips).length); });
});

describe('case types', () => {
  const empty: CaseIndex = { schemaVersion: 1, contentVersion: 'none', kind: 'release', channel: 'web+android', createdAt: '', studies: [] };
  const real = (n: number): Study[] => Array.from({ length: n }, (_, i) => ({ ...SIM_STUDIES[0]!, id: `p/${i}`, sourceType: 'pack', clips: SIM_STUDIES[0]!.clips.map(c => ({ ...c, id: `p${i}${c.id}` })) }));
  const pack = (n: number) => ({ id: 'p', name: 'P', version: '1', gen: 'g', addedAt: '', bytes: 0, studies: real(n) });
  it('offers simulated loops by default only when there is nothing else', () => {
    expect(chosen(empty, [], DEFAULTS).studies.every(isSim)).toBe(true); expect(chosen(empty, [pack(3)], DEFAULTS).studies.map(s => s.id)).toEqual(['p/0', 'p/1', 'p/2']);
    expect(chosen(empty, [pack(3)], { ...DEFAULTS, offPacks: ['p'] }).studies).toEqual([]); expect(chosen(empty, [pack(3)], { ...DEFAULTS, actual: false, simulated: true }).studies.every(isSim)).toBe(true);
    expect(everything(empty, [pack(3)]).studies.length).toBe(3 + SIM_STUDIES.length);
  });
  it('keeps recordings from being crowded out in a mixed round', () => {
    const none = { attempted: new Set<string>(), missed: new Set<string>() }, s = { ...DEFAULTS, simulated: true, length: 10 as const };
    const count = (n: number) => buildRound(chosen(empty, [pack(n)], s), s, none)!.items.filter(i => i.studyId.startsWith('p/')).length;
    expect(count(20)).toBe(5); expect(count(3)).toBe(3); expect(buildRound(chosen(empty, [pack(3)], s), s, none)!.items).toHaveLength(10);
  });
  it('stores the kind of case with each attempt', () => {
    const kv = new Map<string, string>(), store = new Store({ getItem: k => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, v), removeItem: k => void kv.delete(k) });
    const a: EFAttempt = { id: '1', at: '', roundId: 'r', practice: 'multi', studyId: 'sim-40', studyVersion: '', contentVersion: '', reference: { type: 'exact', value: 40 }, response: { kind: 'estimate', value: 45 }, sim: true };
    store.addEF(a); expect(summarize(store.history().ef.filter(x => x.sim)).within5).toBe(1);
  });
});

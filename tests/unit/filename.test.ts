import { describe, expect, it } from 'vitest';
import { parseFilename } from '../../src/shared/filename.ts';
import { newId } from '../../tools/id.ts';

const ok = (n: string) => { const r = parseFilename(n); if (!r.ok) throw new Error(r.errors.join()); return r.value; };
const bad = (n: string) => { const r = parseFilename(n); return r.ok ? '' : r.errors.join(' '); };

describe('filenames', () => {
  it('reads the documented examples', () => {
    expect(ok('K7Q9_A4C_EF52_01.mp4')).toMatchObject({ studyId: 'K7Q9', view: 'A4C', ef: { type: 'exact', value: 52 }, clip: 1, clipKey: 'K7Q9_A4C_01' });
    expect(ok('K7Q9_PSAX-MID_EF52_01.mp4').view).toBe('PSAX-MID');
    expect(ok('M8W3_A2C_EF50-55_01.mov').ef).toEqual({ type: 'range', low: 50, high: 55 });
    expect(ok('R4N7_A4C_EFUNK_01.mp4').ef).toEqual({ type: 'unknown' });
  });
  it('keeps an unspecified short-axis level unspecified', () => expect(ok('K7Q9_PSAX_EF52_01.mp4').view).toBe('PSAX'));
  it.each([
    ['K7Q9_A9C_EF52_01.mp4', 'not recognized'], ['K7Q9_A4C_EF101_01.mp4', 'outside 0 to 100'], ['K7Q9_A4C_EF55-50_01.mp4', 'low to high'],
    ['K7Q9_A4C_EF50-120_01.mp4', 'outside'], ['K7Q9_A4C_52_01.mp4', 'start with EF'], ['K7Q9_A4C_EF52.mp4', '3 parts'], ['K7Q9_A4C_EF52_00.mp4', 'Clip number'],
    ['K7Q9_A4C_EF52_01.dcm', 'DICOM'], ['K7Q9_A4C_EF52_01.txt', 'not a supported'], ['K7Q9_A4C_EF~52_01.mp4', 'not a number'], ['noextension', 'no extension'],
  ])('explains what is wrong with %s', (n, text) => expect(bad(n)).toContain(text));
  it.each(['12345678', '20240131', 'SMITH', 'A19540212', '1E10', 'SEP12', 'AB'])('refuses the unsafe study ID %s', id => expect(bad(`${id}_A4C_EF52_01.mp4`)).toContain('Study ID'));
  it('suggests IDs that pass its own rules', () => { for (let i = 0; i < 500; i++) expect(bad(`${newId()}_A4C_EF52_01.mp4`)).toBe(''); });
});

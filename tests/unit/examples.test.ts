import path from 'node:path';
import { expect, it } from 'vitest';
import { isView } from '../../src/shared/views.ts';
import { parseSegments } from '../../tools/compile.ts';
import { readTable } from '../../tools/csv.ts';
import { REPO } from '../../tools/library.ts';
import { efFromRow } from '../../tools/scan.ts';
import { checkAllowed, CLIP_COLUMNS, names, STUDY_COLUMNS } from '../../tools/schema.ts';

it('example spreadsheets match the real columns and rules', () => {
  const s = readTable(path.join(REPO, 'docs/examples/studies.csv'), []), c = readTable(path.join(REPO, 'docs/examples/clips.csv'), []);
  expect(s.columns).toEqual(names(STUDY_COLUMNS)); expect(c.columns).toEqual(names(CLIP_COLUMNS));
  for (const r of s.rows) { expect(checkAllowed(STUDY_COLUMNS, r)).toEqual([]); expect(typeof efFromRow(r)).toBe('object'); }
  for (const r of c.rows) { expect(checkAllowed(CLIP_COLUMNS, r)).toEqual([]); expect(isView(r.view!) && parseSegments(r.segments!, r.view as never).errors).toEqual([]); }
});

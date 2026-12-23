import { parse } from 'csv-parse/sync';
import { existsSync, readFileSync } from 'node:fs';

export type Row = Record<string, string>;
export interface Table { columns: string[]; rows: Row[] }

/** Reads a CSV saved by Excel, LibreOffice or Google Sheets. Unknown columns are kept so notes survive a rescan. */
export function readTable(file: string, required: readonly string[]): Table {
  if (!existsSync(file)) return { columns: [...required], rows: [] };
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  let columns: string[] = [];
  const rows = parse(text, {
    delimiter, relax_column_count: true, skip_empty_lines: true, trim: true,
    columns: (h: string[]) => (columns = h.map(c => c.trim())),
  }) as Row[];
  const dup = columns.find((c, i) => c && columns.indexOf(c) !== i);
  if (dup) throw new Error(`${file} has two columns named "${dup}". Remove one and try again.`);
  for (const c of required) if (!columns.includes(c)) columns.push(c);
  return {
    columns,
    rows: rows.filter(r => Object.values(r).some(v => v)).map(r => Object.fromEntries(columns.map(c => [c, r[c] ?? '']))),
  };
}

const cell = (v: string) => /[",;\r\n\t]|^\s|\s$/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;

export function formatTable(t: Table): string {
  return '\uFEFF' + [t.columns, ...t.rows.map(r => t.columns.map(c => r[c] ?? ''))].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

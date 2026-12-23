import { randomInt } from 'node:crypto';

/** Letter-digit pairs. Leaves out E, I, O, 0 and 1 to avoid misreading and spreadsheet number conversion. */
export function newId(): string {
  const L = 'ABCDFGHJKLMNPQRSTUVWXYZ', D = '23456789';
  return Array.from({ length: 6 }, (_, i) => (i % 2 ? D[randomInt(D.length)] : L[randomInt(L.length)])).join('');
}

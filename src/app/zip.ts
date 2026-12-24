/** Reads a ZIP piece by piece, so a large pack never has to fit in memory. */
export class ZipError extends Error {}
export interface ZipEntry { path: string; size: number; read(): Promise<Blob> }

const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(data: Uint8Array): number { let c = 0xffffffff; for (const b of data) c = table[(c ^ b) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const LIMIT = 1e9;
const at = async (f: Blob, start: number, end: number) => new DataView(await f.slice(start, end).arrayBuffer());

export async function openZip(file: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, file.size - 65557), tail = await at(file, tailStart, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new ZipError('This is not a complete ZIP file. Copy or download it again.');
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw new ZipError('This ZIP is too large for the app. Split it into packs under 4 GB.');
  if (start + size > file.size) throw new ZipError('This ZIP file is damaged. Copy or download it again.');
  const dir = await at(file, start, start + size), out: ZipEntry[] = [];
  for (let p = 0, i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new ZipError('This ZIP file is damaged. Copy or download it again.');
    const flags = dir.getUint16(p + 8, true), method = dir.getUint16(p + 10, true), crc = dir.getUint32(p + 16, true), packed = dir.getUint32(p + 20, true), full = dir.getUint32(p + 24, true);
    const nameLen = dir.getUint16(p + 28, true), skip = dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true), local = dir.getUint32(p + 42, true);
    const path = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen)).replace(/\\/g, '/');
    p += 46 + nameLen + skip;
    if (path.endsWith('/')) continue;
    if (flags & 1) throw new ZipError('This ZIP is password protected. Make one without a password.');
    out.push({ path, size: full, read: async () => {
      if (method !== 0 && method !== 8) throw new ZipError('uses a compression type the app cannot read. Make a standard ZIP.');
      if (full > LIMIT) throw new ZipError('is larger than 1 GB.');
      const h = await at(file, local, local + 30);
      if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new ZipError('is damaged in the ZIP.');
      const from = local + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(from, from + packed);
      let data: Uint8Array<ArrayBuffer>;
      try { data = new Uint8Array(await (method ? new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : raw).arrayBuffer()); }
      catch { throw new ZipError('is damaged in the ZIP.'); }
      if (data.length !== full || crc32(data) !== crc) throw new ZipError('is damaged in the ZIP.');
      return new Blob([data]);
    } });
  }
  return out;
}

import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../src/app/zip.ts';

/** Writes a small ZIP for the example pack and the tests. */
export function writeZip(files: Record<string, string | Uint8Array>, deflate = true): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string), body = deflate ? deflateRawSync(data) : data, path = Buffer.from(name);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(deflate ? 8 : 0, 4); h.writeUInt16LE(0x21, 8);
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, path, body);
    dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, Buffer.alloc(10), u32(at), path);
    at += 30 + path.length + body.length;
  }
  const d = Buffer.concat(dir), n = Object.keys(files).length, e = Buffer.alloc(22);
  e.write('PK\x05\x06', 0, 'latin1'); e.writeUInt16LE(n, 8); e.writeUInt16LE(n, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e]));
}
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

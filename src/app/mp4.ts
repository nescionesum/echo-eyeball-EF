/** Reads timing, audio and text labels from an MP4 or MOV header. Returns null for other formats. */
export interface Mp4Info { frameStep: number | null; frames: number | null; audio: boolean; labels: boolean }

export async function mp4Info(file: Blob): Promise<Mp4Info | null> {
  let moov: DataView | null = null, mp4 = false;
  for (let p = 0; p + 8 <= file.size;) {
    const h = new DataView(await file.slice(p, p + 16).arrayBuffer());
    let size = h.getUint32(0); const type = name(h, 4);
    if (size === 1 && h.byteLength === 16) size = Number(h.getBigUint64(8)); else if (size === 0) size = file.size - p;
    if (type === 'ftyp') mp4 = true;
    if (type === 'moov') { moov = new DataView(await file.slice(p + 8, p + size).arrayBuffer()); break; }
    if (size < 8) break;
    p += size;
  }
  if (!moov) return mp4 ? { frameStep: null, frames: null, audio: false, labels: false } : null;
  const info: Mp4Info = { frameStep: null, frames: null, audio: false, labels: false };
  try {
    for (const trak of boxes(moov).filter(b => b.type === 'trak')) {
      const mdia = child(trak.view, 'mdia'); if (!mdia) continue;
      const hdlr = child(mdia, 'hdlr'), kind = hdlr && name(hdlr, 8);
      if (kind === 'soun') info.audio = true;
      if (kind !== 'vide') continue;
      const mdhd = child(mdia, 'mdhd')!, scale = mdhd.getUint32(mdhd.getUint8(0) ? 20 : 12);
      const stts = child(child(child(mdia, 'minf')!, 'stbl')!, 'stts')!;
      let frames = 0, ticks = 0;
      for (let i = 0; i < stts.getUint32(4); i++) { const n = stts.getUint32(8 + i * 8); frames += n; ticks += n * stts.getUint32(12 + i * 8); }
      if (frames > 1 && ticks && scale) { info.frames = frames; info.frameStep = ticks / scale / frames; }
    }
    // Text labels such as title, comment or location. The encoder name that every program writes is ignored.
    const udta = child(moov, 'udta');
    if (udta) for (const b of boxes(udta)) {
      if (b.type.charCodeAt(0) === 0xa9 && b.type !== '\xa9too' && b.type !== '\xa9swr') info.labels = true;
      if (b.type === 'meta') { const ilst = boxes(new DataView(b.view.buffer, b.view.byteOffset + 4, b.view.byteLength - 4)).find(x => x.type === 'ilst'); if (ilst && boxes(ilst.view).some(x => x.type !== '\xa9too')) info.labels = true; }
    }
  } catch { /* An unusual header. Playback decides whether the clip is usable. */ }
  return info;
}
const name = (v: DataView, p: number) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
function boxes(v: DataView): { type: string; view: DataView }[] {
  const out = [];
  for (let p = 0; p + 8 <= v.byteLength;) { const size = v.getUint32(p); if (size < 8 || p + size > v.byteLength) break; out.push({ type: name(v, p + 4), view: new DataView(v.buffer, v.byteOffset + p + 8, size - 8) }); p += size; }
  return out;
}
const child = (v: DataView, type: string) => boxes(v).find(b => b.type === type)?.view;

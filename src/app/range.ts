/** Serves a complete stored file, or the part a video player asks for. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  // Several ranges in one request are legal to ignore. The full file is returned.
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number, end: number;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; if (Number(m[2]) === 0) return 'invalid'; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  return start > end || start >= size ? 'invalid' : { start, end };
}

export async function respondWithRange(stored: Response, header: string | null): Promise<Response> {
  const blob = await stored.blob();
  const type = stored.headers.get('content-type') ?? 'application/octet-stream';
  const range = parseRange(header, blob.size);
  const base = { 'content-type': type, 'accept-ranges': 'bytes' };
  if (range === 'invalid') return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${blob.size}` } });
  if (!range) return new Response(blob, { status: 200, headers: { ...base, 'content-length': String(blob.size) } });
  const { start, end } = range;
  return new Response(blob.slice(start, end + 1, type), {
    status: 206,
    headers: { ...base, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${blob.size}` },
  });
}

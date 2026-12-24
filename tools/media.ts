/** All FFprobe and FFmpeg calls. Everything runs locally. */
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { promisify } from 'node:util';
import { PlainError } from './library.ts';

const run = promisify(execFile);
const FF = process.env.FFMPEG ?? 'ffmpeg';
const FP = process.env.FFPROBE ?? 'ffprobe';

async function exec(bin: string, args: string[]) {
  try { return await run(bin, args, { maxBuffer: 1 << 28 }); }
  catch (e) {
    const err = e as NodeJS.ErrnoException & { stderr?: string };
    if (err.code === 'ENOENT') throw new PlainError(`${bin} is not installed. Install FFmpeg, which includes ffprobe, and try again.`);
    throw new Error(err.stderr?.trim().split('\n').slice(-4).join('\n') || err.message);
  }
}
export const ffmpeg = (args: string[]) => exec(FF, ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args]);

export interface Probe {
  codec: string; profile: string; pixFmt: string; width: number; height: number;
  codedWidth: number; codedHeight: number; sar: string; rotation: number; range: string;
  interlaced: boolean; duration: number; bitrate: number; hasAudio: boolean; extraStreams: number;
  tags: Record<string, string>;
}

interface RawStream {
  index: number; codec_type: string; codec_name?: string; profile?: string; pix_fmt?: string; width?: number; height?: number;
  coded_width?: number; coded_height?: number; sample_aspect_ratio?: string; field_order?: string; color_range?: string;
  duration?: string; bit_rate?: string; tags?: Record<string, string>; disposition?: { attached_pic?: number }; side_data_list?: { rotation?: number }[];
}

/** Container tags that carry no information about the source. */
const HARMLESS = new Set(['major_brand', 'minor_version', 'compatible_brands', 'language', 'handler_name', 'vendor_id']);

export async function probe(file: string): Promise<Probe> {
  const { stdout } = await exec(FP, ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', file]);
  const j = JSON.parse(stdout) as { streams?: RawStream[]; chapters?: { tags?: Record<string, string> }[]; format?: { duration?: string; bit_rate?: string; tags?: Record<string, string> } };
  const streams = j.streams ?? [];
  const v = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v?.width || !v.height) throw new Error('The file has no readable video track.');
  const tags: Record<string, string> = {};
  const add = (where: string, t?: Record<string, string>) => {
    for (const [k, val] of Object.entries(t ?? {})) {
      const boring = HARMLESS.has(k.toLowerCase()) && !(k === 'handler_name' && !/^(VideoHandler|SoundHandler|Core Media (Video|Audio))$/.test(val));
      if (!boring) tags[`${where}: ${k}`] = val;
    }
  };
  add('file', j.format?.tags);
  streams.forEach(s => add(`track ${s.index} (${s.codec_type})`, s.tags));
  (j.chapters ?? []).forEach((c, i) => add(`chapter ${i + 1}`, c.tags));
  return {
    codec: v.codec_name ?? '', profile: v.profile ?? '', pixFmt: v.pix_fmt ?? '', width: v.width, height: v.height,
    codedWidth: v.coded_width || v.width, codedHeight: v.coded_height || v.height,
    sar: v.sample_aspect_ratio && v.sample_aspect_ratio !== '0:1' ? v.sample_aspect_ratio : '1:1',
    rotation: v.side_data_list?.find(s => s.rotation)?.rotation ?? 0,
    range: v.color_range ?? 'unknown',
    interlaced: !['progressive', 'unknown', undefined].includes(v.field_order),
    duration: Number(v.duration ?? j.format?.duration ?? 0), bitrate: Number(v.bit_rate ?? j.format?.bit_rate ?? 0),
    hasAudio: streams.some(s => s.codec_type === 'audio'),
    extraStreams: streams.length - 1 - (streams.some(s => s.codec_type === 'audio') ? 1 : 0),
    tags,
  };
}

/** Start time of every displayed frame, measured from the first. */
export async function frameTimes(file: string, input: string[] = []): Promise<number[]> {
  const { stdout } = await exec(FP, ['-v', 'error', ...input, '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', file]);
  const t = stdout.split('\n').map(l => parseFloat(l)).filter(Number.isFinite);
  const t0 = t[0] ?? 0;
  return t.map(x => +(x - t0).toFixed(6));
}

/** Edit lists can hide frames that are still inside the file. Hidden frames could contain identifiers. */
export async function hiddenFrames(file: string, shown: number): Promise<number> {
  if (!/\.(mp4|mov|m4v)$/i.test(file)) return 0;
  return Math.max(0, (await frameTimes(file, ['-ignore_editlist', '1'])).length - shown);
}

export interface Box { x: number; y: number; w: number; h: number }
export function parseBox(text: string, p: { width: number; height: number }): Box {
  const m = /^(\d+):(\d+):(\d+):(\d+)$/.exec(text.trim());
  if (!m) throw new PlainError(`"${text}" is not an area. Use x:y:width:height, such as 0:0:640:40.`);
  const [x, y, w, h] = m.slice(1).map(Number) as [number, number, number, number];
  if (w < 1 || h < 1 || x + w > p.width || y + h > p.height) throw new PlainError(`Area ${text} does not fit inside the ${p.width}x${p.height} picture.`);
  return { x, y, w, h };
}
export const parseBoxes = (text: string, p: { width: number; height: number }) => text.split(';').map(s => s.trim()).filter(Boolean).map(s => parseBox(s, p));

/** Masks are drawn in source coordinates before the crop. Odd sizes gain one black pixel rather than being rescaled. */
export function filters(p: Probe, crop: Box | null, masks: Box[]): string {
  return [
    ...masks.map(b => `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=black:t=fill`),
    ...(crop ? [`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}:exact=1`] : []),
    'pad=ceil(iw/2)*2:ceil(ih/2)*2',
    `scale=in_range=${p.range === 'pc' || p.pixFmt.startsWith('yuvj') ? 'full' : 'auto'}:out_range=limited:flags=accurate_rnd+full_chroma_int`,
    'format=yuv420p',
  ].join(',');
}

const CLEAN = ['-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-movflags', '+faststart', '-video_track_timescale', '90000'];
/** Drops H.264 side messages, which can hold encoder strings or captions. */
const NO_SEI = ['-bsf:v', 'filter_units=remove_types=6'];

export async function encode(src: string, out: string, vf: string, crf: number) {
  const raw = `${out}.encoding.mp4`;
  await ffmpeg(['-i', src, ...CLEAN, '-vf', vf, '-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf),
    '-profile:v', 'high', '-bf', '0', '-g', '15', '-color_range', 'tv', '-f', 'mp4', raw]);
  // The encoder writes its own name into the track. A second pass without recompression removes it.
  try { await streamCopy(raw, out); } finally { rmSync(raw, { force: true }); }
}
export const streamCopy = (src: string, out: string) => ffmpeg(['-i', src, ...CLEAN, '-c:v', 'copy', ...NO_SEI, '-f', 'mp4', out]);

/** Why a file cannot be copied without recompression. Empty means it can. */
export function reencodeReasons(p: Probe, edited: boolean, hidden: number): string[] {
  const r: string[] = [];
  if (edited) r.push('crop or mask requested');
  if (p.codec !== 'h264') r.push(`codec is ${p.codec}`);
  if (p.pixFmt !== 'yuv420p') r.push(`pixel format is ${p.pixFmt}`);
  if (!/Baseline|Main|^High$/.test(p.profile)) r.push(`H.264 profile is ${p.profile}`);
  if (p.interlaced) r.push('video is interlaced');
  if (p.rotation) r.push('video relies on a rotation flag');
  if (hidden) r.push(`${hidden} hidden frames are stored outside the visible clip`);
  if (p.codedWidth - p.width >= 16 || p.codedHeight - p.height >= 16) r.push('hidden picture area is stored outside the visible frame');
  if (p.bitrate > 25e6) r.push('bitrate is too high for phones');
  return r;
}

/** Mean structural similarity against the source after the same crop and masks. 1 means identical. */
export async function ssim(src: string, out: string, vf: string): Promise<number> {
  const { stderr } = await exec(FF, ['-hide_banner', '-nostdin', '-v', 'info', '-i', src, '-i', out, '-lavfi', `[0:v]${vf},settb=AVTB,setpts=N[a];[1:v]settb=AVTB,setpts=N[b];[a][b]ssim`, '-f', 'null', '-']);
  return Number(/SSIM.*Y:([\d.]+)/.exec(stderr)?.[1] ?? NaN);
}

/** Problems with timing between the source and the export. */
export function compareTiming(a: number[], b: number[]): string[] {
  if (a.length !== b.length) return [`Source has ${a.length} frames and the teaching copy has ${b.length}.`];
  const worst = a.reduce((m, t, i) => Math.max(m, Math.abs(t - b[i]!)), 0);
  return worst > 0.002 ? [`Frame timing moved by up to ${(worst * 1000).toFixed(1)} ms.`] : [];
}

/** Checks that nothing except one silent, untagged video track is left. */
export async function checkClean(file: string): Promise<string[]> {
  const p = await probe(file);
  const out: string[] = [];
  if (p.hasAudio) out.push('Audio is still present.');
  if (p.extraStreams) out.push('Extra tracks are still present.');
  const tags = Object.keys(p.tags);
  if (tags.length) out.push(`Metadata is still present: ${tags.join(', ')}.`);
  if (p.codec !== 'h264' || p.pixFmt !== 'yuv420p') out.push('The file is not broadly compatible H.264.');
  return out;
}

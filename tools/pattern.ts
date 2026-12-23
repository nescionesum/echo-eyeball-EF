/**
 * Draws a moving geometric pattern with a readable frame number, for tests.
 * It is not an echocardiogram and does not imitate one.
 */
import { spawn } from 'node:child_process';

const FONT: Record<string, string> = {
  A: '01110100011000111111100011000110001', C: '01111100001000010000100001000001111', E: '11111100001000011110100001000011111',
  F: '11111100001000011110100001000010000', I: '11111001000010000100001000010011111', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001110011010110011100011000110001', O: '01110100011000110001100011000101110',
  R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', X: '10001100010101000100010101000110001', '-': '00000000000000011111000000000000000', ' ': '0'.repeat(35),
  0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111',
  3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100',
};

export interface PatternOptions { width?: number; height?: number; frames?: number; fps?: number; seed?: number; label?: string; args?: string[] }

export async function drawPattern(out: string, o: PatternOptions = {}): Promise<void> {
  const { width: W = 480, height: H = 360, frames = 45, fps = 30, seed = 1, label = 'TEST FIXTURE - NONCLINICAL', args = [] } = o;
  const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-',
    ...(args.length ? args : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'veryfast']), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const text = (b: Uint8Array, s: string, x0: number, y0: number, k: number) => {
    [...s].forEach((ch, i) => [...(FONT[ch] ?? FONT[' ']!)].forEach((on, j) => {
      if (on === '1') for (let y = 0; y < k; y++) b.fill(235, (y0 + (j / 5 | 0) * k + y) * W + x0 + (i * 6 + j % 5) * k, (y0 + (j / 5 | 0) * k + y) * W + x0 + (i * 6 + j % 5 + 1) * k);
    }));
  };
  for (let f = 0; f < frames; f++) {
    const b = new Uint8Array(W * H);
    const half = 42 + 5 * seed + 30 * Math.cos(2 * Math.PI * f / frames);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.abs(x - W / 2) + Math.abs(y - H / 2);
      b[y * W + x] = Math.abs(d - half) < 5 ? 200 : ((x >> 5) + (y >> 5) + seed) % 2 ? 44 : 30;
    }
    text(b, label, 14, 14, 2);
    text(b, `FRAME ${String(f + 1).padStart(3, '0')}`.replace(/[^A-Z0-9 -]/g, ''), 14, H - 34, 3);
    if (!p.stdin.write(b)) await new Promise(r => p.stdin.once('drain', r));
  }
  p.stdin.end();
  await new Promise<void>((res, rej) => p.on('close', c => c ? rej(new Error(`ffmpeg exited with ${c}`)) : res()));
}

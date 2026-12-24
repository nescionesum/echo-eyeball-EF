/**
 * Draws simulated A4C and PSAX loops, adapted from reference/Eyeball-EF-Lab-simulator.html.
 * The motion is calibrated so that the EF label equals the single-plane disk EF of the outline drawn in A4C.
 */
import type { SimPattern } from '../shared/model.ts';

export interface SimSpec { view: 'A4C' | 'PSAX'; ef: number; pattern: SimPattern }
const W = 520, H = 380, P = Math.PI, { sin, cos, abs, min, max, sqrt, exp } = Math;
export const SIM_SECONDS = 0.975, SIM_ES = 0.38;
type Pt = [number, number];

/** Left and right LV walls in A4C, from apex to annulus. a is the inward motion at this moment. */
function walls(a: number, pattern: SimPattern): [Pt[], Pt[]] {
  const b = a * 0.41, ap = pattern === 'apical_akinesis' ? 0 : pattern === 'apical_dyskinesis' ? -0.5 : null;
  const side = (k: number) => Array.from({ length: 49 }, (_, i): Pt => {
    const u = i / 48, t = u * u, r = ap === null ? 1 : ap + (1 - ap) * min(1, max(0, (t - 0.2) * 2.6));
    return [279 + 23 * t + k * (65 * sqrt(sin(t * 1.68)) * (1 - 0.22 * t ** 5)) * (1 - a * r), 57 + (180 + 5 * k) * t * (1 - b * r) + a * (ap ?? 1) * 12 * (1 - t)];
  });
  return [side(-1), side(1)];
}

/** Volume by the single-plane method of disks, in arbitrary units. */
function diskVolume([l, r]: [Pt[], Pt[]]): number {
  const outline = [...l].reverse().concat(r), apex = l[0]!, base: Pt = [(l[48]![0] + r[48]![0]) / 2, (l[48]![1] + r[48]![1]) / 2];
  const length = Math.hypot(base[0] - apex[0], base[1] - apex[1]), ux = (base[0] - apex[0]) / length, uy = (base[1] - apex[1]) / length, n = 100;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = (i + 0.5) / n * length, x: number[] = [];
    for (let j = 1; j < outline.length; j++) {
      const p = outline[j - 1]!, q = outline[j]!, f = (z: Pt) => (z[0] - apex[0]) * ux + (z[1] - apex[1]) * uy - d, a = f(p), b = f(q);
      if (a * b < 0) { const t = a / (a - b); x.push((p[1] + t * (q[1] - p[1]) - apex[1]) * ux - (p[0] + t * (q[0] - p[0]) - apex[0]) * uy); }
    }
    if (x.length > 1) sum += (max(...x) - min(...x)) ** 2 * length / n;
  }
  return sum;
}
export const outlineEF = (motion: number) => 100 * (1 - diskVolume(walls(motion, 'uniform')) / diskVolume(walls(0, 'uniform')));
const solved = new Map<number, number>();
/** The inward motion at end-systole that gives this EF. */
export function motionFor(ef: number): number {
  let m = solved.get(ef);
  if (m === undefined) { let lo = 0, hi = 0.8; for (let i = 0; i < 24; i++) { m = (lo + hi) / 2; if (outlineEF(m) < ef) lo = m; else hi = m; } solved.set(ef, m!); }
  return m!;
}

/* ---------- Drawing ---------- */

interface Kit { buf: CanvasRenderingContext2D; out: ImageData; grid: Float32Array; points: number[]; f: Record<'fine' | 'salt' | 'mid' | 'cloud' | 'warp' | 'haze', Float32Array> }
let kit: Kit | null = null;
function getKit(): Kit {
  if (kit) return kit;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const buf = c.getContext('2d', { willReadFrequently: true })!, grid = new Float32Array(W * H), points: number[] = [];
  const field = (sx: number, sy: number) => {
    const w = Math.ceil(W / sx) + 1, n = Float32Array.from({ length: w * (Math.ceil(H / sy) + 1) }, () => Math.random() * 2 - 1);
    return grid.map((_, i) => { let x = (i % W) / sx, y = (i / W | 0) / sy; const j = (y | 0) * w + (x | 0); x %= 1; y %= 1; return (n[j]! * (1 - x) + n[j + 1]! * x) * (1 - y) + (n[j + w]! * (1 - x) + n[j + w + 1]! * x) * y; });
  };
  const f = { fine: field(2.9, 1.3), salt: field(1, 1), mid: field(6, 3), cloud: field(13, 9), warp: field(18, 12), haze: field(33, 27) };
  for (let i = 0; i < grid.length; i++) {
    const x = i % W - 260, y = (i / W | 0) + 6, r = Math.hypot(x, y);
    if (r < 378 && r > 25 && abs(x) < y * 0.94) { points.push(i); const a = Math.atan2(x, y); grid[i] = (0.92 + 0.13 * cos(13 * a) + 0.1 * sin(39 * a) + 0.04 * sin(215 * a)) * min(1, (378 - r) * 0.13, (y * 0.94 - abs(x)) * 0.18, (r - 25) * 0.3); }
  }
  return kit = { buf, out: buf.createImageData(W, H), grid, points, f };
}

const line = (a: Pt[]) => { const p = new Path2D(); a.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); return p; };
function anatomy(g: CanvasRenderingContext2D, s: number, o: number, spec: SimSpec, paint: boolean): Path2D {
  const a = s * motionFor(spec.ef);
  const grey = (t: number) => `rgb(${t},${t},${t})`;
  const ink = (d: string | Path2D, w: number, v: number, fill = 0) => { const p = typeof d === 'string' ? new Path2D(d) : d; if (fill) { g.fillStyle = grey(fill); g.fill(p); } if (w) { g.lineWidth = w; g.strokeStyle = grey(v); g.stroke(p); } };
  const oval = (x: number, y: number, rx: number, ry: number, angle: number, v: number) => { const p = new Path2D(); p.ellipse(x, y, rx, ry, angle, 0, P * 2); ink(p, 0, 0, v); };
  if (paint) {
    g.fillStyle = '#303030'; g.fillRect(0, 0, W, H); g.lineCap = g.lineJoin = 'round';
    ink('M52 68 Q265 -18 496 72', 55, 91); ink('M165 54 Q245 34 370 52', 5, 161); ink('M0 272 Q230 413 516 270', 9, 98);
  }
  if (spec.view === 'A4C') {
    const [l, r] = walls(a, spec.pattern), [x, y] = l[48]!, [u, v] = r[48]!, [m, n] = r[32]!, lv = line([...l].reverse().concat(r));
    if (paint) {
      const z = y - 14, h = 141 + 20 * s;
      ink(`M252 89Q193 98 155 155Q${h - 12} 184 ${h} ${z}C92 242 77 320 165 327Q228 334 242 298L${x - 8} ${z}Q251 135 252 89`, 17, 88, 15);
      ink(`M${x} ${y}Q223 322 269 344Q334 376 371 309Q384 267 ${u} ${v}`, 17, 97, 14); ink(`M${x} ${y}Q223 322 269 344Q334 376 371 309Q384 267 ${u} ${v}`, 5, 162);
      ink(`M${h - 22} 240Q80 331 191 335 M${h - 12} ${z - 5} Q157 143 205 105`, 6, 137);
      ink(`M${h} ${z} q10 ${-27 * o - 7} ${36 - 25 * o} ${-6 - 19 * o} M${x - 15} ${z + 6} q-11 -8 ${h + 36 - x + 15 + 26 * o} ${-12 - o * 22} M163 148L215 174`, 5, 150);
      ink(lv, 45 + 23 * a, 110, 10); ink(lv, 36 + 23 * a, 92); ink(lv, 23 + 25 * a, 75); ink(lv, 0, 0, 13); ink(lv, 5, 134);
      ink(`M${x} ${y} Q${x + 14} ${y - 4 - o * 26} ${x + (u - x) * 0.57 - o * 25} ${y - 7 - o * 38} M${u} ${v} Q${u - 9} ${v - 11} ${x + (u - x) * 0.57 + o * 22} ${y - 7 - o * 25}`, 6, 211);
      oval(m - 5, n + 14, 12, 24, -0.29, 105); ink(`M${m - 7} ${n + 12}L${u - 22} ${v - 15} M${m - 8} ${n + 20}L${u - 26} ${v - 9}`, 2, 112);
    }
    return lv;
  }
  const weak = spec.pattern === 'septal_hypokinesis' ? -1 : spec.pattern === 'lateral_hypokinesis' ? 1 : 0;
  const ring = (pad = 0) => line(Array.from({ length: 101 }, (_, i): Pt => {
    const q = i * P / 50, c = cos(q), d = sin(q), k = 1 - max(0, weak * (c * 0.8 + d * 0.6)) * 0.7;
    const rad = 76 * (1 - a * k) + pad * (1 + 0.86 * a * k) + 1.8 * sin(5 * q + s) + 1.7 * cos(7 * q) + 1.3 * sin(q * 12);
    return [268 + c * rad, 202 + d * rad * 0.98];
  }));
  const lv = ring();
  if (paint) {
    ink(`M149 215Q97 154 172 87Q231 ${32 + 15 * s} 322 ${89 + 8 * s}L265 170L181 234Z`, 17, 105, 8); ink('M121 274 Q234 400 394 274', 12, 161);
    ink(ring(26), 6, 136, 102); ink(ring(17), 10, 76); ink(lv, 5, 142, 14);
    for (const q of [0.77, 2.19]) { const r = 60 * (1 - a); oval(268 + r * cos(q), 202 + r * sin(q), 17 + a * 4, 12 + a * 4, q, 142); }
  }
  return lv;
}

function draw(ctx: CanvasRenderingContext2D, spec: SimSpec, t: number, outline: boolean) {
  const { buf: g, out, grid, points, f } = getKit(), a4c = spec.view === 'A4C';
  const s = t < SIM_ES ? 0.5 - 0.5 * cos(P * t / SIM_ES) : t < 0.73 ? 0.59 + 0.41 * cos(P * (t - SIM_ES) / 0.35) : 0.09 + 0.09 * cos(P * (t - 0.73) / 0.27);
  const o = t < 0.42 ? 0 : min(1, exp(-(((t - 0.55) / 0.10) ** 2)) + 0.66 * exp(-(((t - 0.89) / 0.08) ** 2)));
  const path = anatomy(g, s, o, spec, true), src = g.getImageData(0, 0, W, H).data, d = out.data, still = spec.pattern !== 'uniform';
  for (const i of points) {
    const row = i / W | 0, x = i % W - (a4c ? 293 : 268), y = row - (a4c ? 67 : 202);
    let u = s * spec.ef * 0.0043 * min(1, max(0, (245 - abs(x)) / 100), max(0, (367 - row) / 100));
    if (a4c && still) u *= min(1, max(spec.pattern === 'apical_akinesis' ? 0 : -0.4, (y - 32) / 60));
    if (!a4c) u *= min(1, max(0, (205 - abs(y)) / 95));
    let j = i + Math.round(x * u + 2 * f.warp[i]!) + W * Math.round(y * u * (a4c ? 0.48 : 1));
    if (j < 0 || j >= grid.length || abs(j % W - i % W) > 100) j = i;
    let a = i + Math.round(f.warp[j]! * 7 + 3 * f.mid[j]!) + W * Math.round(f.cloud[j]! * 4.2 + 2 * f.mid[j]!);
    if (a < W + 4 || a > grid.length - W - 5 || abs(a % W - i % W) > 50) a = i;
    const k = a * 4, b = (src[k]! * 2 + src[k - 4]! + src[k + 4]! + src[k - W * 4]! + src[k + W * 4]! + src[k - 12]! + src[k + 12]!) / 8;
    const c = (b * (0.87 + f.cloud[j]! * 0.42 + f.haze[j]! * 0.48 + f.mid[j]! * 0.6 + f.fine[j]! * 0.74 + f.salt[j]! * 0.32) + 9 * f.fine[i]! - 5) * grid[i]!;
    d[i * 4] = c * 0.96; d[i * 4 + 1] = c; d[i * 4 + 2] = c * 1.045; d[i * 4 + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  ctx.fillStyle = '#030609'; ctx.fillRect(0, 0, W, H);
  ctx.filter = 'blur(.65px)'; ctx.drawImage(g.canvas, 0, 0); ctx.filter = 'none';
  if (outline) {
    ctx.lineWidth = 1.8; ctx.strokeStyle = '#ffcb7d'; ctx.setLineDash([5, 4]); ctx.stroke(anatomy(g, 0, 0, spec, false));
    ctx.setLineDash([]); ctx.strokeStyle = '#50ffe4'; ctx.stroke(path);
  }
}

/** Behaves like the parts of a video element that the player uses. */
export class SimLoop {
  readonly duration = SIM_SECONDS;
  playbackRate = 1;
  paused = true;
  outline = false;
  private time = 0;
  private id = 0;
  private ctx: CanvasRenderingContext2D;
  private spec: SimSpec;
  private on: { play(): void; pause(): void; seeked(): void };
  constructor(canvas: HTMLCanvasElement, spec: SimSpec, on: { play(): void; pause(): void; seeked(): void }) { canvas.width = W; canvas.height = H; this.ctx = canvas.getContext('2d')!; this.spec = spec; this.on = on; this.redraw(); }
  get currentTime() { return this.time; }
  set currentTime(t: number) { this.time = Math.min(Math.max(0, t), SIM_SECONDS - 0.001); this.redraw(); this.on.seeked(); }
  redraw() { draw(this.ctx, this.spec, this.time / SIM_SECONDS, this.outline); }
  async play() {
    if (!this.paused) return;
    this.paused = false; this.on.play();
    let last = performance.now();
    const tick = (now: number) => {
      if (this.paused) return;
      if (now - last >= 31) { if (!document.hidden) { this.time = (this.time + min(65, now - last) / 1000 * this.playbackRate) % SIM_SECONDS; this.redraw(); } last = now; }
      this.id = requestAnimationFrame(tick);
    };
    this.id = requestAnimationFrame(tick);
  }
  pause() { if (this.paused) return; this.paused = true; cancelAnimationFrame(this.id); this.on.pause(); }
}

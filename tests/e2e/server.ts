import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test as base, type Page } from '@playwright/test';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' };

/** A static server that can misbehave on request. */
export class TestServer {
  dir = 'a';
  /** Paths containing this text fail partway through the transfer. */
  drop = '';
  delay = 0;
  /** Serves a new service worker whose shell cannot be installed. */
  brokenUpdate = false;
  /** Sends unreadable data instead of clips. */
  corrupt = false;
  log: string[] = [];
  url = '';
  private server: Server;
  constructor() {
    this.server = createServer((req, res) => void this.handle(req.url ?? '/', req.headers.range, res));
  }
  async start() { await new Promise<void>(r => this.server.listen(0, '127.0.0.1', r)); this.url = `http://localhost:${(this.server.address() as AddressInfo).port}/`; return this; }
  /** Drops every connection, which is what losing the network looks like to a page and its service worker. */
  async stop() { if (!this.server.listening) return; this.server.closeAllConnections(); await new Promise(r => this.server.close(r)); }
  private async handle(url: string, range: string | undefined, res: import('node:http').ServerResponse) {
    let p = decodeURIComponent(url.replace(/[?#].*$/, '')).slice(1) || 'index.html';
    this.log.push(p);
    const file = path.join(import.meta.dirname, '../../build/e2e', this.dir, path.normalize('/' + p));
    if (!existsSync(file) || !statSync(file).isFile() || (this.brokenUpdate && p === 'app.webmanifest')) { res.writeHead(404).end(); return; }
    let body: Buffer = readFileSync(file);
    if (this.brokenUpdate && p === 'sw.js') body = Buffer.from(body.toString() + '\n// new version');
    if (this.corrupt && p.endsWith('.mp4')) body = Buffer.from('broken');
    if (this.delay && p.startsWith('content/media')) await new Promise(r => setTimeout(r, this.delay));
    const head = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    if (this.drop && p.includes(this.drop)) { res.writeHead(200, { ...head, 'content-length': body.length }); res.write(body.subarray(0, body.length >> 1)); setTimeout(() => res.destroy(), 20); return; }
    const m = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
    if (m) { const s = +m[1]!, e = m[2] ? Math.min(+m[2], body.length - 1) : body.length - 1; res.writeHead(206, { ...head, 'content-length': e - s + 1, 'content-range': `bytes ${s}-${e}/${body.length}` }).end(body.subarray(s, e + 1)); return; }
    res.writeHead(200, { ...head, 'content-length': body.length }).end(body);
  }
}

export const test = base.extend<{ server: TestServer; problems: string[] }>({
  server: async ({}, use) => { const s = await new TestServer().start(); await use(s); await s.stop().catch(() => {}); },
  problems: [async ({ page }, use) => { const list: string[] = []; page.on('pageerror', e => list.push(e.message)); page.on('console', m => { if (m.type() === 'error' && /Content Security|Refused/.test(m.text())) list.push(m.text()); }); await use(list); base.expect(list).toEqual([]); }, { auto: true }],
});
export const expect = base.expect;

export const videoState = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => ({ t: v.currentTime, w: v.videoWidth, paused: v.paused, rate: v.playbackRate, muted: v.muted, loop: v.loop }));
export const settings = (page: Page, s: object) => page.addInitScript(x => { if (!localStorage.getItem('ef.settings.v1')) localStorage.setItem('ef.settings.v1', JSON.stringify(x)); }, s);
export async function startRound(page: Page, s: object, url: string) {
  await settings(page, s); await page.goto(url + '#/guess');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('button', { name: /^Submit/ })).toBeEnabled();
}

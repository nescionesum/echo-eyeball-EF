import type { Page } from '@playwright/test';
import { expect, test, videoState } from './server.ts';

const open = async (page: Page) => page.getByRole('button', { name: /Offline use|Ready offline|Downloading/ }).click();
const install = async (page: Page) => { await open(page); await page.getByRole('button', { name: /^Download for offline use \(/ }).click(); await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible(); };
const close = (page: Page) => page.getByRole('button', { name: 'Close' }).click();
const shown = async (page: Page) => (await page.locator('.case-list b').first().waitFor(), page.evaluate(() => [...document.querySelectorAll('.case-list b')].map(b => b.textContent)));

test('starts and seeks with the server gone', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await install(page); await close(page);
  await server.stop();
  await page.goto(server.url + '#/explore');
  await expect(page.getByRole('button', { name: 'Ready offline' })).toBeAttached();
  for (const ef of ['25%', '52%', '61%']) {
    await page.locator('.case-list button', { hasText: ef }).click();
    await expect.poll(async () => (await videoState(page)).w).toBe(320);
    await page.getByLabel('Scrub through the loop').fill('700'); await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(0.7, 2);
    await page.getByLabel('Scrub through the loop').fill('200'); await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(0.2, 2);
  }
  const r = await page.evaluate(async () => { const src = document.querySelector('video')!.src; const x = await fetch(src, { headers: { range: 'bytes=10-19' } }); return [x.status, x.headers.get('content-range'), (await x.arrayBuffer()).byteLength]; });
  expect(r[0]).toBe(206); expect(r[1]).toMatch(/^bytes 10-19\/\d+$/); expect(r[2]).toBe(10);
});

test('an interrupted download is not called ready, and continues later', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await open(page);
  const files = (await (await fetch(server.url + 'content/manifest.json')).json()).assets.filter((a: { path: string }) => a.path.endsWith('.mp4')).map((a: { path: string }) => a.path) as string[];
  server.drop = files.at(-1)!;
  await page.getByRole('button', { name: /^Download for offline use \(/ }).click();
  await expect(page.getByRole('alert')).toContainText('interrupted'); await expect(page.getByText('Ready offline')).toHaveCount(0);
  server.drop = ''; server.log = [];
  await page.getByRole('button', { name: /^Download for offline use/ }).click(); await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible();
  expect(server.log).not.toContain(`content/${files[0]}`);
});

test('a download can be cancelled', async ({ page, server }) => {
  server.delay = 400; await page.goto(server.url + '#/regional'); await open(page);
  await page.getByRole('button', { name: /^Download for offline use \(/ }).click(); await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert')).toContainText('cancelled');
});

test('low storage is explained before downloading', async ({ page, server }) => {
  await page.addInitScript(() => { navigator.storage.estimate = async () => ({ quota: 1000, usage: 900 }); });
  await page.goto(server.url + '#/regional'); await open(page); await page.getByRole('button', { name: /^Download for offline use \(/ }).click();
  await expect(page.getByRole('alert')).toContainText('Not enough space');
});

test('cleared and damaged storage are noticed and repaired', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await install(page);
  await page.evaluate(async () => { const c = await caches.open('ef-media-v1'); const k = (await c.keys()).find(r => r.url.endsWith('.mp4'))!; await c.delete(k); });
  await page.reload(); await open(page); await page.getByRole('button', { name: 'Repair offline copy' }).click(); await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible();
  await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
  await page.reload(); await open(page); await expect(page.getByText('The browser cleared your offline copy')).toBeVisible();
  await page.getByRole('button', { name: /^Download for offline use/ }).click(); await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove offline copy' }).click(); await expect(page.getByRole('button', { name: /^Download for offline use/ })).toBeVisible();
});

test('a failed update keeps the old set, and a finished one keeps old results', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await install(page); await close(page);
  await page.evaluate(() => localStorage.setItem('ef.history.v1', JSON.stringify({ version: 1, regional: [], ef: [{ id: '1', at: '2026-01-01T00:00:00Z', roundId: 'r', practice: 'multi', studyId: 'K7Q9', studyVersion: 'old', contentVersion: 'v-a', reference: { type: 'exact', value: 52 }, response: { kind: 'estimate', value: 47 } }] })));
  server.dir = 'b'; server.drop = 'content/index.json';
  await page.reload(); expect(await shown(page)).toContain('52%');
  await open(page); await page.getByRole('button', { name: 'Update offline copy' }).click(); await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible(); await close(page); expect(await shown(page)).toContain('52%');
  server.drop = ''; await open(page); await page.getByRole('button', { name: 'Update offline copy' }).click(); await expect(page.getByRole('button', { name: 'Update offline copy' })).toHaveCount(0);
  await expect(page.locator('dialog').getByText('Ready offline.')).toBeVisible(); await close(page);
  expect(await shown(page)).toContain('48%'); expect(await shown(page)).not.toContain('52%');
  await page.goto(server.url + '#/progress'); await expect(page.getByRole('row', { name: /Within ±5 points 1 of 1/ })).toBeVisible();
  await page.getByText('Recent attempts').click(); await expect(page.getByText('Case since updated')).toBeVisible(); await expect(page.locator('.history')).toContainText('52%');
});

test('a broken app update leaves the working version in place', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await install(page);
  server.brokenUpdate = true;
  await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; await r.update().catch(() => {}); await new Promise(x => setTimeout(x, 500)); });
  await server.stop(); await page.reload(); await expect(page.locator('.case-list button').first()).toBeVisible();
});

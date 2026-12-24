import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { writeZip } from '../../tools/zip-write.ts';
import { expect, settings, startRound, test, videoState } from './server.ts';

const build = path.join(import.meta.dirname, '../../build'), video = (n: string) => readFileSync(path.join(build, 'e2e', `${n}.mp4`));
const zip = (files: Record<string, string | Uint8Array>, name = 'My cases.zip') => ({ name, mimeType: 'application/zip', buffer: Buffer.from(writeZip(files)) });
const pack = (ef: string, more: Record<string, string | Uint8Array> = {}) => zip({
  'pack.txt': 'Pack: Ward teaching\nPack ID: ward', 'Case 1/case.txt': `Title: Secret title\nEF: ${ef}\nRWMA: apical = akinesis\nOther segments: normal\nValve: MR = severe\nTeaching: Secret pearl`, 'Case 1/a4c.mp4': video('one'), 'Case 1/plax.mp4': video('two'), ...more,
});
const add = async (page: Page, file: ReturnType<typeof zip>) => { await page.getByTestId('pack-file').setInputFiles(file); await page.getByRole('button', { name: 'Add to this device' }).click(); await expect(page.getByText(/^Added/)).toBeVisible(); };
const history = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ef.history.v1') ?? '{"ef":[],"regional":[]}'));
const html = (page: Page) => page.evaluate(() => document.documentElement.outerHTML + location.href);
test.beforeEach(({ server }) => { server.dir = 'app'; });

test('simulated round: labeled, hides the EF, and is tallied apart', async ({ page, server }) => {
  await startRound(page, { practice: 'multi', length: 5, step: 1 }, server.url);
  await expect(page.getByText('Simulated', { exact: true })).toBeVisible();
  const round = await page.evaluate(() => JSON.parse(localStorage.getItem('ef.round.v1')!)); const ef = +round.items[0].studyId.slice(4);
  expect(await html(page)).not.toMatch(new RegExp(`sim-|Model EF|LV outline${ef === 50 ? '' : `|\\b${ef}\\s*%`}`));
  const frame = () => page.locator('.screen canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL().length + c.toDataURL().slice(5000, 9000));
  const a = await frame(); await expect.poll(frame).not.toBe(a);
  await page.getByRole('button', { name: 'End-systole' }).click(); await expect(page.getByTestId('play-state')).toHaveText('End-systole');
  const b = await frame(); await page.waitForTimeout(150); expect(await frame()).toBe(b);
  await page.getByRole('button', { name: /^PSAX-MID/ }).click(); await expect(page.getByTestId('play-state')).toHaveText('Playing');
  await page.getByRole('button', { name: 'Submit 50%' }).click();
  await expect(page.getByTestId('reported')).toHaveText(`${ef}%`); await expect(page.getByText('Model EF', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'LV outline' }).click(); await expect(page.getByRole('button', { name: 'LV outline' })).toHaveAttribute('aria-pressed', 'true');
  expect((await history(page)).ef[0]).toMatchObject({ sim: true, reference: { type: 'exact', value: ef } });
  await page.goto(server.url + '#/progress'); await expect(page.getByRole('row', { name: /Within ±10 points None yet None yet \d of 1/ })).toBeVisible();
});

test('regional practice works with simulated loops', async ({ page, server }) => {
  await page.goto(server.url + '#/regional'); await page.getByRole('combobox', { name: 'View' }).selectOption('A4C');
  await page.getByRole('button', { name: /^Start with/ }).click(); await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByLabel('Apical septal').selectOption('akinesis'); await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByRole('heading', { name: /(Agrees with|Differs from) the model/ })).toBeVisible(); expect((await history(page)).regional[0].sim).toBe(true);
});

test('a pack is checked, added, practiced and removed', async ({ page, server }) => {
  await page.goto(server.url + '#/cases');
  await page.getByTestId('pack-file').setInputFiles(pack('35', {
    'Case 2/case.txt': 'EF: 350', 'Case 2/a4c.mp4': video('three'), 'Case 3/a4c.mp4': video('three'), 'Case 4/case.txt': 'EF: 40', 'Case 4/a4c.avi': 'x', 'Case 5/case.txt': 'EF: 40', 'Case 5/a4c.mp4': 'broken',
    '__MACOSX/Case 1/._a4c.mp4': 'x', 'Case 6/case.txt': 'EF: 45', 'Case 6/clip.mp4': video('three'),
  }));
  await expect(page.getByRole('heading', { name: 'Ready to add' })).toBeVisible();
  for (const t of ['Ward teaching: 2 cases', 'Case 2: Line 1: EF 350 is outside 0 to 100', 'Case 3: has no case.txt', 'Case 4: a4c.avi cannot be used', 'Case 5: a4c.mp4 cannot be played', 'Case 6: no view was found']) await expect(page.locator('.report li').filter({ hasText: t }).first()).toBeVisible();
  await expect(page.getByText('MACOSX')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add to this device' }).click(); await expect(page.getByText('Added 2 cases.')).toBeVisible();
  await expect(page.getByLabel('Actual videos')).toBeChecked(); await expect(page.getByLabel(/Simulated loops/)).not.toBeChecked();

  await page.goto(server.url + '#/guess'); await page.getByRole('button', { name: 'Start with 1 case' }).click();
  await expect(page.getByRole('button', { name: /^Submit/ })).toBeEnabled(); expect((await videoState(page)).w).toBe(320);
  expect(await html(page)).not.toMatch(/Secret|35\s*%|ward|Case 1\/|severe|akinesis/);
  await page.getByRole('button', { name: 'Submit 50%' }).click(); await expect(page.getByTestId('reported')).toHaveText('35%'); await expect(page.getByText('Secret pearl')).toBeVisible(); await expect(page.getByText('Mitral regurgitation: severe')).toBeVisible();
  const h = await history(page); expect(h.ef[0].studyId).toBe('ward/case-1'); expect(h.ef[0].sim).toBeUndefined();

  await page.goto(server.url + '#/regional'); await page.getByRole('button', { name: 'Start with 1 clip' }).click(); await page.getByRole('button', { name: 'Yes', exact: true }).waitFor();
  await page.goto(server.url + '#/cases'); await page.getByLabel(/^Ward teaching/).uncheck(); await page.goto(server.url + '#/guess'); await expect(page.getByRole('button', { name: 'Start with', exact: false })).toHaveCount(0);
  await page.goto(server.url + '#/cases'); await page.getByRole('button', { name: 'Remove Ward teaching' }).click(); await page.getByRole('button', { name: 'Remove pack' }).click();
  await expect(page.getByText('No packs yet.')).toBeVisible(); expect((await history(page)).ef).toHaveLength(1);
  expect(await page.evaluate(() => new Promise(r => { const o = indexedDB.open('ef-packs'); o.onsuccess = () => { const q = o.result.transaction('files').objectStore('files').count(); q.onsuccess = () => r(q.result); }; }))).toBe(0);
});

test('a newer pack replaces the old one and keeps past results', async ({ page, server }) => {
  await page.goto(server.url + '#/cases'); await add(page, pack('35'));
  await page.goto(server.url + '#/guess'); await page.getByRole('button', { name: 'Start with 1 case' }).click(); await page.getByRole('button', { name: 'Submit 50%' }).click();
  await page.goto(server.url + '#/cases'); await page.getByTestId('pack-file').setInputFiles(pack('40')); await expect(page.getByText('Replaces the version you have')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.goto(server.url + '#/explore'); await expect(page.getByTestId('reported')).toHaveText('35%');
  await page.goto(server.url + '#/cases'); await add(page, pack('40')); await expect(page.locator('.pack')).toHaveCount(1);
  await page.goto(server.url + '#/explore'); await expect(page.getByTestId('reported')).toHaveText('40%'); await expect.poll(async () => (await videoState(page)).w).toBe(320);
  expect((await history(page)).ef[0].reference.value).toBe(35); await page.goto(server.url + '#/progress'); await page.getByText('Recent attempts').click(); await expect(page.getByText('Case since updated')).toBeVisible();
});

test('one ZIP can hold several packs, and test packs are never scored', async ({ page, server }) => {
  await page.goto(server.url + '#/cases'); await page.getByTestId('pack-file').setInputFiles(path.join(build, 'example-case-packs.zip'));
  await page.getByRole('button', { name: 'Add to this device' }).click(); await expect(page.getByText('Added 3 cases.')).toBeVisible(); await expect(page.locator('.pack')).toHaveCount(2);
  await startRound(page, { practice: 'multi', length: 'all' }, server.url); await page.getByRole('button', { name: /^Submit/ }).click();
  await expect(page.getByText('Test fixture. Not scored and not saved.')).toBeVisible(); expect((await history(page)).ef).toHaveLength(0);
});

test('packs work offline and survive a restart', async ({ page, server }) => {
  await page.goto(server.url + '#/cases'); await add(page, pack('35')); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
  await server.stop(); await page.goto(server.url + '#/explore'); await expect(page.getByTestId('reported')).toHaveText('35%'); await expect.poll(async () => (await videoState(page)).w).toBe(320);
  await page.getByLabel('Scrub through the loop').fill('500'); await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(0.5, 1);
});

test('wrong files are explained and leave nothing behind', async ({ page, server }) => {
  await page.goto(server.url + '#/cases');
  await page.getByTestId('pack-file').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('hello') }); await expect(page.getByRole('alert')).toContainText('not a complete ZIP');
  await page.getByTestId('pack-file').setInputFiles(zip({ 'a.jpg': 'x' })); await expect(page.getByText('No case folders were found')).toBeVisible(); await expect(page.getByRole('button', { name: 'Add to this device' })).toHaveCount(0);
});

test('ticks choose between actual and simulated cases', async ({ page, server }) => {
  await settings(page, { practice: 'multi', length: 'all' }); await page.goto(server.url + '#/cases'); await add(page, pack('35'));
  await page.goto(server.url + '#/guess'); await expect(page.getByRole('button', { name: 'Start with 1 case' })).toBeVisible();
  await page.getByLabel(/Simulated loops/).check(); await expect(page.getByRole('button', { name: 'Start with 67 cases' })).toBeVisible();
  await page.getByLabel('Actual videos').uncheck(); await expect(page.getByRole('button', { name: 'Start with 66 cases' })).toBeVisible();
  await page.getByLabel(/Simulated loops/).uncheck(); await expect(page.getByRole('button', { name: 'No cases fit these choices' })).toBeDisabled();
});

import type { Page } from '@playwright/test';
import { expect, settings, startRound, test, videoState } from './server.ts';

const answers = /52\s*%|25\s*%|61\s*%|50–55|Secret|K7Q9|B2C3|M8W3|D4F5|hypokinesis|[Bb]iplane/;
const spokenAndHidden = (page: Page) => page.evaluate(() => document.documentElement.outerHTML + document.title + location.href);
const guessTo = async (page: Page, v: number) => { await page.getByLabel('Estimated EF', { exact: true }).fill(String(v)); await page.getByLabel('Estimated EF', { exact: true }).press('Enter'); };
const history = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ef.history.v1') ?? '{"ef":[],"regional":[]}'));

test('guess: hides the answer, scores it, and stores what was shown', async ({ page, server }) => {
  await startRound(page, { practice: 'multi', length: 'all', step: 1 }, server.url);
  await expect(page.getByText('Case 1 of 2')).toBeVisible(); // range and unknown studies are not in the round
  expect(await spokenAndHidden(page)).not.toMatch(answers);
  for (const v of await page.getByRole('group', { name: 'View' }).getByRole('button').all()) { await v.click(); expect(await spokenAndHidden(page)).not.toMatch(answers); }
  await guessTo(page, 42);
  await page.getByRole('button', { name: 'Submit 42%' }).click();
  await expect(page.getByText('Biplane Simpson (method of disks)')).toBeVisible();
  const ref = (await page.getByTestId('reported').textContent())!;
  await expect(page.getByRole('heading', { name: ref === '52%' ? 'Within ±10 points' : 'Outside ±10 points' })).toBeFocused();
  await expect(page.getByText(ref === '52%' ? /10 percentage points lower.*underestimate/ : /17 percentage points higher.*overestimate/)).toBeVisible();
  await expect(page.getByText(/Secret note/)).toBeVisible();
  // A reload must not offer a second attempt.
  await page.reload(); await expect(page.getByTestId('reported')).toHaveText(ref); await expect(page.getByRole('button', { name: /^Submit/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next case' }).click();
  await expect(page.getByRole('button', { name: 'Cannot assess' })).toBeEnabled();
  await page.getByRole('button', { name: 'Cannot assess' }).click();
  await expect(page.getByRole('heading', { name: 'Marked as cannot assess' })).toBeVisible();
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.getByText(ref === '52%' ? '1 of 1' : '0 of 1')).toBeVisible();
  const h = await history(page);
  expect(h.ef).toHaveLength(2); expect(h.ef[0]).toMatchObject({ practice: 'multi', response: { kind: 'estimate', value: 42 }, reference: { type: 'exact' } });
  await page.goto(server.url + '#/progress');
  await expect(page.getByRole('row', { name: /Cannot assess 1 0/ })).toBeVisible();
});

test('guess: single view shows one view until the answer', async ({ page, server }) => {
  await startRound(page, { practice: 'single', singleView: 'PLAX', length: 'all' }, server.url);
  const views = page.getByRole('group', { name: 'View' }).getByRole('button');
  await expect(views).toHaveCount(1);
  await page.getByRole('button', { name: /^Submit/ }).click();
  expect(await views.count()).toBeGreaterThan(1);
});

test('guess: range studies give feedback without a score', async ({ page, server }) => {
  await startRound(page, { practice: 'single', singleView: 'A2C', length: 'all', includeRanges: true }, server.url);
  await page.getByRole('button', { name: 'Submit 50%' }).click();
  await expect(page.getByRole('heading', { name: 'Inside the reported range' })).toBeVisible();
  await expect(page.getByTestId('reported')).toHaveText('50–55%');
  await page.goto(server.url + '#/progress'); await expect(page.getByRole('row', { name: /Within ±5 points None yet None yet/ })).toBeVisible();
});

test('guess: a broken clip cannot be answered or counted', async ({ page, server }) => {
  server.corrupt = true;
  await settings(page, { practice: 'single', singleView: 'A4C', length: 'all' }); await page.goto(server.url + '#/guess');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByText('This clip could not be played')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Submit/ })).toBeDisabled(); await expect(page.getByRole('button', { name: 'Cannot assess' })).toBeDisabled();
  await page.getByRole('button', { name: 'Skip this case' }).click();
  expect((await history(page)).ef).toHaveLength(0);
  await expect(page.getByText('Case 2 of')).toBeVisible();
});

test('viewer: playback controls', async ({ page, server }) => {
  await page.goto(server.url + '#/explore');
  await page.locator('.case-list button', { hasText: '52%' }).click();
  await expect(page.getByTestId('reported')).toHaveText('52%');
  await expect.poll(async () => (await videoState(page)).w).toBe(320);
  expect(await videoState(page)).toMatchObject({ muted: true, loop: true });
  await expect.poll(async () => (await videoState(page)).paused).toBe(false);
  await page.getByRole('button', { name: '0.5×' }).click(); await expect.poll(async () => (await videoState(page)).rate).toBe(0.5);
  await page.getByRole('button', { name: 'End-systole' }).click();
  await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(14.5 / 30, 2); await expect(page.getByTestId('play-state')).toHaveText('End-systole');
  await page.getByRole('button', { name: 'Next frame' }).click(); await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(15.5 / 30, 2);
  await page.getByLabel('Scrub through the loop').fill('800'); await expect.poll(async () => (await videoState(page)).t).toBeCloseTo(0.8, 2);
  await page.getByRole('button', { name: /^Zoom/ }).click(); await expect(page.getByRole('button', { name: 'Zoom, now 1.5 times' })).toBeVisible();
  await page.getByRole('button', { name: 'Fullscreen' }).click(); await expect(page.locator('.stage-wrap.full')).toBeVisible();
  await page.getByRole('button', { name: 'Exit fullscreen' }).click(); await expect(page.locator('.stage-wrap.full')).toHaveCount(0);
  // The second clip has no reviewed markers, so it has no phase buttons.
  await page.getByRole('button', { name: 'Clip 2' }).click(); await expect(page.getByRole('button', { name: 'End-systole' })).toHaveCount(0);
});

test('viewer: keyboard', async ({ page, server }) => {
  await page.goto(server.url + '#/explore'); await expect.poll(async () => (await videoState(page)).paused).toBe(false);
  await page.keyboard.press('Space'); await expect.poll(async () => (await videoState(page)).paused).toBe(true);
  await page.locator('.screen').focus(); const t = (await videoState(page)).t;
  await page.keyboard.press('ArrowRight'); await expect.poll(async () => (await videoState(page)).t).not.toBe(t);
  await page.keyboard.press('Space'); await expect.poll(async () => (await videoState(page)).paused).toBe(false);
});

test('explore: target, filters and empty result', async ({ page, server }) => {
  await page.goto(server.url + '#/explore');
  await page.getByRole('button', { name: '20%', exact: true }).click(); await expect(page.getByTestId('reported')).toHaveText('25%');
  await page.getByRole('combobox', { name: 'View' }).selectOption('A3C'); await expect(page.getByTestId('reported')).toHaveText('50–55%');
  await page.getByLabel('Image quality').selectOption('good'); await expect(page.getByRole('heading', { name: 'No matching case' })).toBeVisible();
});

test('regional: hides labels, then grades reviewed segments only', async ({ page, server }) => {
  await page.goto(server.url + '#/regional'); await page.getByRole('button', { name: 'Start with 1 clip' }).click();
  expect(await spokenAndHidden(page)).not.toMatch(/Secret|K7Q9|52\s*%/);
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByLabel('Mid inferoseptal').selectOption('hypokinesis'); await page.getByLabel('Apical septal').selectOption('dyskinesis'); await page.getByLabel('Apical cap').selectOption('akinesis');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByRole('heading', { name: 'Agrees with the reviewer' })).toBeVisible();
  await expect(page.getByText('Located 2 of 2 abnormal segments. Motion type correct in 1.')).toBeVisible();
  await expect(page.getByText('Not reviewed, so not graded')).toBeVisible(); await expect(page.getByText('Secret explanation')).toBeVisible();
  expect((await history(page)).regional).toHaveLength(1);
});

test('progress: export, missed cases and reset', async ({ page, server }) => {
  await startRound(page, { practice: 'multi', length: 'all', step: 1 }, server.url);
  await guessTo(page, 95); await page.getByRole('button', { name: 'Submit 95%' }).click(); await page.goto(server.url + '#/progress');
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export EF history (CSV)' }).click(); expect((await dl).suggestedFilename()).toBe('eyeball-ef-history.csv');
  await page.getByRole('button', { name: 'Practice 1 missed case' }).click(); await expect(page.getByRole('button', { name: 'Start with 1 case' })).toBeVisible();
  await page.goto(server.url + '#/progress'); await page.getByRole('button', { name: 'Reset progress' }).click(); await page.getByRole('button', { name: 'Delete my history' }).click();
  await expect(page.getByText('Progress was reset.')).toBeVisible(); expect((await history(page)).ef).toHaveLength(0);
});

test('fixtures are labeled and never saved as results', async ({ page, server }) => {
  server.dir = 'fixture'; await startRound(page, { practice: 'multi', length: 'all' }, server.url);
  await expect(page.getByText('Test build.')).toBeVisible(); await page.getByRole('button', { name: /^Submit/ }).click();
  await expect(page.getByText('Test fixture. Not scored and not saved.')).toBeVisible(); expect((await history(page)).ef).toHaveLength(0);
});

test('layout: no sideways scrolling and large touch targets', async ({ page, server }, info) => {
  await startRound(page, { practice: 'multi', length: 'all' }, server.url);
  const sizes = info.project.name === 'phone' ? [{ width: 360, height: 740 }, { width: 780, height: 360 }] : [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }];
  for (const s of sizes) for (const p of ['guess', 'explore', 'regional', 'progress', 'cases']) {
    await page.setViewportSize(s); await page.goto(`${server.url}#/${p}`); await expect(page.locator('main')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${p} at ${s.width}`).toBeLessThanOrEqual(0);
    const small = await page.locator('button:visible, select:visible, .mode a:visible').evaluateAll(l => l.map(e => ({ t: e.textContent, r: e.getBoundingClientRect() })).filter(x => x.r.height < 43.5 || x.r.width < 43.5).map(x => x.t));
    expect(small, `${p} at ${s.width}`).toEqual([]);
  }
});

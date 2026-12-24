import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';

const URL = pathToFileURL(path.join(import.meta.dirname, '../../standalone/eyeball-ef-simulator.html')).href;
/** Fails on script errors and on any request other than the file itself. */
const test = base.extend({ page: async ({ page }, use) => {
  const bad: string[] = [];
  page.on('pageerror', e => bad.push(e.message)); page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('request', r => { if (r.url() !== URL && !r.url().startsWith('data:')) bad.push(r.url()); });
  await page.goto(URL); await use(page); expect(bad).toEqual([]);
} });
const run = <T>(page: Page, code: string) => page.evaluate(code) as Promise<T>;

test('the drawn outline has the labeled EF, also when size and tilt vary', async ({ page }) => {
  const worst = await run<number>(page, `(()=>{let w=0;for(let e=15;e<=80;e++){w=Math.max(w,Math.abs(outlineEF({ef:e,pattern:0})-e));
    for(const [sx,sy,rot] of [[.9,1.04,.07],[1.06,.92,-.07]]){const T=a=>a.map(k=>k.map(([x,y])=>{x=(x-279)*sx;y=(y-57)*sy;return [x*cos(rot)-y*sin(rot),x*sin(rot)+y*cos(rot)]}));w=Math.max(w,Math.abs(100*(1-volume(T(walls(motion(e),0)))/volume(T(walls(0,0))))-e))}}return w})()`);
  expect(worst).toBeLessThan(0.5);
});

test('a guess round hides the EF until the answer and scores it', async ({ page }) => {
  await expect(page.getByLabel('ER mode', { exact: true })).toBeChecked(); await page.getByLabel('ER mode', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Guess the EF' }).click();
  for (let i = 0; i < 10; i++) {
    const ef = await run<number>(page, 'current().ef');
    expect((await page.locator('#app').innerText()).replace(/^(15|80)%$/gm, '')).not.toMatch(new RegExp(`Model EF|ESV is|\\b${ef === 50 ? 'x' : ef}%`)); await expect(page.locator('#second')).toBeHidden();
    await page.locator('#number').fill(String(Math.min(80, ef + 5))); await page.locator('#number').blur();
    const submit = page.getByRole('button', { name: /^Submit/ }); if (i === 0) await expect(submit).toBeInViewport({ ratio: 1 }); await submit.click();
    await expect(page.locator('#answer')).toHaveText(`${ef}%`); await expect(page.locator('#second')).toBeVisible({ visible: ef !== 80 });
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.getByText('10/10').first()).toBeVisible(); await expect(page.locator('.chart circle')).toHaveCount(10);
  await page.getByRole('button', { name: 'New round' }).click(); await expect(page.getByRole('heading', { name: 'Case 1 of 10' })).toBeVisible();
});

test('a wall motion round covers every pattern and lists misses', async ({ page }) => {
  await page.getByRole('button', { name: 'Wall motion', exact: true }).click();
  expect(await run<number>(page, 'new Set(game.cases.map(c=>c.view+String(c.kind))).size')).toBe(8);
  let missed = 0;
  for (let i = 0; i < 10; i++) {
    await expect(page.locator('#legend')).not.toBeVisible();
    if (await run<boolean>(page, "current().kind!=='normal'")) missed++;
    await page.getByRole('button', { name: 'Normal', exact: true }).click(); await expect(page.locator('.answers .right')).toHaveCount(1);
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.locator('.missed li')).toHaveCount(missed);
});

test('explore: views, patterns, comparison and playback', async ({ page }) => {
  await expect(page.getByText('PLAX')).toHaveCount(0);
  await page.getByLabel('Wall motion').selectOption('Apical akinesis'); await expect(page.locator('#hint')).toContainText('The EF of the whole outline is'); await expect(page.getByText('Abnormal wall', { exact: true })).toBeVisible();
  await page.getByLabel('Wall motion').selectOption('Lateral hypokinesis'); await expect(page.getByRole('button', { name: /PSAX/ })).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('#esv')).toHaveText('Not calculated for this pattern');
  await page.getByRole('button', { name: /A4C/ }).click(); await expect(page.getByLabel('Wall motion')).toHaveValue('0');
  await page.getByLabel('Compare side by side').check(); await expect(page.locator('#cap2')).toHaveText('Reference 60%');
  await page.getByRole('button', { name: 'Systole', exact: true }).click(); await expect(page.getByRole('button', { name: 'Play' })).toBeVisible(); await expect(page.locator('#seek')).toHaveValue('380');
  for (const name of ['About', 'Guide', 'Real echo videos', 'Sources and methods']) { await page.getByRole('button', { name, exact: true }).click(); await expect(page.getByRole('dialog').getByRole('heading', { name, level: 2 })).toBeVisible(); await page.getByRole('button', { name: 'Close' }).click(); }
});

test('ER mode: explore shows the range and the pop-up explains it', async ({ page }) => {
  await page.getByLabel('ER mode', { exact: true }).check();
  for (const [ef, text] of [[29, 'Severely reduced <30%'], [30, 'Reduced 30–49%'], [49, 'Reduced 30–49%'], [50, 'Normal 50–64%'], [64, 'Normal 50–64%'], [65, 'Hyperdynamic 65%+']] as const) { await page.locator('#number').fill(String(ef)); await page.locator('#number').blur(); await expect(page.locator('#band')).toHaveText(text); }
  await page.getByRole('button', { name: 'About ER mode and Cardiologist mode' }).click(); await expect(page.getByRole('dialog')).toContainText('ASE/EACVI reference ranges reach 72%'); await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('ER mode', { exact: true }).uncheck(); await expect(page.locator('#band')).toBeHidden();
});

test('ER mode round: four ranges, hidden answers, ranges scored', async ({ page }) => {
  expect(await run<boolean>(page, `(()=>{er=true;let ok=true;for(let i=0;i<200;i++){start('guess');const n=[0,0,0,0];for(const c of game.cases){n[bandOf(c.ef)]++;if([30,50,65].some(k=>Math.abs(c.ef-k)<3&&!(c.ef<k&&k-c.ef>=3)))ok=false;if(c.ef<15||c.ef>80)ok=false}if(Math.min(...n)<2)ok=false}er=false;start('explore');return ok})()`)).toBe(true);
  await page.getByRole('button', { name: 'Guess the EF' }).click(); await page.getByLabel('ER mode', { exact: true }).check();
  for (let i = 0; i < 10; i++) {
    const [ef, band] = await run<[number, number]>(page, '[current().ef,bandOf(current().ef)]'), pick = i === 0 ? (band ? band - 1 : 1) : band;
    await expect(page.locator('#answer')).toHaveCount(0); expect(await page.locator('#app').innerText()).not.toMatch(new RegExp(`Model EF|ESV is|\\b${ef}%`));
    await expect(page.locator('[data-range]').nth(3)).toBeInViewport({ ratio: 1 }); await page.locator('[data-range]').nth(pick).click();
    await expect(page.locator('#answer')).toHaveText(`${ef}%`); await expect(page.getByLabel('ER mode', { exact: true })).toBeHidden(); await expect(page.locator('#second')).toBeVisible({ visible: i === 0 });
    await expect(page.locator('#gresult h2')).toHaveText(i ? 'Correct range' : band ? 'One range too low' : 'One range too high');
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.locator('#summary .stats')).toContainText('9/10'); await expect(page.locator('.chart circle')).toHaveCount(10); await expect(page.locator('.chart circle[fill="#62f0d6"]')).toHaveCount(9);
  await page.getByLabel('ER mode', { exact: true }).uncheck(); await expect(page.getByRole('button', { name: /^Submit/ })).toBeVisible();
});

test('on common phone sizes the whole question fits without covering itself', async ({ page }) => {
  for (const [width, height] of [[360, 640], [390, 664], [390, 760], [412, 839]] as const) for (const er of [false, true]) {
    await page.setViewportSize({ width, height }); await run(page, `er=${er};start('guess');scrollTo(0,0)`);
    const gap = await run<number>(page, "$('guess').getBoundingClientRect().top-(er?$('dots'):$('range')).getBoundingClientRect().bottom");
    expect(gap, `${width}x${height} ${er}`).toBeGreaterThanOrEqual(-8);
  }
});

test('fits every screen, with touch-size buttons', async ({ page }) => {
  for (const [width, height] of [[320, 640], [360, 740], [844, 390], [768, 1024], [1920, 1080]] as const) for (const mode of ['explore', 'guess', 'wall'] as const) for (const er of [false, true]) {
    await page.setViewportSize({ width, height }); await run(page, `er=${er};refresh()`); await run(page, `start('${mode}')`);
    expect(await run<number>(page, 'document.documentElement.scrollWidth-innerWidth'), `${width} ${mode} ${er}`).toBeLessThanOrEqual(0);
    expect(await run<string[]>(page, "all('button').filter(b=>b.offsetParent&&b.offsetHeight<44).map(b=>b.textContent)")).toEqual([]);
  }
});

base('without scripts, the file explains what to do', async ({ browser }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }), page = await c.newPage(); await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Open this file in a web browser' })).toBeVisible(); await c.close();
});

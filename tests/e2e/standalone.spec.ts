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
/** Opens the quiz and starts a round through the setup screen. */
async function begin(page: Page, topic: RegExp, er: boolean) {
  await page.getByRole('button', { name: 'Quiz', exact: true }).click(); await page.getByRole('button', { name: topic }).click();
  await page.getByLabel('ER mode', { exact: true }).setChecked(er); await page.getByRole('button', { name: 'Start 10 cases' }).click();
}

test('the drawn outline has the labeled EF, also when size and tilt vary', async ({ page }) => {
  const worst = await run<number>(page, `(()=>{let w=0;for(let e=15;e<=80;e++){w=Math.max(w,Math.abs(outlineEF({ef:e,pattern:0})-e));
    for(const [sx,sy,rot] of [[.9,1.04,.07],[1.06,.92,-.07]]){const T=a=>a.map(k=>k.map(([x,y])=>{x=(x-279)*sx;y=(y-57)*sy;return [x*cos(rot)-y*sin(rot),x*sin(rot)+y*cos(rot)]}));w=Math.max(w,Math.abs(100*(1-volume(T(walls(motion(e),0)))/volume(T(walls(0,0))))-e))}}return w})()`);
  expect(worst).toBeLessThan(0.5);
});

test('a guess round hides the EF until the answer and scores it', async ({ page }) => {
  await expect(page.getByLabel('ER mode', { exact: true })).toBeChecked(); await begin(page, /^Ejection fraction/, false);
  for (let i = 0; i < 10; i++) {
    const ef = await run<number>(page, 'current().ef');
    expect((await page.locator('#app').innerText()).replace(/^(15|80)%$/gm, '')).not.toMatch(new RegExp(`Model EF|ESV is|\\b${ef === 50 ? 'x' : ef}%`)); await expect(page.locator('#pairfig')).toBeHidden();
    await page.locator('#number').fill(String(Math.min(80, ef + 5))); await page.locator('#number').blur();
    const submit = page.getByRole('button', { name: /^Submit/ }); if (i === 0) await expect(submit).toBeInViewport({ ratio: 1 }); await submit.click();
    await expect(page.locator('#answer')).toHaveText(`${ef}%`); await expect(page.locator('#pairfig')).toBeVisible({ visible: ef !== 80 });
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.getByText('10/10').first()).toBeVisible(); await expect(page.locator('.chart circle')).toHaveCount(10);
  await page.getByRole('button', { name: 'New round' }).click(); await expect(page.getByRole('heading', { name: 'Case 1 of 10' })).toBeVisible();
});

test('wall motion decks: every pattern, some without a regional abnormality', async ({ page }) => {
  expect(await run<string[]>(page, `(()=>{const bad=[];topic='wall';for(let i=0;i<200;i++){start();const p=game.cases.filter(c=>c.pattern),q=game.cases.filter(c=>!c.pattern);if(new Set(p.map(c=>c.pattern)).size!==p.length||p.length<7||!q.some(c=>c.func==='normal')||!q.some(c=>c.func==='low')||game.cases.length!==10)bad.push('deck');if(p.some(c=>c.view!==PAT[c.pattern].view)||game.cases.some(c=>c.view===3))bad.push('view')}
    topic='both';for(let i=0;i<50;i++){start();const e=game.cases.filter(c=>c.type==='ef').length;if(e!==5||!game.cases.some(c=>c.type==='wall'&&!c.pattern))bad.push('mix')}open('explore');return bad})()`)).toEqual([]);
});

test('typical supply follows ASE/EACVI 2015, Figure 5', async ({ page }) => {
  expect(await run(page, "SEGS.map(v=>Object.fromEntries(v.map(x=>[x.name,x.v.join(' or ')])))")).toEqual([
    { 'Basal inferoseptal': 'RCA', 'Mid inferoseptal': 'RCA or LAD', 'Apical septal': 'LAD', Apex: 'LAD', 'Apical lateral': 'LAD or LCx', 'Mid anterolateral': 'LAD or LCx', 'Basal anterolateral': 'LAD or LCx' },
    { 'Mid anterior': 'LAD', 'Mid anterolateral': 'LAD or LCx', 'Mid inferolateral': 'RCA or LCx', 'Mid inferior': 'RCA', 'Mid inferoseptal': 'RCA or LAD', 'Mid anteroseptal': 'LAD' },
    { 'Mid anteroseptal': 'LAD', 'Basal anteroseptal': 'LAD', 'Mid inferolateral': 'RCA or LCx', 'Basal inferolateral': 'RCA or LCx' }, {}]);
  // Every accepted vessel can supply each abnormal segment of its pattern.
  expect(await run(page, "PAT.slice(1).filter(p=>p.v[0]!=='multi').filter(p=>!p.v.every(v=>p.segs.every(id=>SEGS[p.view].find(x=>x.id===id).v.includes(v)))).map(p=>p.name)")).toEqual([]);
});

test('a tap on each segment selects it, at any size and tilt', async ({ page }) => {
  await begin(page, /^Wall motion/, false); await run(page, 'playing=false;t=0');
  for (const view of [0, 1, 2]) for (const v of [[1, 1, 0], [.9, 1.04, .07], [1.06, .92, -.07]]) for (let i = 0; i < [7, 6, 4][view]!; i++) {
    const [x, y] = await run<[number, number]>(page, `(()=>{Object.assign(game.cases[0],{view:${view},pattern:0,func:'normal',vary:{...STILL,sx:${v[0]},sy:${v[1]},rot:${v[2]}}});deal();
      const p=segment({...current(),view},0,SEGS[view][${i}],8),[a,b]=p[p.length>>1],[cx,cy]=pivot[view],dx=(a-cx)*${v[0]},dy=(b-cy)*${v[1]},r=${v[2]};
      const X=cx+dx*cos(r)-dy*sin(r),Y=cy+dx*sin(r)+dy*cos(r),e=$('scan'),k=Math.min(e.clientWidth/W,e.clientHeight/H);return [(e.clientWidth-W*k)/2+X*k,(e.clientHeight-H*k)/2+Y*k]})()`);
    await page.locator('#scan').click({ position: { x, y } });
    expect(await run<string>(page, 'zones(view,false)[game.pick].name')).toBe(await run<string>(page, `SEGS[${view}][${i}].name`));
  }
});

for (const er of [true, false]) test(`a wall motion round asks for the wall, then the vessel (${er ? 'ER' : 'Cardiologist'})`, async ({ page }) => {
  await begin(page, /^Wall motion/, er);
  for (let i = 0; i < 10; i++) {
    const c = await run<{ pattern: number; func: string; name: string; zone: string; vessel: string }>(page, "(()=>{const c=current(),p=PAT[c.pattern];return {pattern:c.pattern,func:c.func,name:truth(c),zone:c.pattern?zones(view,er).find(z=>z.ids.some(x=>p.segs.includes(x))).name:'',vessel:c.pattern?p.v[0]:''}})()");
    await expect(page.locator('#legend')).not.toBeVisible(); await expect(page.locator('#truth')).toHaveCount(0);
    expect(await page.locator('#app').innerText()).not.toContain(c.name); expect(await page.locator('#scan').getAttribute('aria-label')).not.toContain(c.name);
    if (c.pattern) {
      await expect(page.locator('#confirm')).toBeDisabled(); await page.locator('#zone').selectOption(c.zone); await page.locator('#confirm').click();
      const right = page.locator(`[data-second="${c.vessel}"]`); if (i) await right.click(); else await page.locator(`[data-second="${c.vessel === 'multi' ? 'RCA' : 'multi'}"]`).click();
    } else { await page.getByRole('button', { name: 'No regional abnormality' }).click(); await page.locator(`[data-second="${i ? c.func : c.func === 'low' ? 'normal' : 'low'}"]`).click(); }
    await expect(page.locator('#truth')).toContainText(c.name); await expect(page.locator('#legend')).toContainText('LAD');
    await expect(page.locator('#wresult h2')).toHaveText(i ? 'Correct' : c.pattern ? 'Right wall, wrong vessel' : 'Not regional, but function is off');
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.locator('#summary .stats')).toContainText('10/10'); await expect(page.locator('#summary .stats')).toContainText('9/10'); await expect(page.locator('.missed li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Change what to practice' }).click(); await expect(page.getByRole('heading', { name: 'What do you want to practice?' })).toBeVisible();
});

test('a mixed round reports EF and wall motion separately', async ({ page }) => {
  await begin(page, /^Both/, true);
  for (let i = 0; i < 10; i++) {
    if (await run<boolean>(page, 'asksEF()')) await page.locator('[data-range]').first().click();
    else { await page.getByRole('button', { name: 'No regional abnormality' }).click(); await page.getByRole('button', { name: 'Normal', exact: true }).click(); }
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.locator('#summary .stats')).toHaveCount(2); await expect(page.locator('.chart circle')).toHaveCount(5); await expect(page.locator('#summary')).toContainText('/5');
});

test('the graphics chip and the JavaScript fallback draw the same loops, and a lost context recovers', async ({ page }) => {
  expect(await run<unknown[]>(page, `(()=>{playing=false;if(!gpu)return ['no WebGL'];const c=document.createElement('canvas');c.width=W;c.height=H;const q=c.getContext('2d',{willReadFrequently:true}),bad=[];
    for(let i=0;i<PAT.length;i++)for(const v of i?[PAT[i].view]:[0,1,2,3]){const spec={ef:60,pattern:i,view:v,vary:{...STILL,sx:.93,rot:.05,gain:.9}};anatomy(1,0,spec,true);const im=gpu(1,spec);q.clearRect(0,0,W,H);q.drawImage(im,0,0);const A=q.getImageData(0,0,W,H).data;speckle(1,spec);const B=out.data;let m=0;for(const k of points)m+=abs(A[k*4+1]-B[k*4+1]);if(m/points.length>1)bad.push([i,v,m/points.length])}return bad})()`)).toEqual([]);
  await run(page, "(()=>{window.was=gpu;const c=gpu(0,{...current(),view});c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()})()");
  await expect.poll(() => run<boolean>(page, 'useGpu')).toBe(false); await run(page, 'frame()');
  await expect.poll(() => run<boolean>(page, 'useGpu&&gpu!==was')).toBe(true); await run(page, 'frame()');
});

test('labels: every structure inside the image, no overlaps on a phone, and none in the quiz', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await run<string[]>(page, `(()=>{playing=false;const P=CanvasRenderingContext2D.prototype,R=P.roundRect,F=P.fillText,box=[],bad=[];P.roundRect=function(...a){box.push(a);return R.apply(this,a)};P.fillText=function(x,...a){box.at(-1).push(x);return F.call(this,x,...a)};
    for(const v of [0,1,2,3]){view=v;box.length=0;refresh();if(box.length)bad.push('shown while off');$('names').checked=true;box.length=0;refresh();const b=box.slice(-NAMES[v].length);
      b.forEach(([x,y,w,h,,n],i)=>{if(x<0||y<0||x+w>W||y+h>H)bad.push(v+' outside '+n);b.slice(i+1).forEach(([X,Y,V,Q,,m])=>{const a=Math.min(x+w,X+V)-Math.max(x,X),c=Math.min(y+h,Y+Q)-Math.max(y,Y);if(a>4&&c>4)bad.push(v+' '+n+' over '+m)})});$('names').checked=false}
    $('names').checked=true;for(const k of ['ef','wall']){topic=k;start();box.length=0;frame();if(box.length)bad.push('quiz '+k)}P.roundRect=R;P.fillText=F;return bad})()`)).toEqual([]);
});

test('explore: views, patterns, comparison and playback', async ({ page }) => {
  await expect(page).toHaveTitle('Practice Eyeball EF'); await expect(page.locator('[data-view]')).toHaveText(['PLAX', 'PSAX', 'A4C', 'A5C']); await expect(page.getByText('Simulated loop', { exact: true })).toHaveCount(0);
  for (const [name, view] of [['PSAX', 'Parasternal short axis'], ['PLAX', 'Parasternal long axis'], ['A5C', 'Apical five-chamber'], ['A4C', 'Apical four-chamber']] as const) {
    await page.getByRole('button', { name }).click(); await expect(page.locator('#scan')).toHaveAttribute('aria-label', new RegExp(view)); await expect(page.locator('#terr')).toBeEnabled({ enabled: name !== 'A5C' });
  }
  await page.getByLabel('Wall motion').selectOption({ label: 'Anteroseptal akinesis' }); await expect(page.getByRole('button', { name: /PLAX/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Wall motion').selectOption('Apical akinesis'); await expect(page.locator('#hint')).toContainText('The EF of the whole outline is'); await expect(page.getByText('Abnormal wall', { exact: true })).toBeVisible();
  await page.getByLabel('Wall motion').selectOption({ label: 'Inferior and inferoseptal akinesis' }); await expect(page.getByRole('button', { name: /PSAX/ })).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('#esv')).toHaveText('Not calculated for this pattern');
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
  expect(await run<boolean>(page, `(()=>{er=true;let ok=true;for(let i=0;i<200;i++){topic='ef';start();const n=[0,0,0,0];for(const c of game.cases){n[bandOf(c.ef)]++;if([30,50,65].some(k=>Math.abs(c.ef-k)<3&&!(c.ef<k&&k-c.ef>=3)))ok=false;if(c.ef<15||c.ef>80)ok=false}if(Math.min(...n)<2)ok=false}open('explore');return ok})()`)).toBe(true);
  await begin(page, /^Ejection fraction/, true);
  for (let i = 0; i < 10; i++) {
    const [ef, band] = await run<[number, number]>(page, '[current().ef,bandOf(current().ef)]'), pick = i === 0 ? (band ? band - 1 : 1) : band;
    await expect(page.locator('#answer')).toHaveCount(0); expect(await page.locator('#app').innerText()).not.toMatch(new RegExp(`Model EF|ESV is|\\b${ef}%`));
    await expect(page.locator('[data-range]').nth(3)).toBeInViewport({ ratio: 1 }); await page.locator('[data-range]').nth(pick).click();
    await expect(page.locator('#answer')).toHaveText(`${ef}%`); await expect(page.getByLabel('ER mode', { exact: true })).toBeHidden(); await expect(page.locator('#pairfig')).toBeVisible({ visible: i === 0 });
    await expect(page.locator('#gresult h2')).toHaveText(i ? 'Correct range' : band ? 'One range too low' : 'One range too high');
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next case' }).click();
  }
  await expect(page.locator('#summary .stats')).toContainText('9/10'); await expect(page.locator('.chart circle')).toHaveCount(10); await expect(page.locator('.chart circle[fill="#62f0d6"]')).toHaveCount(9);
});

test('on common phone sizes the whole question fits without covering itself', async ({ page }) => {
  for (const [width, height] of [[360, 640], [390, 664], [390, 760], [412, 839]] as const) for (const er of [false, true]) for (const step of ['ef', 'where', 'what']) {
    await page.setViewportSize({ width, height }); await run(page, `er=${er};topic='${step === 'ef' ? 'ef' : 'wall'}';start();${step === 'what' ? 'pick(0);step(1);' : ''}scrollTo(0,0)`);
    const gap = await run<number>(page, "$(asksEF()?'guess':'wall').getBoundingClientRect().top-(asksEF()&&!er?$('range'):$('dots')).getBoundingClientRect().bottom");
    expect(gap, `${width}x${height} ${er} ${step}`).toBeGreaterThanOrEqual(-8);
  }
});

test('fits every screen, with touch-size buttons', async ({ page }) => {
  for (const [width, height] of [[320, 640], [360, 740], [844, 390], [768, 1024], [1920, 1080]] as const) for (const mode of ["open('explore')", "open('quiz')", "topic='ef';start()", "topic='wall';start()", "topic='wall';start();pick(0);step(1)"]) for (const er of [false, true]) {
    await page.setViewportSize({ width, height }); await run(page, `er=${er};refresh()`); await run(page, `{${mode}}`);
    expect(await run<number>(page, 'document.documentElement.scrollWidth-innerWidth'), `${width} ${mode} ${er}`).toBeLessThanOrEqual(0);
    expect(await run<string[]>(page, "all('button').filter(b=>b.offsetParent&&b.offsetHeight<44).map(b=>b.textContent)")).toEqual([]);
  }
});

base('without scripts, the file explains what to do', async ({ browser }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }), page = await c.newPage(); await page.goto(URL);
  await expect(page.getByRole('heading', { name: 'Open this file in a web browser' })).toBeVisible(); await c.close();
});

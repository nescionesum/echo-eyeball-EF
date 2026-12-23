import type { ComponentChildren } from 'preact';
import { type CaseIndex } from '../shared/model.ts';
import { ABNORMAL_MOTIONS, MOTION_INFO, VIEW_INFO, VIEWS } from '../shared/views.ts';

const A = ({ href, children }: { href: string; children: ComponentChildren }) => <a href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>;
export const REFS = {
  asePage: 'https://www.asecho.org/wp-content/uploads/2025/09/PIIS0894731725002925.pdf#page=24',
  chamberEF: 'https://www.asecho.org/wp-content/uploads/2025/04/2015_ChamberQuantificationREV.pdf#page=7',
  wallMotion: 'https://www.asecho.org/wp-content/uploads/2025/04/2015_ChamberQuantificationREV.pdf#page=11',
  tte: 'https://www.asecho.org/wp-content/uploads/2019/01/2019_Comprehensive-TTE.pdf#page=32',
  bse: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7923056/',
  unluer: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3966449/',
};

export const Guide = () => <>
  <p>Watch how much volume leaves the left ventricle (LV) with each beat. Compare cavity size, inward wall motion and systolic thickening at the base, midventricle and apex, across every view you have.</p>
  <p class="formula">LVEF = (EDV − ESV) / EDV × 100%</p>
  <p>EDV is end-diastolic volume. ESV is end-systolic volume.</p>
  <details open><summary>Reported LVEF and a single clip</summary><p>The value you are compared with is the LVEF reported for the whole study. A reader may have used several views, contrast or 3D data. One loop shows one plane, so an estimate from that loop can differ from the report without being careless.</p>
    <p>Current reporting guidance covers how LVEF and its method are stated. <A href={REFS.asePage}>ASE adult reporting guidance, Table 10</A></p></details>
  <details><summary>View codes</summary><dl class="codes">{VIEWS.map(v => <div key={v}><dt>{v}</dt><dd><b>{VIEW_INFO[v].name}.</b> {VIEW_INFO[v].note}</dd></div>)}</dl></details>
  <details><summary>Apical views</summary><p>The biplane method of disks (Simpson) uses nonforeshortened four- and two-chamber views. A foreshortened apex can hide apical dysfunction. Papillary muscles and trabeculations are traced as part of the cavity. <A href={REFS.bse}>BSE minimum dataset</A> · <A href={REFS.tte}>ASE tracing guidance</A></p></details>
  <details><summary>Parasternal views</summary><p>PLAX shows the anteroseptum and the inferolateral wall at the base and midventricle. It does not show the apex. BSE advises against estimating LVEF with the Teichholz equation, because it depends on the measurement plane and on uniform wall motion. <A href={REFS.bse}>BSE minimum dataset</A></p><p>A short-axis view shows one slice. A change in area is not a change in volume, so look at more than one level.</p></details>
  <details><summary>Regional wall motion</summary><p>Judge each segment by systolic thickening as well as inward motion, and confirm findings in more than one view. Guidance recommends the 16-segment model for routine wall motion, because motion of the apical cap is imperceptible. <A href={REFS.wallMotion}>ASE/EACVI, section 3</A></p>
    <dl class="codes">{ABNORMAL_MOTIONS.map(m => <div key={m}><dt>{MOTION_INFO[m].label}</dt><dd>{MOTION_INFO[m].definition}</dd></div>)}</dl>
    <p>Global dysfunction reduces motion in all segments. A regional abnormality affects some segments more than others. Both can be present. This app never names a coronary artery from wall motion.</p></details>
  <details><summary>How accurate is visual estimation?</summary><p>In one emergency department study of 133 patients with dyspnea, two trained emergency physicians sorted EF as low or normal from the parasternal long axis. Sensitivity for low EF was 98.7% for both. Specificity was 86.2% and 87.9%, against modified Simpson. That study tested categories, not the percentage estimates practiced here. <A href={REFS.unluer}>Visual Estimation of Bedside Echocardiographic EF by Emergency Physicians, West J Emerg Med</A></p></details>
  <details><summary>Scoring tolerance</summary><p>The ±10 and ±5 point tolerances are teaching choices for this app. They are not guideline limits and do not define clinical competence. Both ends count: for a reported 52%, ±5 accepts 47% through 57%, and ±10 accepts 42% through 62%.</p></details>
</>;

export const Help = () => <>
  <h3>Case type</h3><p>Tick actual videos, simulated loops or both. A simulated loop always carries the label Simulated, and its results are counted separately.</p>
  <h3>Cases</h3><p>Add a case pack, which is a ZIP file with one folder per case. Untick a pack to leave it out of practice.</p>
  <h3>Explore</h3><p>Pick a target EF to find the nearest case, or filter by view, image quality and wall motion. The EF stays visible.</p>
  <h3>Guess the EF</h3><p>Choose single or multiple views, watch the loops, then submit one estimate per study. Choose Cannot assess when the images do not allow an estimate. If a clip fails to play, skip the case. It is never counted as wrong.</p>
  <h3>Regional motion</h3><p>Decide whether a regional abnormality is visible. If it is, mark the segments and the type of motion.</p>
  <h3>Viewer</h3><p>Pinch to zoom and drag to move. End-diastole and End-systole buttons appear only for clips with reviewed markers.</p>
  <h3>Keyboard</h3><dl class="codes">{[['Space', 'Play or pause'], ['← →', 'Step one frame'], ['S', 'Half speed'], ['Z', 'Zoom'], ['Shift + arrows', 'Move the zoomed picture'], ['R', 'Replay'], ['F', 'Fullscreen']].map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl><p class="fine">Click or tab to the picture first. Space works anywhere on the page.</p>
</>;

export const About = ({ index }: { index: CaseIndex }) => <>
  <p>Eyeball EF Lab is for education only. It does not analyze new patients, measure EF from video or give treatment advice. Do not use it for clinical decisions.</p>
  <h3>Cases</h3><p>{index.kind === 'fixture' ? 'This build contains nonclinical test patterns only. They are not echocardiograms and their values are placeholders.' : 'The reported EF of an actual video comes from its case file. Recordings are never altered to imitate another EF.'}</p>
  <p>Simulated loops are computer drawings, not patients. Their EF is calculated from the drawn four-chamber outline by the single-plane method of disks. They show one heart shape and size, so they teach the look of contraction, not the variety seen in practice.</p>
  <p>Built-in case set {index.contentVersion}, built {index.createdAt}. {index.studies.length} studies, {index.studies.reduce((n, s) => n + s.clips.length, 0)} clips.</p>
  <h3>Answers</h3><p>Answers stay hidden on screen until you submit. Because the app works offline, its answer key is stored on the device and could be inspected. Treat this as practice, not as an exam.</p>
  <h3>Privacy</h3><p>No account, no analytics and no remote database. Settings, history and case packs stay on this device.</p>
  <h3>References</h3><ul class="plain">
    <li><A href={REFS.asePage}>ASE adult echocardiography reporting guidance, 2025</A></li><li><A href={REFS.wallMotion}>ASE/EACVI chamber quantification, 2015</A></li>
    <li><A href={REFS.tte}>ASE comprehensive adult TTE guideline, 2019</A></li><li><A href={REFS.bse}>BSE minimum dataset for adult TTE</A></li><li><A href={REFS.unluer}>Visual estimation by emergency physicians, West J Emerg Med</A></li></ul>
</>;

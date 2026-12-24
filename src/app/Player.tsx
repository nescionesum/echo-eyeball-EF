import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Clip } from '../shared/model.ts';
import { VIEW_INFO, type View } from '../shared/views.ts';
import { Icon } from './icons.tsx';
import { isPackClip, readClip } from './packs.ts';
import { SimLoop } from './simulator.ts';

const ZOOMS = [1, 1.5, 2, 3];
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const contentUrl = (p: string) => `./content/${p}`;

interface Props {
  clips: Clip[];
  selected: string;
  onSelect(id: string): void;
  /** Called once a clip has shown a picture, or has failed. */
  onStatus?(id: string, status: 'ok' | 'broken'): void;
  /** Offers the outline of a simulated LV. Off before an answer. */
  outline?: boolean;
}

/** Plays one clip at a time and lets the learner switch between the clips it is given. */
export function Player({ clips, selected, onSelect, onStatus, outline }: Props) {
  const clip = clips.find(c => c.id === selected) ?? clips[0]!;
  const views = [...new Set(clips.map(c => c.view))];
  const same = clips.filter(c => c.view === clip.view);
  return (
    <section class="panel viewer" aria-label="Echo viewer">
      <div class="views" role="group" aria-label="View">
        {views.map(v => (
          <button key={v} type="button" aria-pressed={v === clip.view} title={VIEW_INFO[v].name}
            onClick={() => { if (v !== clip.view) onSelect(clips.find(c => c.view === v)!.id); }}>
            <Icon name={VIEW_INFO[v].icon} /><span><b>{v}</b><small>{shortName(v)}</small></span>
          </button>
        ))}
      </div>
      {same.length > 1 && (
        <div class="clip-picker" role="group" aria-label="Clip">
          {same.map((c, i) => <button key={c.id} type="button" aria-pressed={c.id === clip.id} onClick={() => onSelect(c.id)}>Clip {i + 1}</button>)}
        </div>
      )}
      <Stage key={clip.id} clip={clip} label={`${VIEW_INFO[clip.view].name}${same.length > 1 ? `, clip ${same.indexOf(clip) + 1} of ${same.length}` : ''}`} onStatus={onStatus} outline={outline} />
    </section>
  );
}
const shortName = (v: View) => VIEW_INFO[v].name.replace('Apical three-chamber (apical long axis)', 'Apical three-chamber').replace(', level not specified', ', level unknown');

function Stage({ clip, label, onStatus, outline }: { clip: Clip; label: string; onStatus?: Props['onStatus']; outline?: boolean }) {
  const video = useRef<HTMLVideoElement | SimLoop | null>(null), canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLDivElement>(null), seek = useRef<HTMLInputElement>(null);
  const [playing, setPlaying] = useState(false);
  const [slow, setSlow] = useState(false);
  const [state, setState] = useState<'loading' | 'ok' | 'broken'>('loading');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [full, setFull] = useState(false);
  const [phase, setPhase] = useState<'ed' | 'es' | null>(null);
  const [lines, setLines] = useState(false);
  // Clips from a case pack are read from this device's storage first.
  const [src, setSrc] = useState(clip.sim || isPackClip(clip.src) ? undefined : contentUrl(clip.src));
  const [attempt, setAttempt] = useState(0);
  const status = useRef(onStatus);
  status.current = onStatus;

  const paint = useCallback(() => {
    const v = video.current, s = seek.current;
    if (!v || !s) return;
    const f = Math.min(1, v.currentTime / clip.duration);
    s.value = String(Math.round(f * 1000));
    s.style.setProperty('--pct', `${f * 100}%`);
  }, [clip.duration]);

  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function step() { paint(); id = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(id);
  }, [playing, paint]);
  useEffect(() => { if (video.current) video.current.playbackRate = slow ? 0.5 : 1; }, [slow, state]);
  // A detached video element keeps its decoder until the source is removed. Phones have few decoders.
  useEffect(() => { const v = video.current; if (v instanceof HTMLVideoElement) return () => { v.pause(); v.removeAttribute('src'); v.load(); }; }, []);
  useEffect(() => {
    if (!isPackClip(clip.src)) return;
    let url = '', gone = false;
    readClip(clip.src).then(b => { if (gone) return; if (b) setSrc(url = URL.createObjectURL(b)); else failed(); }, () => { if (!gone) failed(); });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [attempt]);
  useEffect(() => {
    if (!clip.sim) return;
    const loop = video.current = new SimLoop(canvas.current!, clip.sim, { play: () => setPlaying(true), pause: () => setPlaying(false), seeked: paint });
    ready();
    return () => loop.pause();
  }, []);
  useEffect(() => { const v = video.current; if (v instanceof SimLoop) { v.outline = lines && !!outline; v.redraw(); } }, [lines, outline]);

  const ready = () => { setState('ok'); status.current?.(clip.id, 'ok'); paint(); if (!reducedMotion()) play(); };
  const failed = () => { setState('broken'); setPlaying(false); status.current?.(clip.id, 'broken'); };

  const play = () => { setPhase(null); void video.current?.play().catch(() => setPlaying(false)); };
  const toggle = () => { if (state !== 'ok') return; if (video.current!.paused) play(); else video.current!.pause(); };
  const goTo = (t: number, p: 'ed' | 'es' | null = null) => {
    const v = video.current; if (!v || state !== 'ok') return;
    v.pause(); v.currentTime = Math.min(Math.max(0, t), clip.duration - 0.001); setPhase(p);
  };
  const step = (d: number) => goTo((Math.floor(video.current!.currentTime / clip.frameStep + 1e-3) + d + 0.5) * clip.frameStep);
  const replay = () => { if (video.current) { video.current.currentTime = 0; play(); } };
  const clampPan = (x: number, y: number, z: number) => { const m = (z - 1) / 2 * 100; return { x: Math.max(-m, Math.min(m, x)), y: Math.max(-m, Math.min(m, y)) }; };
  const applyZoom = (z: number) => { const n = Math.max(1, Math.min(4, z)); setZoom(n); setPan(p => clampPan(p.x, p.y, n)); };
  const nextZoom = () => applyZoom(ZOOMS.find(z => z > zoom + 0.01) ?? 1);

  // Fullscreen fills the window with CSS. The browser's own fullscreen is added where it exists.
  // Android WebView and iPhone Safari do not offer it for page elements.
  const setFullscreen = (on: boolean) => {
    setFull(on);
    if (on) void root.current?.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  useEffect(() => {
    if (!full) return;
    document.documentElement.classList.add('immersive');
    const change = () => { if (!document.fullscreenElement) setFull(false); };
    const exit = () => setFullscreen(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false); };
    document.addEventListener('fullscreenchange', change); document.addEventListener('ef-exit-fullscreen', exit); document.addEventListener('keydown', key);
    return () => { document.documentElement.classList.remove('immersive'); document.removeEventListener('fullscreenchange', change); document.removeEventListener('ef-exit-fullscreen', exit); document.removeEventListener('keydown', key); };
  }, [full]);

  // Space works anywhere on the page. The other keys work while the picture has focus.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || e.repeat || el.closest('input,select,button,a,summary,textarea,.screen') || document.querySelector('dialog[open]')) return;
      e.preventDefault(); toggle();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const a = arrows[e.key];
    if (e.shiftKey && a && zoom > 1) setPan(p => clampPan(p.x + a[0] * 8, p.y + a[1] * 8, zoom));
    else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
    else if (e.key === ' ') toggle(); else if (e.key === 'r') replay(); else if (e.key === 's') setSlow(v => !v);
    else if (e.key === 'z') nextZoom(); else if (e.key === 'f') setFullscreen(!full); else return;
    e.preventDefault();
  };

  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef({ gap: 0, zoom: 1 });
  const onDown = (e: PointerEvent) => {
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (zoom > 1 || touches.current.size > 1) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (touches.current.size === 2) { const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }]; pinch.current = { gap: Math.hypot(a.x - b.x, a.y - b.y), zoom }; }
  };
  const onMove = (e: PointerEvent) => {
    const from = touches.current.get(e.pointerId); if (!from) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      if (pinch.current.gap > 0) applyZoom(pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.gap);
    } else if (zoom > 1) setPan(p => clampPan(p.x + (e.clientX - from.x) / box.width * 100, p.y + (e.clientY - from.y) / box.height * 100, zoom));
  };
  const onUp = (e: PointerEvent) => { touches.current.delete(e.pointerId); };
  const retry = () => { setState('loading'); if (isPackClip(clip.src)) { setSrc(undefined); setAttempt(n => n + 1); } else (video.current as HTMLVideoElement).load(); };

  const caption = state === 'loading' ? 'Loading' : state === 'broken' ? 'Unavailable' : phase === 'ed' ? 'End-diastole' : phase === 'es' ? 'End-systole' : playing ? (slow ? 'Playing at half speed' : 'Playing') : 'Paused';
  return (
    <div class={`stage-wrap${full ? ' full' : ''}`} ref={root}>
      <div class={`screen${zoom > 1 ? ' zoomed' : ''}`} tabIndex={0} role="group" aria-label={`${label}. Arrow keys step frames. Space plays or pauses. S changes speed, Z zooms, R replays, F toggles fullscreen.`}
        onKeyDown={onKey} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {clip.sim ? <canvas ref={canvas} role="img" aria-label={`Simulated loop. ${label}`} style={{ transform: `translate(${pan.x}%, ${pan.y}%) scale(${zoom})` }} />
        : <video ref={video as { current: HTMLVideoElement | null }} src={src} muted loop playsInline preload="auto" disablePictureInPicture disableRemotePlayback tabIndex={-1}
          aria-label={label} style={{ transform: `translate(${pan.x}%, ${pan.y}%) scale(${zoom})` }}
          onLoadedData={ready} onError={e => { if (e.currentTarget.getAttribute('src')) failed(); }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onSeeked={paint} />}
        {state === 'broken' && <div class="broken" role="alert"><p>This clip could not be played. It will not count against you.</p><button type="button" onClick={retry}>Try clip again</button></div>}
      </div>
      {/* Outside the picture, so nothing covers the recording. */}
      <div class="status"><b>{clip.view}</b>{clip.sim && <b class="sim">Simulated</b>}<span class={playing ? '' : 'still'} data-testid="play-state">{caption}</span></div>
      <input ref={seek} class="seek" type="range" min="0" max="1000" defaultValue="0" step="1" aria-label="Scrub through the loop" disabled={state !== 'ok'}
        onInput={e => { const v = video.current!; v.pause(); setPhase(null); v.currentTime = Math.min(+e.currentTarget.value / 1000 * clip.duration, clip.duration - 0.001); e.currentTarget.style.setProperty('--pct', `${+e.currentTarget.value / 10}%`); }} />
      <div class="transport">
        <button type="button" class="primary" disabled={state !== 'ok'} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : 'Play'}</button>
        <button type="button" disabled={state !== 'ok'} onClick={replay}><Icon name="replay" />Replay</button>
        <button type="button" aria-pressed={slow} onClick={() => setSlow(!slow)}><Icon name="slow" />0.5×</button>
        <button type="button" class="icon" disabled={state !== 'ok'} aria-label="Previous frame" onClick={() => step(-1)}><Icon name="prev" /></button>
        <button type="button" class="icon" disabled={state !== 'ok'} aria-label="Next frame" onClick={() => step(1)}><Icon name="next" /></button>
        <button type="button" class="icon" aria-label={`Zoom, now ${zoom.toFixed(1)} times`} aria-pressed={zoom > 1} onClick={nextZoom}><Icon name="zoom" />{+zoom.toFixed(1)}×</button>
        <button type="button" class="icon" aria-pressed={full} aria-label={full ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => setFullscreen(!full)}><Icon name="full" /></button>
        {clip.phases?.ed !== undefined && <button type="button" class="phase" disabled={state !== 'ok'} aria-pressed={phase === 'ed'} onClick={() => goTo(clip.phases!.ed!, 'ed')}><Icon name="ed" />End-diastole</button>}
        {clip.phases?.es !== undefined && <button type="button" class="phase" disabled={state !== 'ok'} aria-pressed={phase === 'es'} onClick={() => goTo(clip.phases!.es!, 'es')}><Icon name="es" />End-systole</button>}
        {clip.sim && outline && <button type="button" class="phase" aria-pressed={lines} onClick={() => setLines(!lines)}><Icon name="short" />LV outline</button>}
      </div>
    </div>
  );
}

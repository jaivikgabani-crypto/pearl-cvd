'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { band, bandPan, clampPan, coast, elasticScale, fitIn, frames, INFO_PART, infoLift, infoStays, ONE, panRoom, PHOTO_GAP, type Pt, pullCloses, pullFade, pullScale, spring, STEP, swipeTo, wheelScale, type Zoom, zoomAt } from '@/lib/photoGesture';
import type { PhotoInfo } from '@/lib/photoInfo';
import { originalLink, photoLinks } from '@/lib/photos';
import { photoBytes, photoFile } from '@/lib/sharePhoto';
import { useWheel } from '@/lib/useWheel';
import PhotoInfoPanel from './PhotoInfoPanel';
import SharePhoto, { barBtn, ShareIcon, useShares } from './SharePhoto';
import ShareTray from './ShareTray';

export interface GalleryPhoto { src: string; full?: string | null; alt: string; /** store path: the original is asked for when it is opened */ path?: string | null; /** what the Info panel says */ info?: PhotoInfo }

// Thumbnail loading (owner 22-12-2026, iPhone): Safari choked on 17+ previews downloading at once and left some half-drawn (5–30 %). A lazy
// thumbnail waits until it is near the screen and for one of SLOTS load slots; a load not finished in STALL_MS is dropped and asked again
// once or twice with a fresh signed link (a new URL, so not the cut copy in the cache). The bytes come by fetch, not <img>: a JPEG cut
// mid-way still fires onLoad with its full size, but its body is shorter than Content-Length. Where fetch is blocked, a plain <img>.
const SLOTS = 4; const STALL_MS = 15_000; const TRIES = 2;
let busy = 0; const waiting: (() => void)[] = [];
const take = () => new Promise<void>((res) => { if (busy < SLOTS) { busy++; res(); } else waiting.push(() => { busy++; res(); }); });
/** the whole photo as an object URL · 'plain' = no answer to a fetch (blocked / offline), let <img> try · null = cut, refused or stalled */
async function whole(url: string, signal: AbortSignal): Promise<string | 'plain' | null> {
  if (!/^(https?:|\/)/.test(url)) return 'plain';
  let r: Response; try { r = await fetch(url, { signal }); } catch { return signal.aborted ? null : 'plain'; }
  if (!r.ok) return null;
  try { const b = await r.blob(); const len = r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length')); return !b.size || (len && b.size < len) ? null : URL.createObjectURL(b); } catch { return null; }
}
const give = () => { busy = Math.max(0, busy - 1); waiting.shift()?.(); };
/** A small photo preview; tap opens it inside the app, with a ✕ to close (owner 14-12-2026: "a cross to close it, everywhere;
 *  photos open inside the app, not in another link"). Esc or a pull down also closes it. `full` is a sharper copy.
 *  Full screen with zoom (owner 27-12-2026, `Viewer` below); the other photos of the same group are one swipe, ‹ › button or arrow key away. The group is `gallery` when given, else the photos inside the
 *  nearest [data-photo-group], else the photos next to this one (its grid or row). */
// fit 'contain' (owner 16-12-2026, photo-first): the whole photo, never cropped again, on the frame's own background. lazy: list grids.
// fit 'natural' (owner 19-12-2026): the photo at its own aspect ratio, as wide as the fixed height makes it (photo strips).
// trigger: other content for the button (e.g. a 📷 peek in a text list) instead of the photo itself.
export default function PhotoView({ src, full, alt, className = 'h-12 w-12', onError, gallery, startIndex, fit = 'cover', lazy = false, trigger, path, info }:
  { src: string | null | undefined; full?: string | null; alt: string; className?: string; onError?: () => void; gallery?: GalleryPhoto[]; startIndex?: number;
    fit?: 'cover' | 'contain' | 'natural'; lazy?: boolean; trigger?: React.ReactNode; /** store path: fresh preview links on a retry, the original on demand */ path?: string | null; /** about this photo, for the Info panel */ info?: PhotoInfo }) {
  const [open, setOpen] = useState<{ list: GalleryPhoto[]; i: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // 21-12-2026: a preview copy that fails, decodes empty or looks cut (a thin strip) shows the full original instead
  const [useFull, setUseFull] = useState(false); const [orig, setOrig] = useState<string | null>(null);
  // lazy: the link being loaded (null = waiting for the screen / a slot), the attempt number, whether this photo holds a slot
  const [load, setLoad] = useState<{ src: string; url: string; n: number } | null>(null); const [tries, setTries] = useState(0);
  const hold = useRef(false); const blob = useRef<string | null>(null); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const free = useCallback(() => { clearTimeout(timer.current); if (hold.current) { hold.current = false; give(); } }, []);
  useLayoutEffect(() => { const el = btn.current; if (el && info) infos.set(el, info); });   // the neighbours of a group read it from here
  useEffect(() => {
    if (!lazy || !src || trigger) return; let live = true; const el = btn.current; const ctl = new AbortController();
    const stop = () => { live = false; ctl.abort(); free(); if (blob.current) { URL.revokeObjectURL(blob.current); blob.current = null; } };
    const start = async () => {
      const url = tries && path ? (await photoLinks([path], 'preview', true).catch(() => ({} as Record<string, string>)))[path] ?? src : src;
      await take(); if (!live) { give(); return; }
      hold.current = true; const again = () => { free(); if (live) setTries((t) => (t < TRIES ? t + 1 : t)); };
      // slow factory Wi-Fi: each try waits longer; the last one hands the link to <img> instead of leaving a grey box
      timer.current = setTimeout(() => { ctl.abort(); if (tries >= TRIES && live) { free(); setLoad({ src, url, n: tries }); } else again(); }, STALL_MS * (tries + 1));
      const got = await whole(url, ctl.signal);
      if (!live) { if (got?.startsWith('blob:')) URL.revokeObjectURL(got); return; }
      if (got?.startsWith('blob:')) { blob.current = got; setLoad({ src, url: got, n: tries }); }
      else if (ctl.signal.aborted) return;
      else if (got === 'plain' || tries >= TRIES) setLoad({ src, url, n: tries });   // the last try shows whatever the browser can
      else again();
    };
    if (!el || typeof IntersectionObserver === 'undefined') void start();
    else { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); void start(); } }, { rootMargin: '300px' }); io.observe(el);
      return () => { io.disconnect(); stop(); }; }
    return stop;
  }, [lazy, src, tries, path, trigger, free]);
  if (!src) return null;
  const alt2 = (full && full !== src ? full : null) ?? orig; const queued = lazy && !trigger;
  const shown = useFull && alt2 ? alt2 : queued ? (load?.src === src ? load.url : null) : src;
  // a lazy thumbnail that failed: a fresh link first, then the original (asked for now when only its path is known), else onError
  const fallback = (bad = false) => { free();
    if (queued && !bad && tries < TRIES) { setTries((t) => t + 1); return; }
    if (alt2 && !useFull) setUseFull(true);
    else if (path && !orig && !useFull) void originalLink(path).then((url) => { if (url) { setOrig(url); setUseFull(true); } else onError?.(); });
    else onError?.(); };
  const show = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (gallery?.length) { setOpen({ list: gallery, i: Math.min(startIndex ?? Math.max(0, gallery.findIndex((g) => g.src === src)), gallery.length - 1) }); return; }
    const list = groupOf(btn.current); const i = list.findIndex((g) => g.el === btn.current);
    setOpen(i >= 0 ? { list, i } : { list: [{ src, full: full ?? orig, alt, path, info }], i: 0 });
  };
  return (
    <>
      <button ref={btn} type="button" onClick={show} aria-label={`Open ${alt}`} data-photo-src={src} data-photo-full={full ?? orig ?? ''} data-photo-alt={alt} data-photo-path={path ?? ''}
              className={`${className} shrink-0 overflow-hidden ${trigger ? '' : `rounded-lg ${fit === 'cover' ? 'bg-slate-200' : ''}`}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
        {trigger ?? (shown ? <img key={`${shown}|${load?.n ?? 0}`} src={shown} alt={alt} decoding={lazy ? 'async' : undefined} className={fit === 'natural' ? 'block h-full w-auto max-w-full' : `h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
          onError={() => fallback()} onLoad={(e) => { const im = e.currentTarget; free();
            if (looksBroken(im) && !useFull) fallback(true); }} /> : <span className="sr-only">{alt} · loading</span>)}
      </button>
      {open && createPortal(<Viewer list={open.list} start={open.i} close={() => setOpen(null)} />, document.body)}
    </>
  );
}

/** a loaded photo that is not usable: no pixels, or a strip far thinner than any camera photo (a cut preview) */
export const looksBroken = (im: HTMLImageElement) => { const w = im.naturalWidth, h = im.naturalHeight;
  return !w || !h || w / h > 5 || h / w > 5; };

const infos = new WeakMap<Element, PhotoInfo>();
/** the photos shown together with this one, in page order */
function groupOf(el: HTMLElement | null): (GalleryPhoto & { el: Element })[] {
  if (!el) return [];
  const read = (root: Element) => [...root.querySelectorAll('button[data-photo-src]')].map((b) => ({ el: b,
    src: b.getAttribute('data-photo-src') || '', full: b.getAttribute('data-photo-full') || null, alt: b.getAttribute('data-photo-alt') || '', path: b.getAttribute('data-photo-path') || null, info: infos.get(b) }));
  const g = el.closest('[data-photo-group]'); if (g) return read(g);
  let p: Element | null = el.parentElement;
  for (let up = 0; p && up < 3; up++, p = p.parentElement) { const r = read(p); if (r.length > 1) return r; }
  return read(el.parentElement ?? el);
}

const MAX = 5, TAP_ZOOM = 2.5, TAP_MS = 280;
const mod = (k: number, n: number) => ((k % n) + n) % n;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const matrix = (el: Element) => new DOMMatrix(getComputedStyle(el).transform);
const stopRun = (el: Element | null) => el?.getAnimations().forEach((a) => a.cancel());
/** move an element through the moments of a spring. The browser runs it, so it stays smooth while React works, and a finger can catch it */
function glide(el: HTMLElement | null, to: string, way: string[], done?: () => void) {
  if (!el) return; stopRun(el); el.style.transform = to;
  if (calm() || way.length < 2 || !el.animate) { done?.(); return; }
  const a = el.animate(way.map((transform) => ({ transform })), { duration: (way.length - 1) * STEP, easing: 'linear' });
  if (done) a.onfinish = done;
}
const zoomCss = (z: Zoom) => (z.s === 1 && !z.x && !z.y ? '' : `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.s})`);
const moveCss = (x: number, y = 0) => (x || y ? `translate3d(${x}px, ${y}px, 0)` : '');
/** from one zoom to another on a spring */
const springZoom = (a: Zoom, b: Zoom) => frames<[number]>((ms) => [spring(1, 0, ms / 1000)], [0], [0.001]).map(([r]) => zoomCss({ s: b.s + (a.s - b.s) * r, x: b.x + (a.x - b.x) * r, y: b.y + (a.y - b.y) * r }) || 'translate3d(0px, 0px, 0) scale(1)');

type Gest = { mode: 'wait' | 'swipe' | 'pull' | 'pan' | 'pinch' | 'info' | 'off'; /** where the finger, the photo and the track were */ sx: number; sy: number; z: Zoom; ox: number; d0: number; mid: Pt; x: number; y: number; t: number; vx: number; vy: number };

/** Full screen, edge to edge, black (owner 27-12-2026, PR 160; iOS Photos feel, PR 161). Three photos lie on one track (before, this, next): a
 *  sideways drag moves it with the finger (rubber band at the first and last), a pull down closes, a swipe up or ⓘ shows Info, two fingers or a
 *  double tap zoom, one tap hides the bars. While a finger is down the transforms are written straight to the elements, so a drag never waits
 *  for React; on lift a spring takes over with the finger's speed (lib/photoGesture.ts). */
function Viewer({ list, start, close }: { list: GalleryPhoto[]; start: number; close: () => void }) {
  const n = list.length; const [pos, setPos] = useState(start); const i = mod(pos, n);
  const [info, setInfo] = useState(false); const infoOn = useRef(false); const panel = useRef<HTMLDivElement>(null); const [dims, setDims] = useState<Record<string, { w: number; h: number }>>({});   // of the copies loaded so far
  const [zoomedAt, setZoomedAt] = useState<number | null>(null); const zoomed = zoomedAt === pos; const [bars, setBars] = useState(true);
  const root = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), photo = useRef<HTMLImageElement>(null);
  const zoom = useRef<Zoom>(ONE); const pts = useRef(new Map<number, Pt>()); const gest = useRef<Gest | null>(null);
  const slide = useRef<{ d: number; t: number } | null>(null); const tap = useRef<{ x: number; y: number; t: number; wait: number } | null>(null); const leaving = useRef(0);
  const cur0 = list[i];
  // the original is asked for when a photo is opened (owner 22-12-2026: not for every thumbnail on the page)
  const [fulls, setFulls] = useState<Record<string, string>>({});
  const fullOf = (p: GalleryPhoto) => p.full || (p.path ? fulls[p.path] : null) || null;
  const curFull = fullOf(cur0);
  useEffect(() => { const pth = cur0.path; if (cur0.full || !pth || fulls[pth]) return; let live = true;
    void photoLinks([pth], 'original').then((r) => { if (live && r[pth]) setFulls((f) => ({ ...f, [pth]: r[pth] })); }).catch(() => undefined);
    return () => { live = false; }; }, [cur0.full, cur0.path, fulls]);
  // 21-12-2026 (pre-launch): the cached preview (`src`) shows at once; the sharper `full` copy loads in the background and swaps in when
  // it has arrived (kept on the preview if it fails), so it is there for a zoom. Per photo: sharp = full copy ready, seen = 'ok' | 'bad' for what is on screen.
  const [sharp, setSharp] = useState<Record<number, true>>({});
  const [seen, setSeen] = useState<Record<string, 'ok' | 'bad'>>({});
  const [tries, setTries] = useState(0);
  const sized = (key: string, im: HTMLImageElement) => setDims((m) => ({ ...m, [key]: { w: im.naturalWidth, h: im.naturalHeight } }));
  // 27-12-2026: the sharp copy comes as bytes, once: the same bytes are what Share sends, so the share sheet opens on the first tap
  const [got, setGot] = useState<Record<string, { url: string; blob: Blob }>>({}); const urls = useRef<string[]>([]);
  useEffect(() => { const u = urls.current; return () => { u.forEach((x) => URL.revokeObjectURL(x)); u.length = 0; }; }, []);
  useEffect(() => {
    const full = curFull; if (!full || full === cur0.src || sharp[i]) return;
    let live = true; const im = new Image(); const ctl = new AbortController();
    void photoBytes(full, ctl.signal).then((blob) => {
      if (!live) return; const url = blob ? URL.createObjectURL(blob) : full; if (blob) urls.current.push(url);
      im.onload = () => { if (live && !looksBroken(im)) { if (blob) setGot((m) => ({ ...m, [full]: { url, blob } })); sized(`${url}#${tries}`, im); setSeen((m) => ({ ...m, [`${url}#${tries}`]: 'ok' })); setSharp((s) => ({ ...s, [i]: true })); } };
      im.src = url;
    });
    return () => { live = false; ctl.abort(); };
  }, [i, curFull, cur0.src, sharp, tries]);
  /** the sharpest copy of a photo of the group that can be reached, as bytes */
  const bytes = async (k: number, signal?: AbortSignal) => { const p = list[k]; const f = p.full || (p.path ? fulls[p.path] ?? await originalLink(p.path) : null); return (f && (got[f]?.blob ?? await photoBytes(f, signal))) || photoBytes(p.src, signal); };
  const [tray, setTray] = useState(false); const shares = useShares();
  /** what is on screen of photo k */
  const look = (k: number) => { const p = list[k], full = fullOf(p); const url = sharp[k] && full ? got[full]?.url ?? full : p.src; const key = `${url}#${tries}`; return { url, key, state: seen[key], better: !sharp[k] && !!full && full !== p.src }; };
  // the preview failed / is cut: go straight to the full original; only when that fails too, say so (Retry)
  const toFull = (k: number) => { const l = look(k); if (l.better) setSharp((s) => ({ ...s, [k]: true })); else setSeen((m) => ({ ...m, [l.key]: 'bad' })); };
  const state = look(i).state;

  // ── moving things: the track (swipe), the photo in the middle (zoom, pan, pull down), the stage and the panel (Info) ──
  const view = () => { const r = root.current!; return { w: r.clientWidth, h: r.clientHeight }; };
  /** a point of the screen, from the middle of the view */
  const rel = (x: number, y: number): Pt => { const v = view(), r = root.current!.getBoundingClientRect(); return { x: x - r.left - v.w / 2, y: y - r.top - v.h / 2 }; };
  const fit = () => { const im = photo.current; return fitIn({ w: im?.naturalWidth ?? 0, h: im?.naturalHeight ?? 0 }, view()); };
  const put = (x: number) => { const t = track.current; if (!t) return; stopRun(t); t.style.transform = moveCss(x); };
  const fade = (a: number, smooth = false) => { const r = root.current; if (!r) return; r.style.transition = smooth && !calm() ? 'background-color 220ms ease' : 'none'; r.style.backgroundColor = a < 1 ? `rgba(0,0,0,${a})` : ''; r.style.setProperty('--fade', String(a < 1 ? Math.max(0, a * 2 - 1) : 1)); };
  const setZ = (z: Zoom, how: 'finger' | 'spring' = 'finger') => {
    const im = photo.current; if (!im) return; const from = zoom.current; zoom.current = z; setZoomedAt(z.s > 1 ? pos : null);
    if (how === 'spring') glide(im, zoomCss(z), springZoom(from, z)); else { stopRun(im); im.style.transform = zoomCss(z); }
  };
  const settled = (z: Zoom) => (z.s <= 1 ? ONE : clampPan({ s: Math.min(z.s, MAX), x: z.x, y: z.y }, fit(), view()));
  /** let go of a zoomed photo: it goes on with the finger's speed (px/ms), slows down and bounces softly at its edge */
  const fling = (vx: number, vy: number) => {
    const im = photo.current, from = zoom.current; if (!im) return; const room = panRoom(from.s, fit(), view()), end = settled(from);
    if (calm()) { setZ(end); return; }
    const x = coast(from.x, room.x ? vx : 0, room.x), y = coast(from.y, room.y ? vy : 0, room.y);
    const way = frames((ms) => [x(ms), y(ms)], [x(1e5), y(1e5)], [0.4, 0.4], 2500); const last = way[way.length - 1];
    const to = { s: from.s, x: last[0], y: last[1] }; zoom.current = to; glide(im, zoomCss(to), way.map(([px, py]) => zoomCss({ s: from.s, x: px, y: py })));
  };
  /** the Info panel `p` of the way in (0 closed, 1 open), with the photo moved up to make room */
  const lift = (p: number, smooth = false) => {
    const st = stage.current, pn = panel.current; if (!st || !pn) return; const h = view().h * INFO_PART;
    const at = (q: number) => { const l = infoLift(q, fit(), view()); return { stage: l.y || l.s !== 1 ? `translate3d(0px, ${l.y}px, 0) scale(${l.s})` : '', panel: `translate3d(0px, ${(1 - Math.min(1, q)) * h}px, 0)` }; };
    if (!smooth) { stopRun(st); stopRun(pn); st.style.transform = at(p).stage; pn.style.transform = at(p).panel; return; }
    const now = 1 - matrix(pn).m42 / h; const way = frames<[number]>((ms) => [p + spring(now - p, 0, ms / 1000)], [p], [0.002]).map(([q]) => at(q));
    glide(st, at(p).stage, way.map((w) => w.stage || 'translate3d(0px, 0px, 0) scale(1)')); glide(pn, at(p).panel, way.map((w) => w.panel));
  };
  const showInfo = (on: boolean) => { infoOn.current = on; setInfo(on); if (on) { setBars(true); if (zoom.current.s > 1) setZ(ONE, 'spring'); } lift(on ? 1 : 0, true); };
  /** the photo that was sliding in is the middle one now */
  const land = useCallback(() => { const s = slide.current; if (!s) return; clearTimeout(s.t); slide.current = null; flushSync(() => setPos((p) => p + s.d)); }, []);
  useLayoutEffect(() => {   // same moment as the photos change places: no jump to see
    zoom.current = ONE; stage.current?.querySelectorAll('img').forEach((im) => { stopRun(im); im.style.transform = ''; });
    stopRun(track.current); if (track.current) track.current.style.transform = '';
    if (infoOn.current) lift(1, true);
  }, [pos]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** the track springs to where it belongs, starting with the finger's speed (px/ms); `d` = which way the group moves on */
  const slideTo = useCallback((d: number, v = 0) => {
    const t = track.current; if (!t) return; const x0 = matrix(t).m41, to = d ? -d * (t.clientWidth + PHOTO_GAP) : 0;
    const way = frames<[number]>((ms) => [to + spring(x0 - to, v * 1000, ms / 1000)], [to], [0.5]).map(([x]) => `translate3d(${x}px, 0px, 0)`);
    if (d) slide.current = { d, t: window.setTimeout(land, way.length * STEP + 60) };
    glide(t, moveCss(to), way, d ? land : undefined);
  }, [land]);
  const at = useRef(start); useLayoutEffect(() => { at.current = pos; });
  const go = useCallback((d: number) => {
    if (leaving.current) return; land();
    if (at.current + d < 0 || at.current + d >= n) return;   // the first and the last photo are the ends
    zoom.current = ONE; stopRun(photo.current); if (photo.current) photo.current.style.transform = '';
    if (calm()) { setPos((p) => p + d); return; }
    slideTo(d);
  }, [n, land, slideTo]);
  useEffect(() => () => { clearTimeout(slide.current?.t); clearTimeout(tap.current?.wait); clearTimeout(leaving.current); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (tray) { if (e.key === 'Escape') setTray(false); return; } if (e.key === 'Escape') { if (infoOn.current) showInfo(false); else close(); } else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [close, go, tray]);   // eslint-disable-line react-hooks/exhaustive-deps -- showInfo reads refs
  // iOS Safari paints the strip behind the clock and battery in the theme colour: black while the photo is open
  useEffect(() => {
    const was = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.getAttribute('content') ?? ''] as const);
    was.forEach(([m]) => m.setAttribute('content', '#000000'));
    return () => was.forEach(([m, c]) => { if (m.getAttribute('content') === '#000000') m.setAttribute('content', c); });   // a theme changed meanwhile stays
  }, []);
  useEffect(() => { const turn = () => { pts.current.clear(); gest.current = null; put(0); fade(1); setZ(settled(zoom.current)); lift(infoOn.current ? 1 : 0); }; window.addEventListener('resize', turn); return () => window.removeEventListener('resize', turn); }, [pos]);   // eslint-disable-line react-hooks/exhaustive-deps
  // the Info panel is pulled down by its grip, or by its text once that is scrolled to the top (listeners put on once: a redraw must not lose a drag)
  const panelDo = useRef({ lift, showInfo, view }); useEffect(() => { panelDo.current = { lift, showInfo, view }; });
  useEffect(() => {
    const pn = panel.current; if (!pn) return; let s: { x: number; y: number; t: number; last: number; v: number; on: boolean; ok: boolean } | null = null;
    const start = (e: TouchEvent) => { const t = e.touches[0]; const body = pn.querySelector('[data-info-body]'); const grip = !!(e.target as Element).closest('[data-info-grip]');
      s = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: e.timeStamp, last: t.clientY, v: 0, on: false, ok: grip || (body?.scrollTop ?? 0) <= 0 } : null; };
    const move = (e: TouchEvent) => { if (!s?.ok) return; const t = e.touches[0]; const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (!s.on) { if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return; if (dy <= 0 || Math.abs(dx) > dy) { s.ok = false; return; } s.on = true; }
      if (e.cancelable) e.preventDefault(); s.v = (t.clientY - s.last) / Math.max(1, e.timeStamp - s.t); s.last = t.clientY; s.t = e.timeStamp; panelDo.current.lift(Math.max(0, 1 - Math.max(0, dy) / (panelDo.current.view().h * INFO_PART))); };
    const end = (e: TouchEvent) => { if (!s?.on) { s = null; return; } const dy = s.last - s.y; panelDo.current.showInfo(e.type !== 'touchcancel' && infoStays(1 - dy / (panelDo.current.view().h * INFO_PART), s.v)); s = null; };
    pn.addEventListener('touchstart', start, { passive: true }); pn.addEventListener('touchmove', move, { passive: false }); pn.addEventListener('touchend', end); pn.addEventListener('touchcancel', end);
    return () => { pn.removeEventListener('touchstart', start); pn.removeEventListener('touchmove', move); pn.removeEventListener('touchend', end); pn.removeEventListener('touchcancel', end); };
  }, []);

  /** where a finger starts (again): one finger drags, two pinch */
  const begin = (mode: Gest['mode'], now: number, ox = 0) => {
    const p = [...pts.current.values()]; const two = p.length > 1;
    gest.current = { mode, sx: p[0].x, sy: p[0].y, z: zoom.current, ox, d0: two ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 : 0, mid: two ? rel((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2) : rel(p[0].x, p[0].y), x: p[0].x, y: p[0].y, t: now, vx: 0, vy: 0 };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button || leaving.current) return; if (e.isPrimary) pts.current.clear(); else if (pts.current.size > 1 || infoOn.current) return;   // a third finger does nothing; no pinch beside the Info panel
    stage.current?.setPointerCapture?.(e.pointerId);
    if (e.isPrimary) {   // caught while it still moves: the finger takes it from where it is
      const t = track.current!, w = t.clientWidth + PHOTO_GAP, x = matrix(t).m41, d = slide.current?.d ?? 0; land(); const ox = Math.abs(x + d * w) < 1 ? 0 : x + d * w; put(ox);
      const im = photo.current; if (im && !d && im.getAnimations().length) { const m = matrix(im); setZ({ s: m.a, x: m.m41, y: m.m42 }); }
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin(zoom.current.s > 1 ? 'pan' : ox ? 'swipe' : 'wait', e.timeStamp, ox); return;
    }
    if (!pts.current.size) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); put(0); fade(1, true); begin('pinch', e.timeStamp);
  };
  const moved = useRef(false);   // since the first finger came down: then it is no tap
  /** how far the track moves for a finger `dx` from the start: rubber band past the first and the last photo, and the stage is smaller beside Info */
  const sideways = (dx: number) => { const k = stage.current ? matrix(stage.current).a || 1 : 1; const x = dx / k, v = view();
    return band(x, pos >= n - 1 ? 0 : -Infinity, pos <= 0 ? 0 : Infinity, v.w); };
  const move = (e: React.PointerEvent) => {
    const g = gest.current; if (!g || !pts.current.has(e.pointerId)) return; pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.mode === 'pinch') {
      const [a, b] = [...pts.current.values()]; if (!b) return; moved.current = true;
      setZ(zoomAt(g.z, elasticScale(g.z.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d0, MAX), MAX, g.mid, rel((a.x + b.x) / 2, (a.y + b.y) / 2), true)); return;
    }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy; const now = e.timeStamp, dt = Math.max(1, now - g.t);
    g.vx = g.vx * 0.3 + ((e.clientX - g.x) / dt) * 0.7; g.vy = g.vy * 0.3 + ((e.clientY - g.y) / dt) * 0.7; g.x = e.clientX; g.y = e.clientY; g.t = now;
    if (Math.hypot(dx, dy) > 8) moved.current = true;
    if (g.mode === 'wait' && moved.current) g.mode = Math.abs(dx) > Math.abs(dy) ? (n > 1 ? 'swipe' : 'off') : infoOn.current || dy < 0 ? 'info' : 'pull';
    if (g.mode === 'pan') { if (moved.current) setZ(bandPan({ s: g.z.s, x: g.z.x + dx, y: g.z.y + dy }, fit(), view())); }
    else if (g.mode === 'swipe') put(sideways(g.ox + dx));
    else if (g.mode === 'info') lift(Math.min(1, Math.max(0, (infoOn.current ? 1 : 0) - dy / (view().h * INFO_PART))));
    else if (g.mode === 'pull') { const h = view().h, y = band(dy, 0, Infinity, h * 0.2); setZ({ s: pullScale(y, h), x: dx, y }); fade(pullFade(Math.max(0, dy), h)); }
  };
  const up = (e: React.PointerEvent) => {
    const g = gest.current; if (!pts.current.delete(e.pointerId)) return; const lost = e.type === 'pointercancel';
    if (g?.mode === 'pinch') { const z = zoom.current; const s = Math.min(MAX, Math.max(1, z.s));   // over-zoom springs back around the fingers
      const to = settled(s < 1.05 ? ONE : zoomAt(z, s, MAX, g.mid)); if (to.s !== z.s || to.x !== z.x || to.y !== z.y) setZ(to, 'spring'); }
    if (pts.current.size) { begin(zoom.current.s > 1 ? 'pan' : 'off', e.timeStamp); return; }   // one finger of two lifted: go on dragging, never swipe
    gest.current = null; const was = moved.current; moved.current = false; if (!g) return;
    const still = e.timeStamp - g.t > 90; const vx = still ? 0 : g.vx, vy = still ? 0 : g.vy, dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (g.mode === 'pan') { if (was) { fling(lost ? 0 : vx, lost ? 0 : vy); return; } }
    if (g.mode === 'swipe') { let d = lost ? 0 : swipeTo(g.ox + dx, vx, view().w); if (pos + d < 0 || pos + d >= n) d = 0; slideTo(d, lost ? 0 : vx); return; }
    if (g.mode === 'info') { showInfo(lost ? infoOn.current : infoStays((infoOn.current ? 1 : 0) - dy / (view().h * INFO_PART), vy)); return; }
    if (g.mode === 'pull') {
      if (lost || !pullCloses(dy, vy, view().h)) { setZ(ONE, 'spring'); fade(1, true); return; }
      if (calm()) { close(); return; } const z = zoom.current; setZ({ s: z.s * 0.9, x: z.x + vx * 120, y: view().h }, 'spring'); fade(0, true); leaving.current = window.setTimeout(close, 220); return;
    }
    if (was || lost || g.mode === 'pinch' || g.mode === 'off') return;
    if (infoOn.current) { showInfo(false); return; }   // a tap on the photo closes Info
    const last = tap.current; clearTimeout(last?.wait);
    if (last && e.timeStamp - last.t < TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 32) {   // the second tap: zoom here, or back
      tap.current = null; setZ(zoom.current.s > 1 ? ONE : settled(zoomAt(ONE, TAP_ZOOM, MAX, rel(e.clientX, e.clientY))), 'spring'); return;
    }
    tap.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, wait: window.setTimeout(() => { tap.current = null; setBars((b) => !b); }, TAP_MS) };
  };
  useWheel(stage, (e) => { if (slide.current || gest.current || infoOn.current) return; setZ(settled(zoomAt(zoom.current, wheelScale(zoom.current.s, e.deltaY, e.ctrlKey), MAX, rel(e.clientX, e.clientY)))); });

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // owner 19-12-2026: fixed dark-on-photo colours (arbitrary values are not remapped by the dark theme), the same in Light and Dark
  const roundBtn = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-[rgba(255,255,255,0.6)] bg-[rgba(0,0,0,0.6)] text-[#fff]';
  const bar = `absolute z-[1] transition-opacity duration-200 motion-reduce:transition-none ${bars ? 'opacity-[var(--fade,1)]' : 'pointer-events-none opacity-0'}`;
  const show = () => setBars(true);   // the Tab key reaches a hidden button: it shows again
  return (
    <div ref={root} className="fixed inset-0 z-[60] min-h-[100dvh] select-none overflow-hidden bg-[#000] print:hidden" onClick={stop} role="dialog" aria-modal="true" aria-label={cur0.alt}>
      <div ref={stage} data-photo-stage className="absolute inset-0 touch-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ cursor: zoomed ? 'grab' : undefined }}>
        <div ref={track} className="absolute inset-0">
          {(n > 1 ? [-1, 0, 1] : [0]).filter((d) => pos + d >= 0 && pos + d < n).map((d) => { const k = pos + d, p = list[k], l = look(k); return (
            <div key={pos + d} aria-hidden={d ? true : undefined} className="absolute inset-y-0 w-full overflow-clip" style={{ left: `calc(${d} * (100% + ${PHOTO_GAP}px))` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
              <img key={tries} ref={d ? undefined : photo} src={l.url} alt={p.alt} draggable={false} className={`block h-full w-full object-contain ${l.state === 'ok' ? '' : 'opacity-0'}`}
                onLoad={(e) => { if (looksBroken(e.currentTarget) && l.better) toFull(k); else { sized(l.key, e.currentTarget); setSeen((m) => ({ ...m, [l.key]: 'ok' })); if (!d && infoOn.current) lift(1); } }} onError={() => toFull(k)} />
              {!l.state && <span role={d ? undefined : 'status'} aria-label={d ? undefined : 'Loading photo'} className="absolute left-1/2 top-1/2 -ml-4 -mt-4 h-8 w-8 animate-spin rounded-full border-[3px] border-[rgba(255,255,255,0.25)] border-t-[#fff]" />}
              {l.state === 'bad' && !d && (
                <button type="button" onClick={() => setTries((t) => t + 1)} onPointerDown={stop} className="absolute inset-x-16 top-1/2 -translate-y-1/2 rounded-xl bg-[rgba(0,0,0,0.6)] px-3 py-3 text-center text-sm text-[#fff]">
                  Could not load photo · <span className="underline">Retry</span>
                </button>)}
            </div>); })}
        </div>
      </div>
      <div onFocusCapture={show} className={`${bar} inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-[rgba(0,0,0,0.6)] to-transparent pb-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] ${bars ? 'pointer-events-none [&>button]:pointer-events-auto' : ''}`}>
        {n > 1 ? <span className="rounded-full bg-[rgba(0,0,0,0.6)] px-3 py-1 text-sm tabular-nums text-[#fff]" aria-live="polite">{i + 1} / {n}</span> : <span />}
        <button type="button" onClick={close} aria-label="Close photo" autoFocus className={roundBtn}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {/* arrows only where there is a mouse: on a phone the photo stays clean, the finger swipes */}
      {!zoomed && !info && <>
        {i > 0 && <button type="button" onFocus={show} onClick={() => go(-1)} aria-label="Previous photo" className={`${bar} ${roundBtn} left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 text-2xl [@media(hover:none)]:hidden`}>‹</button>}
        {i < n - 1 && <button type="button" onFocus={show} onClick={() => go(1)} aria-label="Next photo" className={`${bar} ${roundBtn} right-[max(0.5rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 text-2xl [@media(hover:none)]:hidden`}>›</button>}
      </>}
      <PhotoInfoPanel ref={panel} info={cur0.info} alt={cur0.alt} size={dims[look(i).key] ? { ...dims[look(i).key], preview: look(i).better } : null} open={info} close={() => showInfo(false)} />
      <div onFocusCapture={show} className={`${bar} inset-x-0 bottom-0 z-[3] flex items-center gap-2 ${info ? 'bg-[#1c2026]' : 'bg-[rgba(0,0,0,0.72)]'} pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 text-sm text-[#fff]`}>
        <span className="min-w-0 flex-1 truncate">{cur0.alt}</span>
        {zoomed && <button type="button" onClick={() => setZ(ONE, 'spring')} aria-label="Back to 1×" className="h-11 shrink-0 rounded-lg border border-[rgba(255,255,255,0.5)] px-3 font-semibold">1×</button>}
        <button type="button" onClick={() => showInfo(!infoOn.current)} aria-label="Photo details" aria-pressed={info} className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${info ? 'bg-[rgba(255,255,255,0.22)]' : ''}`}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6v.1" /></svg>
        </button>
        {/* one photo goes at once; of a group the person ticks which ones go together (owner 27-12-2026) */}
        {state === 'ok' && (n > 1 ? <button type="button" onClick={() => setTray(true)} aria-haspopup="true" aria-expanded={tray} aria-label={`${shares ? 'Share' : 'Download'} · ${cur0.alt}`} className={barBtn}><ShareIcon share={shares} />{shares ? 'Share' : 'Download'}</button>
          : <SharePhoto alt={cur0.alt} get={async () => { const b = await bytes(i); return b && [photoFile(b, cur0.alt)]; }} />)}
      </div>
      {tray && <ShareTray list={list} start={i} get={bytes} close={() => setTray(false)} />}
    </div>
  );
}

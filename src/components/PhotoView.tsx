'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { clampPan, fitIn, ONE, PHOTO_GAP, type Pt, pullCloses, pullFade, SLIDE, SLIDE_MS, swipeTo, wheelScale, type Zoom, zoomAt } from '@/lib/photoGesture';
import { originalLink, photoLinks } from '@/lib/photos';
import { photoBytes, photoFile } from '@/lib/sharePhoto';
import { useWheel } from '@/lib/useWheel';
import SharePhoto, { barBtn, ShareIcon, useShares } from './SharePhoto';
import ShareTray from './ShareTray';

export interface GalleryPhoto { src: string; full?: string | null; alt: string; /** store path: the original is asked for when it is opened */ path?: string | null }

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
export default function PhotoView({ src, full, alt, className = 'h-12 w-12', onError, gallery, startIndex, fit = 'cover', lazy = false, trigger, path }:
  { src: string | null | undefined; full?: string | null; alt: string; className?: string; onError?: () => void; gallery?: GalleryPhoto[]; startIndex?: number;
    fit?: 'cover' | 'contain' | 'natural'; lazy?: boolean; trigger?: React.ReactNode; /** store path: fresh preview links on a retry, the original on demand */ path?: string | null }) {
  const [open, setOpen] = useState<{ list: GalleryPhoto[]; i: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // 21-12-2026: a preview copy that fails, decodes empty or looks cut (a thin strip) shows the full original instead
  const [useFull, setUseFull] = useState(false); const [orig, setOrig] = useState<string | null>(null);
  // lazy: the link being loaded (null = waiting for the screen / a slot), the attempt number, whether this photo holds a slot
  const [load, setLoad] = useState<{ src: string; url: string; n: number } | null>(null); const [tries, setTries] = useState(0);
  const hold = useRef(false); const blob = useRef<string | null>(null); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const free = useCallback(() => { clearTimeout(timer.current); if (hold.current) { hold.current = false; give(); } }, []);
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
    setOpen(i >= 0 ? { list, i } : { list: [{ src, full: full ?? orig, alt, path }], i: 0 });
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

/** the photos shown together with this one, in page order */
function groupOf(el: HTMLElement | null): (GalleryPhoto & { el: Element })[] {
  if (!el) return [];
  const read = (root: Element) => [...root.querySelectorAll('button[data-photo-src]')].map((b) => ({ el: b,
    src: b.getAttribute('data-photo-src') || '', full: b.getAttribute('data-photo-full') || null, alt: b.getAttribute('data-photo-alt') || '', path: b.getAttribute('data-photo-path') || null }));
  const g = el.closest('[data-photo-group]'); if (g) return read(g);
  let p: Element | null = el.parentElement;
  for (let up = 0; p && up < 3; up++, p = p.parentElement) { const r = read(p); if (r.length > 1) return r; }
  return read(el.parentElement ?? el);
}

const MAX = 5, TAP_ZOOM = 2.5, TAP_MS = 280;
const mod = (k: number, n: number) => ((k % n) + n) % n;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
type Gest = { mode: 'wait' | 'swipe' | 'pull' | 'pan' | 'pinch' | 'off'; /** where the finger, the photo and the track were */ sx: number; sy: number; z: Zoom; ox: number; d0: number; mid: Pt; x: number; y: number; t: number; vx: number; vy: number };

/** Full screen, edge to edge, black (owner 27-12-2026, PR 160). Three photos lie on one track (before, this, next): a sideways drag moves it with the
 *  finger, a pull down closes, two fingers or a double tap zoom, one tap hides the bars. The transforms are written straight to the elements, so a
 *  drag never waits for React; `pos` counts on without end (photo = pos mod n), so a photo keeps its element while it slides to the middle. */
function Viewer({ list, start, close }: { list: GalleryPhoto[]; start: number; close: () => void }) {
  const n = list.length; const [pos, setPos] = useState(start); const i = mod(pos, n);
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
  // 27-12-2026: the sharp copy comes as bytes, once: the same bytes are what Share sends, so the share sheet opens on the first tap
  const [got, setGot] = useState<Record<string, { url: string; blob: Blob }>>({}); const urls = useRef<string[]>([]);
  useEffect(() => { const u = urls.current; return () => { u.forEach((x) => URL.revokeObjectURL(x)); u.length = 0; }; }, []);
  useEffect(() => {
    const full = curFull; if (!full || full === cur0.src || sharp[i]) return;
    let live = true; const im = new Image(); const ctl = new AbortController();
    void photoBytes(full, ctl.signal).then((blob) => {
      if (!live) return; const url = blob ? URL.createObjectURL(blob) : full; if (blob) urls.current.push(url);
      im.onload = () => { if (live && !looksBroken(im)) { if (blob) setGot((m) => ({ ...m, [full]: { url, blob } })); setSeen((m) => ({ ...m, [`${url}#${tries}`]: 'ok' })); setSharp((s) => ({ ...s, [i]: true })); } };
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

  // ── moving things: the track (swipe, pull down) and the photo in the middle (zoom, pan) ──
  const view = () => { const r = stage.current!.getBoundingClientRect(); return { w: r.width, h: r.height, left: r.left, top: r.top }; };
  const rel = (x: number, y: number): Pt => { const v = view(); return { x: x - v.left - v.w / 2, y: y - v.top - v.h / 2 }; };
  const put = (x: number, y = 0, smooth = false) => { const t = track.current; if (!t) return; t.style.transition = smooth && !calm() ? SLIDE : 'none'; t.style.transform = x || y ? `translate3d(${x}px, ${y}px, 0)` : ''; };
  const fade = (a: number, smooth = false) => { const r = root.current; if (!r) return; r.style.transition = smooth && !calm() ? 'background-color 200ms ease' : 'none'; r.style.backgroundColor = a < 1 ? `rgba(0,0,0,${a})` : ''; r.style.setProperty('--fade', String(a < 1 ? Math.max(0, a * 2 - 1) : 1)); };
  const setZ = (z: Zoom, smooth = false) => {
    const im = photo.current, v = view(); if (!im) return;
    const c = clampPan(z, fitIn({ w: im.naturalWidth, h: im.naturalHeight }, v), v); zoom.current = c;
    im.style.transition = smooth && !calm() ? SLIDE : 'none'; im.style.transform = c.s === 1 ? '' : `translate(${c.x}px, ${c.y}px) scale(${c.s})`; setZoomedAt(c.s > 1 ? pos : null);
  };
  /** the photo that was sliding in is the middle one now */
  const land = useCallback(() => { const s = slide.current; if (!s) return; clearTimeout(s.t); slide.current = null; flushSync(() => setPos((p) => p + s.d)); }, []);
  useLayoutEffect(() => {   // same moment as the photos change places: no jump to see
    zoom.current = ONE; stage.current?.querySelectorAll('img').forEach((im) => { im.style.transition = 'none'; im.style.transform = ''; });
    if (track.current) { track.current.style.transition = 'none'; track.current.style.transform = ''; }
  }, [pos]);
  const go = useCallback((d: number) => {
    if (n < 2 || leaving.current) return; land(); zoom.current = ONE; if (photo.current) photo.current.style.transform = '';
    if (calm()) { setPos((p) => p + d); return; }
    const t = track.current; if (!t) return; void t.offsetWidth;   // the place it starts from counts
    t.style.transition = SLIDE; t.style.transform = `translate3d(${-d * (t.clientWidth + PHOTO_GAP)}px, 0, 0)`;
    slide.current = { d, t: window.setTimeout(land, SLIDE_MS + 20) };
  }, [n, land]);
  useEffect(() => () => { clearTimeout(slide.current?.t); clearTimeout(tap.current?.wait); clearTimeout(leaving.current); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (tray) { if (e.key === 'Escape') setTray(false); return; } if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [close, go, tray]);
  useEffect(() => { const turn = () => { pts.current.clear(); gest.current = null; put(0); fade(1); setZ(zoom.current); }; window.addEventListener('resize', turn); return () => window.removeEventListener('resize', turn); }, [pos]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** where a finger starts (again): one finger drags, two pinch */
  const begin = (mode: Gest['mode'], now: number, ox = 0) => {
    const p = [...pts.current.values()]; const two = p.length > 1;
    gest.current = { mode, sx: p[0].x, sy: p[0].y, z: zoom.current, ox, d0: two ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 : 0, mid: two ? rel((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2) : rel(p[0].x, p[0].y), x: p[0].x, y: p[0].y, t: now, vx: 0, vy: 0 };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button || leaving.current) return; if (e.isPrimary) pts.current.clear(); else if (pts.current.size > 1) return;   // a third finger does nothing
    stage.current?.setPointerCapture?.(e.pointerId);
    if (e.isPrimary) {   // caught while it still slides: the finger takes it from where it is
      const t = track.current!, w = t.clientWidth + PHOTO_GAP, x = new DOMMatrix(getComputedStyle(t).transform).m41, d = slide.current?.d ?? 0; land(); const ox = Math.abs(x + d * w) < 1 ? 0 : x + d * w; put(ox);
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin(zoom.current.s > 1 ? 'pan' : ox ? 'swipe' : 'wait', e.timeStamp, ox); return;
    }
    if (!pts.current.size) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); put(0, 0, true); fade(1, true); begin('pinch', e.timeStamp);
  };
  const moved = useRef(false);   // since the first finger came down: then it is no tap
  const move = (e: React.PointerEvent) => {
    const g = gest.current; if (!g || !pts.current.has(e.pointerId)) return; pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.mode === 'pinch') {
      const [a, b] = [...pts.current.values()]; if (!b) return; moved.current = true;
      setZ(zoomAt(g.z, g.z.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d0, MAX, g.mid, rel((a.x + b.x) / 2, (a.y + b.y) / 2))); return;
    }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy; const now = e.timeStamp, dt = Math.max(1, now - g.t);
    g.vx = g.vx * 0.3 + ((e.clientX - g.x) / dt) * 0.7; g.vy = g.vy * 0.3 + ((e.clientY - g.y) / dt) * 0.7; g.x = e.clientX; g.y = e.clientY; g.t = now;
    if (Math.hypot(dx, dy) > 8) moved.current = true;
    if (g.mode === 'wait' && moved.current) g.mode = Math.abs(dx) > Math.abs(dy) ? (n > 1 ? 'swipe' : 'off') : dy > 0 ? 'pull' : 'off';
    if (g.mode === 'pan') { if (moved.current) setZ({ s: g.z.s, x: g.z.x + dx, y: g.z.y + dy }); }
    else if (g.mode === 'swipe') put(g.ox + dx);
    else if (g.mode === 'pull') { put(0, Math.max(0, dy)); fade(pullFade(Math.max(0, dy), view().h)); }
  };
  const up = (e: React.PointerEvent) => {
    const g = gest.current; if (!pts.current.delete(e.pointerId)) return; const lost = e.type === 'pointercancel';
    if (g?.mode === 'pinch' && zoom.current.s < 1.05) setZ(ONE, true);
    if (pts.current.size) { begin(zoom.current.s > 1 ? 'pan' : 'off', e.timeStamp); return; }   // one finger of two lifted: go on dragging, never swipe
    gest.current = null; const was = moved.current; moved.current = false; if (!g) return;
    const still = e.timeStamp - g.t > 90; const vx = still ? 0 : g.vx, vy = still ? 0 : g.vy, dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (g.mode === 'swipe') { const d = lost ? 0 : swipeTo(dx, vx, view().w); if (d) go(d); else put(0, 0, true); return; }
    if (g.mode === 'pull') {
      if (lost || !pullCloses(dy, vy, view().h)) { put(0, 0, true); fade(1, true); return; }
      if (calm()) { close(); return; } put(0, view().h, true); fade(0, true); leaving.current = window.setTimeout(close, 200); return;
    }
    if (was || lost || g.mode === 'pinch' || g.mode === 'off') return;
    const last = tap.current; clearTimeout(last?.wait);
    if (last && e.timeStamp - last.t < TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 32) {   // the second tap: zoom here, or back
      tap.current = null; setZ(zoom.current.s > 1 ? ONE : zoomAt(ONE, TAP_ZOOM, MAX, rel(e.clientX, e.clientY)), true); return;
    }
    tap.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, wait: window.setTimeout(() => { tap.current = null; setBars((b) => !b); }, TAP_MS) };
  };
  useWheel(stage, (e) => { if (slide.current || gest.current) return; setZ(zoomAt(zoom.current, wheelScale(zoom.current.s, e.deltaY, e.ctrlKey), MAX, rel(e.clientX, e.clientY))); });

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // owner 19-12-2026: fixed dark-on-photo colours (arbitrary values are not remapped by the dark theme), the same in Light and Dark
  const roundBtn = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-[rgba(255,255,255,0.6)] bg-[rgba(0,0,0,0.6)] text-[#fff]';
  const bar = `absolute z-[1] transition-opacity duration-200 motion-reduce:transition-none ${bars ? 'opacity-[var(--fade,1)]' : 'pointer-events-none opacity-0'}`;
  const show = () => setBars(true);   // the Tab key reaches a hidden button: it shows again
  return (
    <div ref={root} className="fixed inset-0 z-[60] min-h-[100dvh] select-none overflow-hidden bg-[#000] print:hidden" onClick={stop} role="dialog" aria-modal="true" aria-label={cur0.alt}>
      <div ref={stage} data-photo-stage className="absolute inset-0 touch-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ cursor: zoomed ? 'grab' : undefined }}>
        <div ref={track} className="absolute inset-0">
          {(n > 1 ? [-1, 0, 1] : [0]).map((d) => { const k = mod(pos + d, n), p = list[k], l = look(k); return (
            <div key={pos + d} aria-hidden={d ? true : undefined} className="absolute inset-y-0 w-full overflow-clip" style={{ left: `calc(${d} * (100% + ${PHOTO_GAP}px))` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
              <img key={tries} ref={d ? undefined : photo} src={l.url} alt={p.alt} draggable={false} className={`block h-full w-full object-contain ${l.state === 'ok' ? '' : 'opacity-0'}`}
                onLoad={(e) => { if (looksBroken(e.currentTarget) && l.better) toFull(k); else setSeen((m) => ({ ...m, [l.key]: 'ok' })); }} onError={() => toFull(k)} />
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
      {n > 1 && !zoomed && <>
        <button type="button" onFocus={show} onClick={() => go(-1)} aria-label="Previous photo" className={`${bar} ${roundBtn} left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 text-2xl`}>‹</button>
        <button type="button" onFocus={show} onClick={() => go(1)} aria-label="Next photo" className={`${bar} ${roundBtn} right-[max(0.5rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 text-2xl`}>›</button>
      </>}
      <div onFocusCapture={show} className={`${bar} inset-x-0 bottom-0 flex items-center gap-2 bg-[rgba(0,0,0,0.72)] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 text-sm text-[#fff]`}>
        <span className="min-w-0 flex-1 truncate">{cur0.alt}</span>
        {zoomed && <button type="button" onClick={() => setZ(ONE, true)} aria-label="Back to 1×" className="h-11 shrink-0 rounded-lg border border-[rgba(255,255,255,0.5)] px-3 font-semibold">1×</button>}
        {/* one photo goes at once; of a group the person ticks which ones go together (owner 27-12-2026) */}
        {state === 'ok' && (n > 1 ? <button type="button" onClick={() => setTray(true)} aria-haspopup="true" aria-expanded={tray} aria-label={`${shares ? 'Share' : 'Download'} · ${cur0.alt}`} className={barBtn}><ShareIcon share={shares} />{shares ? 'Share' : 'Download'}</button>
          : <SharePhoto alt={cur0.alt} get={async () => { const b = await bytes(i); return b && [photoFile(b, cur0.alt)]; }} />)}
      </div>
      {tray && <ShareTray list={list} start={i} get={bytes} close={() => setTray(false)} />}
    </div>
  );
}

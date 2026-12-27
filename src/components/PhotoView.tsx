'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { originalLink, photoLinks } from '@/lib/photos';
import { photoBytes, photoFile } from '@/lib/sharePhoto';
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
 *  photos open inside the app, not in another link"). Tapping outside the photo or Esc also closes it. `full` is a sharper copy.
 *  Redesign plan 16-12-2026: a centred viewer (not full-bleed) with pinch / mouse-wheel zoom, drag to pan when zoomed, and the other
 *  photos of the same group one swipe, ‹ › button or arrow key away. The group is `gallery` when given, else the photos inside the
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

const MAX = 4;
function Viewer({ list, start, close }: { list: GalleryPhoto[]; start: number; close: () => void }) {
  const [i, setI] = useState(start);
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef<{ d0: number; s0: number; x0: number; y0: number; px: number; py: number; moved: boolean; sx: number; sy: number } | null>(null);
  const n = list.length; const cur0 = list[i];
  // the original is asked for when a photo is opened (owner 22-12-2026: not for every thumbnail on the page)
  const [fulls, setFulls] = useState<Record<string, string>>({});
  const cur = cur0.full || !cur0.path ? cur0 : { ...cur0, full: fulls[cur0.path] ?? null };
  useEffect(() => { const pth = cur0.path; if (cur0.full || !pth || fulls[pth]) return; let live = true;
    void photoLinks([pth], 'original').then((r) => { if (live && r[pth]) setFulls((f) => ({ ...f, [pth]: r[pth] })); }).catch(() => undefined);
    return () => { live = false; }; }, [cur0.full, cur0.path, fulls]);
  // 21-12-2026 (pre-launch): the cached preview (`src`) shows at once; the sharper `full` copy loads in the background and swaps in when
  // it has arrived (kept on the preview if it fails). Per photo: sharp = full copy ready, seen = 'ok' | 'bad' for what is on screen.
  const [sharp, setSharp] = useState<Record<number, true>>({});
  const [seen, setSeen] = useState<Record<string, 'ok' | 'bad'>>({});
  const [tries, setTries] = useState(0);
  const go = useCallback((d: number) => { if (n > 1) { setI((k) => (k + d + n) % n); setZ({ s: 1, x: 0, y: 0 }); } }, [n]);
  // 27-12-2026: the sharp copy comes as bytes, once: the same bytes are what Share sends, so the share sheet opens on the first tap
  const [got, setGot] = useState<Record<string, { url: string; blob: Blob }>>({}); const urls = useRef<string[]>([]);
  useEffect(() => { const u = urls.current; return () => { u.forEach((x) => URL.revokeObjectURL(x)); u.length = 0; }; }, []);
  useEffect(() => {
    if (!cur.full || cur.full === cur.src || sharp[i]) return;
    let live = true; const im = new Image(); const ctl = new AbortController();
    const full = cur.full;
    void photoBytes(full, ctl.signal).then((blob) => {
      if (!live) return; const url = blob ? URL.createObjectURL(blob) : full; if (blob) urls.current.push(url);
      im.onload = () => { if (live && !looksBroken(im)) { if (blob) setGot((m) => ({ ...m, [full]: { url, blob } })); setSeen((m) => ({ ...m, [`${url}#${tries}`]: 'ok' })); setSharp((s) => ({ ...s, [i]: true })); } };
      im.src = url;
    });
    return () => { live = false; ctl.abort(); };
  }, [i, cur.full, cur.src, sharp, tries]);
  /** the sharpest copy of a photo of the group that can be reached, as bytes */
  const bytes = async (k: number, signal?: AbortSignal) => { const p = list[k]; const f = p.full || (p.path ? fulls[p.path] ?? await originalLink(p.path) : null); return (f && (got[f]?.blob ?? await photoBytes(f, signal))) || photoBytes(p.src, signal); };
  const [tray, setTray] = useState(false); const shares = useShares();
  useEffect(() => {   // the photos one swipe away are ready too
    if (n < 2) return;
    for (const d of [-1, 1]) { const p = list[(i + d + n) % n]; if (p?.src) new Image().src = p.src; }
  }, [i, n, list]);
  const url = sharp[i] && cur.full ? got[cur.full]?.url ?? cur.full : cur.src;
  const key = `${url}#${tries}`; const state = seen[key];
  // the preview failed / is cut: go straight to the full original; only when that fails too, say so (Retry)
  const toFull = () => { if (!sharp[i] && cur.full && cur.full !== cur.src) setSharp((s) => ({ ...s, [i]: true })); else setSeen((m) => ({ ...m, [key]: 'bad' })); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (tray) { if (e.key === 'Escape') setTray(false); return; } if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [close, go, tray]);
  // zoom to scale s2 keeping the point (cx, cy) (relative to the box centre) under the finger / cursor
  const zoomAt = (s2: number, cx: number, cy: number, from = z) => {
    const s = Math.min(MAX, Math.max(1, s2)); if (s === 1) return { s: 1, x: 0, y: 0 };
    const k = s / from.s; return { s, x: cx - (cx - from.x) * k, y: cy - (cy - from.y) * k };
  };
  const rel = (x: number, y: number) => { const r = box.current!.getBoundingClientRect(); return { x: x - r.left - r.width / 2, y: y - r.top - r.height / 2 }; };
  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const mid = p.length === 2 ? rel((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2) : rel(e.clientX, e.clientY);
    gest.current = { d0: p.length === 2 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, s0: z.s, x0: z.x, y0: z.y, px: mid.x, py: mid.y,
      moved: p.length === 2 || !!gest.current?.moved, sx: e.clientX, sy: e.clientY };
  };
  const move = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !gest.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const g = gest.current; const p = [...pts.current.values()];
    if (p.length === 2 && g.d0) { g.moved = true; setZ(zoomAt(g.s0 * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / g.d0, g.px, g.py, { s: g.s0, x: g.x0, y: g.y0 })); return; }
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy; if (Math.abs(dx) + Math.abs(dy) > 6) g.moved = true;
    if (z.s > 1) setZ({ s: z.s, x: g.x0 + dx, y: g.y0 + dy });
  };
  const up = (e: React.PointerEvent) => {
    const g = gest.current; pts.current.delete(e.pointerId);
    if (pts.current.size) { const [q] = [...pts.current.values()]; gest.current = g && { ...g, d0: 0, s0: z.s, x0: z.x, y0: z.y, sx: q.x, sy: q.y }; return; }
    gest.current = null; if (!g) return;
    const dx = e.clientX - g.sx;
    if (g.moved && z.s === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - g.sy)) go(dx < 0 ? 1 : -1);   // swipe
    else if (!g.moved && e.pointerType === 'mouse') { const c = rel(e.clientX, e.clientY); setZ(z.s > 1 ? { s: 1, x: 0, y: 0 } : zoomAt(2, c.x, c.y)); }   // click: 2× here
  };
  const wheel = (e: React.WheelEvent) => { const c = rel(e.clientX, e.clientY); setZ(zoomAt(z.s * Math.exp(-e.deltaY * 0.0015), c.x, c.y)); };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // owner 19-12-2026: the viewer is the photo's own shape (no black bars above / below), and its controls and caption keep fixed
  // dark-on-photo colours (arbitrary values are not remapped by the dark theme), so they read the same in Light and Dark.
  const roundBtn = 'flex h-11 w-11 items-center justify-center rounded-full border-2 border-[rgba(255,255,255,0.6)] bg-[rgba(0,0,0,0.6)] text-[#fff] shadow-lg';
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(0,0,0,0.85)] p-3" onClick={close} role="dialog" aria-modal="true" aria-label={cur.alt}>
      <div className="relative overflow-hidden rounded-2xl shadow-2xl" onClick={stop}>
        <div ref={box} className="flex min-h-[260px] min-w-[260px] touch-none select-none items-center justify-center overflow-hidden"
             onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}
             style={{ cursor: z.s > 1 ? 'grab' : 'zoom-in' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
          <img key={key} src={url} alt={cur.alt} draggable={false} className={`block max-h-[85dvh] max-w-[92vw] object-contain ${state === 'ok' ? '' : 'opacity-0'}`}
               onLoad={(e) => { if (looksBroken(e.currentTarget) && !sharp[i] && cur.full && cur.full !== cur.src) toFull(); else setSeen((m) => ({ ...m, [key]: 'ok' })); }} onError={toFull}
               style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})`, transition: 'transform 60ms linear, opacity 150ms ease' }} />
          {!state && <span role="status" aria-label="Loading photo" className="absolute left-1/2 top-1/2 -ml-4 -mt-4 h-8 w-8 animate-spin rounded-full border-[3px] border-[rgba(255,255,255,0.25)] border-t-[#fff]" />}
          {state === 'bad' && (
            <button type="button" onClick={(e) => { e.stopPropagation(); setTries((t) => t + 1); }} onPointerDown={stop}
                    className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-xl bg-[rgba(0,0,0,0.6)] px-3 py-3 text-center text-sm text-[#fff]">
              Could not load photo · <span className="underline">Retry</span>
            </button>
          )}
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-[rgba(0,0,0,0.72)] px-3 py-2 text-sm text-[#fff]">
          <span className="min-w-0 flex-1 truncate">{cur.alt}</span>
          {n > 1 && <span className="tabular-nums text-[rgba(255,255,255,0.75)]" aria-live="polite">{i + 1} / {n}</span>}
          {z.s > 1 && <button type="button" onClick={() => setZ({ s: 1, x: 0, y: 0 })} className="min-h-9 rounded-lg border border-[rgba(255,255,255,0.5)] px-2.5">1×</button>}
          {/* one photo goes at once; of a group the person ticks which ones go together (owner 27-12-2026) */}
          {state === 'ok' && (n > 1 ? <button type="button" onClick={() => setTray(true)} aria-haspopup="true" aria-expanded={tray} aria-label={`${shares ? 'Share' : 'Download'} · ${cur.alt}`} className={barBtn}><ShareIcon share={shares} />{shares ? 'Share' : 'Download'}</button>
            : <SharePhoto alt={cur.alt} get={async () => { const b = await bytes(i); return b && [photoFile(b, cur.alt)]; }} />)}
        </div>
        {n > 1 && <>
          <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={`${roundBtn} absolute left-2 top-1/2 -translate-y-1/2 text-2xl`}>‹</button>
          <button type="button" onClick={() => go(1)} aria-label="Next photo" className={`${roundBtn} absolute right-2 top-1/2 -translate-y-1/2 text-2xl`}>›</button>
        </>}
      </div>
      {tray && <><div aria-hidden className="fixed inset-0 z-[61] bg-[rgba(0,0,0,0.5)]" onClick={(e) => { e.stopPropagation(); setTray(false); }} /><ShareTray list={list} start={i} get={bytes} close={() => setTray(false)} /></>}
      {/* ✕ on the backdrop's corner, never on the photo, so it can't sit on ‹ › of a small photo */}
      <button type="button" onClick={close} aria-label="Close photo" autoFocus className={`${roundBtn} fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[61]`}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}

'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Corner, type Edge, FULL, isFull, moveRect, type Rect, resizeEdge, resizeRect, toPixels } from '@/lib/crop';

/** Crop before photos are saved (owner 19-12-2026: "like WhatsApp"). Full screen, black in both themes (a photo editor, not a page).
 *  The box starts at the whole photo: drag its edges, its L-shaped corners or its middle; outside is dimmed, a 3×3 grid helps line up.
 *  Rotate 90° · Reset (once changed) · ✕ cancel · ✓ save. Several photos: a strip at the bottom, tap one to crop it, "+ 🖼️" adds more
 *  from the gallery, one ✓ saves them all. A photo left untouched is saved as taken (no re-encoding). */
const MAX_SIDE = 4096;   // keeps the canvas small enough for older phones

export async function cropFile(file: File, img: HTMLImageElement, r: Rect): Promise<File> {
  const W = img.naturalWidth, H = img.naturalHeight; const { sx, sy, sw, sh } = toPixels(r, W, H);
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, '') + '-crop.jpg', { type: 'image/jpeg', lastModified: Date.now() });
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
/** the photo turned 90° to the left, as a new object URL */
async function rotateLeft(src: string): Promise<string> {
  const i = await load(src); const k = Math.min(1, MAX_SIDE / Math.max(i.naturalWidth, i.naturalHeight));
  const w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k);
  const c = document.createElement('canvas'); c.width = h; c.height = w; const g = c.getContext('2d')!;
  g.translate(0, w); g.rotate(-Math.PI / 2); g.drawImage(i, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  return blob ? URL.createObjectURL(blob) : src;
}

type Item = { file: File; orig: string; src: string; r: Rect; turns: number };
type Drag = { mode: 'move' | Corner | Edge; x: number; y: number; r: Rect; id: number };
const W = 'rgba(255,255,255,0.95)';

export default function PhotoCrop({ files, onDone, onCancel, many = true }: { files: File[]; onDone: (f: File[]) => void; onCancel: () => void; /** "+ 🖼️" adds more */ many?: boolean }) {
  const first = useMemo(() => files.map((f) => { const u = URL.createObjectURL(f); return { file: f, orig: u, src: u, r: FULL, turns: 0 }; }), [files]);
  const [items, setItems] = useState<Item[]>(first); const [cur, setCur] = useState(0); const [busy, setBusy] = useState(false); const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null); const drag = useRef<Drag | null>(null); const more = useRef<HTMLInputElement>(null);
  const it = items[cur]; const r = it?.r ?? FULL; const changed = !!it && (!isFull(it.r) || it.turns % 4 !== 0);
  const set = (x: Partial<Item>) => setItems((l) => l.map((y, k) => (k === cur ? { ...y, ...x } : y)));

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onCancel]);

  const start = (mode: Drag['mode'], e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, r, id: e.pointerId }; setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, b = box.current?.getBoundingClientRect(); if (!d || !b || e.pointerId !== d.id) return;
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height;
    set({ r: d.mode === 'move' ? moveRect(d.r, dx, dy) : d.mode.length === 1 ? resizeEdge(d.r, d.mode as Edge, dx, dy) : resizeRect(d.r, d.mode as Corner, dx, dy, 1, 1, null) });
  };
  const up = (e: React.PointerEvent) => { if (drag.current?.id === e.pointerId) { drag.current = null; setDragging(false); } };

  const rotate = async () => { if (!it || busy) return; setBusy(true); try { set({ src: await rotateLeft(it.src), r: FULL, turns: it.turns + 1 }); } finally { setBusy(false); } };
  const reset = () => it && set({ src: it.orig, r: FULL, turns: 0 });
  const save = async () => {
    setBusy(true); const out: File[] = [];
    for (const x of items) {
      if (isFull(x.r) && x.turns % 4 === 0) { out.push(x.file); continue; }   // ✓ on an untouched photo: the photo as taken
      try { out.push(await cropFile(x.file, await load(x.src), x.r)); } catch { out.push(x.file); }
    }
    onDone(out);
  };

  const corner = (c: Corner) => {
    const pos = { nw: 'left-0 top-0', ne: 'right-0 top-0', sw: 'left-0 bottom-0', se: 'right-0 bottom-0' }[c];
    const l = { nw: 'border-l-[3px] border-t-[3px]', ne: 'border-r-[3px] border-t-[3px]', sw: 'border-l-[3px] border-b-[3px]', se: 'border-r-[3px] border-b-[3px]' }[c];
    return <span key={c} role="slider" aria-label={`Crop corner ${c}`} aria-valuenow={Math.round(r.w * 100)} tabIndex={-1} data-handle={c} onPointerDown={(e) => start(c, e)}
      className={`absolute ${pos} z-10 h-11 w-11 touch-none`} style={{ cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize', margin: '-6px' }}>
      <span className={`absolute ${pos} m-[6px] h-5 w-5 ${l}`} style={{ borderColor: W }} /></span>;
  };
  const edge = (e: Edge) => {
    const pos = { n: 'inset-x-6 top-0 h-8 -translate-y-1/2', s: 'inset-x-6 bottom-0 h-8 translate-y-1/2', w: 'inset-y-6 left-0 w-8 -translate-x-1/2', e: 'inset-y-6 right-0 w-8 translate-x-1/2' }[e];
    return <span key={e} role="slider" aria-label={`Crop edge ${e}`} aria-valuenow={Math.round((e === 'n' || e === 's' ? r.h : r.w) * 100)} tabIndex={-1} data-edge={e}
      onPointerDown={(ev) => start(e, ev)} className={`absolute ${pos} touch-none`} style={{ cursor: e === 'n' || e === 's' ? 'ns-resize' : 'ew-resize' }} />;
  };
  const round = 'flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-2xl font-bold disabled:opacity-50';

  return createPortal(
    <div className="fixed inset-0 z-[70] flex select-none flex-col" style={{ background: '#000', color: '#fff' }} role="dialog" aria-modal="true" aria-label="Crop photo">
      <div className="flex min-h-12 items-center justify-center px-3 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm font-medium" style={{ color: 'rgba(255,255,255,0.75)' }}>
        {items.length > 1 ? `Photo ${cur + 1} of ${items.length}` : ''}</div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {it && <div ref={box} className="relative inline-block max-h-full max-w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local camera file */}
          <img key={it.src} src={it.src} alt="Photo to crop" draggable={false} onError={() => { if (items.length === 1) onDone([it.file]); }}
               className="block max-h-[calc(100dvh-15rem)] max-w-full object-contain" />
          <div className="absolute touch-none" data-crop-rect onPointerDown={(e) => start('move', e)}
               style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, cursor: 'move',
                 border: `1px solid ${W}`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.65)' }}>
            {/* 3×3 grid: faint, brighter while dragging */}
            {[1, 2].map((k) => <span key={`v${k}`} aria-hidden className="pointer-events-none absolute inset-y-0 w-px" style={{ left: `${(k * 100) / 3}%`, background: `rgba(255,255,255,${dragging ? 0.6 : 0.3})` }} />)}
            {[1, 2].map((k) => <span key={`h${k}`} aria-hidden className="pointer-events-none absolute inset-x-0 h-px" style={{ top: `${(k * 100) / 3}%`, background: `rgba(255,255,255,${dragging ? 0.6 : 0.3})` }} />)}
            {(['n', 's', 'e', 'w'] as const).map(edge)}
            {(['nw', 'ne', 'sw', 'se'] as const).map(corner)}
          </div>
        </div>}
      </div>
      <div className="flex h-12 items-center justify-between px-4">
        <button type="button" onClick={() => void rotate()} disabled={busy} aria-label="Rotate 90°" className="flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold disabled:opacity-50">
          <span aria-hidden className="text-xl">⟲</span>Rotate</button>
        {changed ? <button type="button" onClick={reset} className="h-11 rounded-full px-4 text-sm font-semibold" style={{ border: '1px solid rgba(255,255,255,0.45)' }}>Reset</button> : <span />}
        <span className="w-[5.5rem]" />
      </div>
      <div className="flex items-center gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <button type="button" onClick={onCancel} disabled={busy} aria-label="Cancel" className={round} style={{ background: 'rgba(255,255,255,0.16)' }}>✕</button>
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1" aria-label="Photos">
          {items.length > 1 && items.map((x, k) => (
            <button key={x.orig} type="button" onClick={() => setCur(k)} aria-label={`Crop photo ${k + 1}`} aria-pressed={k === cur}
              className="h-12 w-12 shrink-0 overflow-hidden rounded-lg" style={{ outline: k === cur ? `2px solid ${W}` : 'none', outlineOffset: 1 }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local camera file */}
              <img src={x.src} alt="" className="h-full w-full object-cover" /></button>))}
          {many && <button type="button" onClick={() => more.current?.click()} aria-label="Add more from gallery" className="flex h-12 shrink-0 items-center gap-0.5 rounded-lg px-2 text-sm font-semibold" style={{ border: '1px dashed rgba(255,255,255,0.5)' }}>+ 🖼️</button>}
        </div>
        <button type="button" onClick={() => void save()} disabled={busy} aria-label={items.length > 1 ? 'Save photos' : 'Save photo'} className={round} style={{ background: '#25d366', color: '#000' }}>✓</button>
      </div>
      <input ref={more} type="file" accept="image/*" multiple hidden onChange={(e) => {
        const add = Array.from(e.target.files ?? []); e.target.value = ''; if (!add.length) return;
        setItems((l) => [...l, ...add.map((f) => { const u = URL.createObjectURL(f); return { file: f, orig: u, src: u, r: FULL, turns: 0 }; })]); setCur(items.length);
      }} />
    </div>, document.body);
}

'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Corner, initRect, moveRect, reaspect, resizeRect, type Rect, toPixels } from '@/lib/crop';

/** Quick crop before a single photo is saved and uploaded (owner 16-12-2026: "capture-time crop").
 *  A box ~80% of the photo, dragged by its middle or its big corner handles (finger or mouse); 4:3 / 1:1 / Free.
 *  "Crop & use" hands back the cropped JPEG; "Use full photo" the camera file untouched. */
const ASPECTS = [{ k: '4:3', a: 4 / 3 }, { k: '1:1', a: 1 }, { k: 'Free', a: null }] as const;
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

type Drag = { mode: 'move' | Corner; x: number; y: number; r: Rect; id: number };

export default function PhotoCrop({ file, onDone, onCancel }: { file: File; onDone: (f: File) => void; onCancel: () => void }) {
  const src = useMemo(() => URL.createObjectURL(file), [file]);   // freed once the photo has loaded (no effect, so dev strict mode can't free it early)
  const [size, setSize] = useState<{ W: number; H: number } | null>(null);
  const [aspect, setAspect] = useState<number | null>(4 / 3);
  const [r, setR] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const img = useRef<HTMLImageElement>(null); const box = useRef<HTMLDivElement>(null); const drag = useRef<Drag | null>(null);

  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onCancel]);

  const loaded = () => {
    const el = img.current; if (!el?.naturalWidth) return;
    const s = { W: el.naturalWidth, H: el.naturalHeight }; setSize(s); setR(initRect(s.W, s.H, aspect)); URL.revokeObjectURL(src);
  };
  const pick = (a: number | null) => { setAspect(a); if (r && size) setR(reaspect(r, size.W, size.H, a)); };

  const start = (mode: Drag['mode'], e: React.PointerEvent) => {
    if (!r) return; e.stopPropagation(); e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, r, id: e.pointerId };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, b = box.current?.getBoundingClientRect(); if (!d || !b || !size || e.pointerId !== d.id) return;
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height;
    setR(d.mode === 'move' ? moveRect(d.r, dx, dy) : resizeRect(d.r, d.mode, dx, dy, size.W, size.H, aspect));
  };
  const up = (e: React.PointerEvent) => { if (drag.current?.id === e.pointerId) drag.current = null; };

  const crop = async () => {
    if (!img.current || !r) return; setBusy(true);
    try { onDone(await cropFile(file, img.current, r)); } catch { onDone(file); }
  };

  const chip = (on: boolean) => `min-h-11 min-w-14 rounded-full px-3 text-sm font-semibold ${on ? 'bg-sky-600 text-white' : 'border border-[rgba(255,255,255,0.45)] text-white'}`;
  const handle = (c: Corner) => {
    const pos = { nw: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2', ne: 'right-0 top-0 translate-x-1/2 -translate-y-1/2',
      sw: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2', se: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2' }[c];
    return <span key={c} role="slider" aria-label={`Crop corner ${c}`} aria-valuenow={Math.round((r?.w ?? 0) * 100)} tabIndex={-1}
      onPointerDown={(e) => start(c, e)} data-handle={c}
      className={`absolute ${pos} flex h-12 w-12 touch-none items-center justify-center`} style={{ cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }}>
      <span className="h-6 w-6 rounded-full border-2 border-[rgba(255,255,255,0.95)] bg-sky-600 shadow-lg" /></span>;
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Crop photo">
      <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onCancel} className="min-h-11 px-2 font-semibold text-white">Cancel</button>
        <span className="font-semibold">Crop photo</span>
        <span className="w-16" />
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {src && <div ref={box} className="relative inline-block max-h-full max-w-full select-none">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local camera file */}
          <img ref={img} src={src} alt="Photo to crop" draggable={false} onLoad={loaded} onError={() => { URL.revokeObjectURL(src); onDone(file); }}
               className="block max-h-[calc(100dvh-14rem)] max-w-full object-contain" />
          {r && <div className="absolute touch-none border-2 border-[rgba(255,255,255,0.95)] shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                     style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, cursor: 'move' }}
                     onPointerDown={(e) => start('move', e)} data-crop-rect>
            {(['nw', 'ne', 'sw', 'se'] as const).map(handle)}
          </div>}
        </div>}
      </div>
      <div className="flex flex-col gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <div role="group" aria-label="Crop shape" className="flex justify-center gap-2">
          {ASPECTS.map((x) => <button key={x.k} type="button" aria-pressed={aspect === x.a} onClick={() => pick(x.a)} className={chip(aspect === x.a)}>{x.k}</button>)}
        </div>
        <button type="button" disabled={!r || busy} onClick={() => void crop()} className="btn-liquid h-14 w-full rounded-2xl text-lg font-semibold text-white disabled:opacity-50">
          {busy ? 'Cropping…' : 'Crop & use'}</button>
        <button type="button" disabled={busy} onClick={() => onDone(file)} className="h-12 w-full rounded-2xl border border-[rgba(255,255,255,0.45)] font-semibold text-white">
          Use full photo</button>
      </div>
    </div>, document.body);
}

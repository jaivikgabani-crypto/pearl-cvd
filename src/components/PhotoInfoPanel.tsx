'use client';
// The Info panel of the full-screen viewer (PR 162), as in iOS Photos: swiped up or opened with ⓘ. Always dark (fixed colours, as the viewer).
import { forwardRef } from 'react';
import { infoMoment, type PhotoInfo } from '@/lib/photoInfo';

const card = 'rounded-xl bg-[#14171c] p-3';
const dim = 'text-[rgba(248,250,252,0.65)]';
const PhotoInfoPanel = forwardRef<HTMLDivElement, { info?: PhotoInfo | null; alt: string; size: { w: number; h: number; preview: boolean } | null; open: boolean; close: () => void }>(
  function PhotoInfoPanel({ info, alt, size, open, close }, ref) {
    const rows = ([['Taken', info?.at ? infoMoment(info.at) : null], ['By', info?.by], ['Process', info?.process], ['Machine', info?.machine], ['Batch', info?.batch]] as const).filter((r) => !!r[1]);
    return (
      <div ref={ref} role="region" aria-label="Photo info" aria-hidden={!open} inert={!open} style={{ transform: 'translate3d(0, 100%, 0)' }}
           className="absolute inset-x-0 bottom-0 z-[2] flex h-[56%] select-text flex-col rounded-t-3xl bg-[#1c2026] text-[#f8fafc] shadow-[0_-12px_40px_rgba(0,0,0,0.5)]">
        <div data-info-grip className="shrink-0 touch-none px-4 pt-2">
          <span aria-hidden className="mx-auto block h-1 w-9 rounded-full bg-[rgba(255,255,255,0.3)]" />
          <div className="flex items-center gap-3 py-1">
            <h2 className="min-w-0 flex-1 text-base font-semibold leading-snug">{info?.title || alt}</h2>
            <button type="button" onClick={close} aria-label="Close info" className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
              <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full bg-[rgba(255,255,255,0.12)] text-sm">✕</span></button>
          </div>
        </div>
        <div data-info-body className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+4.5rem)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
          {rows.length > 0 && <dl className={`${card} space-y-1.5 text-sm`}>{rows.map(([k, v]) =>
            <div key={k} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2"><dt className={dim}>{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>}
          {!!info?.details?.length && <dl className="flex flex-wrap gap-1.5">{info.details.map((d, i) =>
            <div key={`${d.k}-${i}`} className="rounded-xl bg-[#14171c] px-3 py-1.5"><dt className={`text-[11px] leading-tight ${dim}`}>{d.k}</dt><dd className="text-sm font-semibold tabular-nums">{d.v}</dd></div>)}</dl>}
          {info?.note && <p className={`${card} text-sm leading-snug`}>“{info.note}”</p>}
          <p className={`${card} flex justify-between gap-3 text-sm`}><span className={dim}>{size?.preview ? 'Preview size' : 'Photo size'}</span><span className="tabular-nums">{size ? `${size.w} × ${size.h}` : 'loading…'}</span></p>
        </div>
      </div>);
  });
export default PhotoInfoPanel;

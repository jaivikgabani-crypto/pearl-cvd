'use client';
// What the receiver checks before the PIN (owner 23-12-2026, 0157): the laser's group photo, total ct and loss, height before → after.
import { PeCode } from '@/components/PeCode';
import { useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import type { LaserSend } from '@/lib/handover';
import { lossText } from '@/lib/laser';
import { heightText } from '@/lib/laserSend';
import { photoLinks } from '@/lib/photos';

export default function LotFacts({ send }: { send: LaserSend }) {
  const [src, setSrc] = useState<Record<string, string>>({}); const [full, setFull] = useState<Record<string, string>>({}); const key = send.photos.join('|');
  useEffect(() => { const p = key ? key.split('|') : []; if (!p.length) return; let on = true;
    void Promise.all([photoLinks(p), photoLinks(p, 'original')]).then(([a, b]) => { if (on) { setSrc(a); setFull(b); } }).catch(() => {}); return () => { on = false; }; }, [key]);
  // a few pieces (block + removed seed, slices): the height of each one, an average would hide them; many pieces: the average
  const each = send.items.filter((x) => !x.rest); const h = each.length > 1 && each.length <= 6 ? null : heightText(each); const win = Number(send.weight_in), wout = Number(send.weight_out);
  const row = (k: React.ReactNode, v: React.ReactNode) => <div className="flex justify-between gap-3"><dt className="text-slate-600">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>;
  return (
    <div className="mt-3 space-y-3">
      <div className="flex gap-2 overflow-x-auto" data-photo-group>{send.photos.map((p, k) => (src[p]
        ? <PhotoView key={p} src={src[p]} full={full[p]} alt={`Laser group photo ${k + 1}`} className={`block shrink-0 rounded-xl ${k ? 'h-24 w-24' : 'h-48 w-full'}`} />
        : <div key={p} role="img" aria-label="Group photo loading" className={`shrink-0 rounded-xl bg-slate-200 ${k ? 'h-24 w-24' : 'h-48 w-full'}`} />))}</div>
      <dl className="space-y-1 text-sm">
        {send.weight != null && row('Total ct', `${Number(send.weight).toFixed(3)} ct`)}
        {win > 0 && row('Laser loss', lossText(win, wout))}
        {h ? row('Height', h) : each.map((x) => { const t = heightText([x]); return t && <div key={x.id}>{row(<>Height · {x.type === 'seed' ? 'Seed' : 'Block'} <PeCode no={x.no} /></>, <span className="whitespace-nowrap">{t}</span>)}</div>; })}
        {send.processes?.length ? row('Done', send.processes.join(' + ')) : null}
        {send.by && row('Entered by', send.by)}
      </dl>
    </div>);
}

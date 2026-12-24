'use client';
// What the receiver checks before the PIN (owner 23-12-2026, 0157): the laser's group photo, total ct and loss, height before → after.
import { PeCode } from '@/components/PeCode';
import GroupPhotos from '@/components/GroupPhotos';
import type { LaserSend } from '@/lib/handover';
import LossNote from '@/components/LossNote';
import { heightText } from '@/lib/laserSend';
import { lossOf } from '@/lib/passes';
import { hRange } from '@/lib/polishSend';

export default function LotFacts({ send }: { send: LaserSend }) {
  // a few pieces (block + removed seed, slices): the height of each one, an average would hide them; many pieces: the average
  const each = send.items.filter((x) => !x.rest); const h = each.length > 1 && each.length <= 6 ? null : heightText(each); const win = Number(send.weight_in), wout = Number(send.weight_out);
  // ct that came off beside the height that came off (0173); only when every piece has both heights
  const both = each.filter((x) => x.before != null && x.after != null); const full = both.length === each.length && each.length > 0;
  const loss = lossOf({ dept: 'laser', work: send.processes, wi: win, wo: wout, pcs: each.length, ...(full ? { hb: hRange(both.map((x) => x.before))?.avg, ha: hRange(both.map((x) => x.after))?.avg } : {}) });
  const row = (k: React.ReactNode, v: React.ReactNode) => <div className="flex justify-between gap-3"><dt className="text-slate-600">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>;
  return (
    <div className="mt-3 space-y-3">
      <GroupPhotos photos={send.photos} alt="Laser group photo" />
      <dl className="space-y-1 text-sm">
        {send.weight != null && row('Total ct', `${Number(send.weight).toFixed(3)} ct`)}
        {win > 0 && row('Ct issued to the laser', `${win.toFixed(3)} ct`)}
        {h ? row('Height', h) : each.map((x) => { const t = heightText([x]); return t && <div key={x.id}>{row(<>Height · {x.type === 'seed' ? 'Seed' : 'Block'} <PeCode no={x.no} /></>, <span className="whitespace-nowrap">{t}</span>)}</div>; })}
        {send.processes?.length ? row('Done', send.processes.join(' + ')) : null}
        {send.by && row('Entered by', send.by)}
      </dl>
      <LossNote l={loss} on="accept" />
    </div>);
}

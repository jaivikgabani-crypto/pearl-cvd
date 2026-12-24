'use client';
// What the Lab Office checks before the PIN (owner 23-12-2026, 0159): polish's group photo, pieces, total ct, Initial H → height after.
import GroupPhotos from '@/components/GroupPhotos';
import LossNote from '@/components/LossNote';
import type { Handover } from '@/lib/handover';
import { lossOf } from '@/lib/passes';
import { type HRange, lotHeights } from '@/lib/polishSend';

const range = (r: HRange) => (r.max - r.min > 0.0005 ? `${r.min.toFixed(2)}–${r.max.toFixed(2)}` : null);
export default function PolishFacts({ h }: { h: Handover }) {
  const s = h.polish_send!; const { before, after } = lotHeights(s.items); const held = s.items.filter((x) => x.held);
  const loss = lossOf({ dept: 'polish', wi: s.weight_in, wo: s.weight, pcs: s.items.length, hb: before?.avg, ha: after?.avg });
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-600">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>;
  return (
    <div className="mt-3 space-y-3">
      <GroupPhotos photos={s.photos} alt="Polish group photo" />
      <dl className="space-y-1 text-sm">
        {row('Pieces', `${s.items.length} ${s.items.length === 1 ? 'pc' : 'pcs'}${held.length ? ` · ${held.length} on hold` : ''}`)}
        {row('Total ct', `${Number(s.weight).toFixed(3)} ct`)}
        {row('Ct that went to polish', s.weight_in != null ? `${Number(s.weight_in).toFixed(3)} ct` : 'not weighed')}
        {after && row('Height', `${s.items.length - held.length > 1 ? 'avg ' : ''}${before ? `${before.avg.toFixed(3)} → ` : ''}${after.avg.toFixed(3)} mm`)}
        {after && (range(after) || (before && range(before))) && row('Range', `${before ? `${range(before) ?? before.avg.toFixed(2)} → ` : ''}${range(after) ?? after.avg.toFixed(2)} mm`)}
        {s.by && row('Entered by', `${s.by}${s.admin_entry ? ' (admin, for polish)' : ''}`)}
      </dl>
      <LossNote l={loss} on="accept" />
    </div>);
}

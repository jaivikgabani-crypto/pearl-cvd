'use client';
// Make a batch from a part of a packet (owner 27-12-2026, 0184): weigh what stays in the packet once, and it is exact again; skip it and the packet is marked "about".
import Num from '@/components/Num';
import { PeCode } from '@/components/PeCode';
import { ctText } from '@/lib/facts';
import { type LeftRead, type PartPick, readLeft, restKey, srcCt, typedLeft } from '@/lib/partialPick';
import { peShown } from '@/lib/peNames';

export default function PartPackets({ parts, read, onRead }: { parts: PartPick[]; read: LeftRead; onRead: (f: (r: LeftRead) => LeftRead) => void }) {
  if (!parts.length) return null;
  return (
    <div className="space-y-3 border-t border-slate-200 pt-3" role="group" aria-label="Packets that keep some pieces"><h4 className="text-sm font-semibold">Left in the packet{parts.length === 1 ? '' : 's'} <span className="font-normal text-slate-600">(optional)</span></h4>
      {parts.map((p) => { const code = peShown(p.no).code; const r = readLeft(p, read); return (
        <div key={p.no} className="rounded-xl bg-slate-500/5 p-3" role="group" aria-label={`Left in ${code}`}>
          <p className="text-sm"><PeCode no={p.no} /> <span className="tabular-nums text-slate-700">· {p.took.length} of {p.took.length + p.rest.length} pcs taken, <b>{p.rest.length} stay</b></span></p>
          <Num className="mt-2" label={`Remaining weight in ${code} (ct)`} ariaLabel={`${code} remaining weight (ct)`} unit="ct" value={typedLeft(p, read)} onChange={(v) => onRead((x) => ({ ...x, [p.no]: { ct: v, of: restKey(p) } }))} />
          {r.problem ? <p role="alert" className="mt-1.5 text-sm font-medium text-red-700">{r.problem[0].toUpperCase()}{r.problem.slice(1)}.</p>
            : r.ct != null ? <p className="mt-1.5 text-sm tabular-nums text-slate-800" aria-label={`Taken out of ${code}`}>Taken out: <b>{srcCt(r.out.ct, r.out.about)}</b>{!r.out.about && p.before.ct != null && !p.before.about && !p.before.missing ? ` (${p.before.ct.toFixed(2)} − ${r.ct.toFixed(2)})` : ''} · stays <b>{r.ct.toFixed(2)} ct</b>, weighed</p>
            : <p className="mt-1.5 text-sm text-slate-600">{r.stale ? 'Other pieces stay now: weigh the packet again. ' : ''}Left empty, the packet shows <b className="tabular-nums">{ctText(p.left)}</b>{p.left.about ? ', about: an estimate, not weighed' : p.left.ct != null && !p.left.missing ? ', the sum of its pieces' : ''}.</p>}
          {r.warn && <p role="status" className="mt-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 ring-1 ring-inset ring-amber-200">{r.warn}</p>}
        </div>); })}
    </div>);
}

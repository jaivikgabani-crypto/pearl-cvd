'use client';
// THE name of a piece, batch or packet on a card, row or picker (owner 23-12-2026): the Pearl Exim code first, the DB number small beside it.
import { batchCode } from '@/lib/peCode';
import { type PeHint, usePeNames } from '@/lib/peNames';

export function PeCode({ no, hint, serial = true, now, className = '' }: { /** any of its numbers: B22095, CH_1062, P1080, PKT-12, S20140, a Kodllin no. */ no: string | null | undefined; /** what the row itself knows, for offline */ hint?: PeHint;
  /** show the DB number beside it */ serial?: boolean; /** say where it sits now, when not in the batch of its name */ now?: boolean; className?: string }) {
  const s = usePeNames([no])(no, hint); const at = s.info?.now; const on = s.info?.now_machine;
  return (
    <span className={`inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 ${className}`} title={s.serial ? `${s.code} · ${s.serial}` : s.code}>
      <span className="min-w-0 break-words font-semibold text-slate-900">{s.code}</span>
      {serial && s.serial && <span className="text-xs font-normal text-slate-500">{s.serial}</span>}
      {now && on && <span className="text-xs font-normal text-slate-500">now on {on}</span>}
      {now && at && <span className="text-xs font-normal text-slate-500">now in {batchCode(at.machine, at.run) || at.batch_no}{at.cell != null ? ` · cell ${at.cell}` : ''}</span>}
    </span>);
}
/** the same as text inside a sentence or a line of many */
export function PeCodes({ nos, max = 99, serial = true }: { nos: string[]; max?: number; serial?: boolean }) {
  const name = usePeNames(nos); const list = nos.slice(0, max).map((n) => { const s = name(n); return serial && s.serial ? `${s.code} (${s.serial})` : s.code; });
  return <>{list.join(', ')}{nos.length > max ? ` +${nos.length - max}` : ''}</>;
}

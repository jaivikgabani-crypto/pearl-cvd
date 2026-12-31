'use client';
// Universal search (owner 31-12-2026), loaded only when the header button is tapped. It looks at what this phone already has (the floor, the laser
// and polish boards, the boxes), so results come at the first letter; one tap opens the thing.
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import Find from '@/components/Find';
import { PeCode } from '@/components/PeCode';
import { Sheet } from '@/components/ui';
import { useReload } from '@/lib/answer';
import { batchText, jobName } from '@/lib/batchName';
import { boxTitle } from '@/lib/boxRole';
import { type Box, inPkt, isPkt } from '@/lib/boxView';
import { weigh } from '@/lib/facts';
import { batchHint, loadedWeight, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { peShown, usePeNames } from '@/lib/peNames';
import { usePolish } from '@/lib/polish';
import { batchFind, type Findable, findIn, jobFind, meanOf, polishFind } from '@/lib/search';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

interface Entry extends Findable { key: string; group: string; href: string; title: ReactNode; tag?: string | null; where?: string | null }
const PER = 8;

export default function SearchSheet({ close }: { close: () => void }) {
  const { can, online } = useSession(); const [q, setQ] = useState('');
  const { floor, pieces } = useFloor(); const { laser } = useLaser(); const { board } = usePolish();
  const boxes = useReload<Box[]>(online && can('stock.view') ? 'boxes' : null, () => supabase().rpc('box_board')).data ?? [];
  const batches = [...(floor?.machines.flatMap((m) => (m.batch ? [{ b: m.batch, m }] : [])) ?? []), ...(floor?.batches ?? []).map((b) => ({ b, m: null }))];
  usePeNames([...batches.map((x) => x.b.batch_no), ...boxes.flatMap((b) => inPkt(b).map((i) => i.no))]);
  const code = (no: string | null | undefined) => (no ? peShown(no).code : null);
  const all: Entry[] = !q.trim() ? [] : [
    ...batches.map(({ b, m }) => { const f = batchFind(b, m?.code); return { ...f, key: `b${b.id}`, group: 'Runs', href: `/batch?id=${b.id}`, title: <PeCode no={b.batch_no ?? 'batch'} hint={batchHint(b, m)} />, tag: b.batch_no,
      texts: [...f.texts, b.batch_no && peShown(b.batch_no, batchHint(b, m)).code], ct: loadedWeight(b), where: m ? `On ${m.code}` : b.route?.at ? `At ${b.route.at}` : b.status }; }),
    ...(laser?.pending ?? []).map((j) => ({ ...jobFind(j), key: `l${j.id}`, group: 'Laser', href: `/laser?job=${j.id}`, title: jobName(j.inputs.filter((i) => i.status === 'pending').map((i) => ({ machine: i.machine, run: i.run })), j.job_no), tag: j.job_no, where: `At laser · ${j.to}` })),
    ...[...(board?.open ?? []), ...(board?.recent ?? [])].map((j) => ({ ...polishFind(j), key: `p${j.id}`, group: 'Polish', href: `/polish?job=${j.id}`, title: jobName(j.names, j.job_no), tag: j.job_no,
      where: j.status === 'issued' ? `At polish${j.to ? ` · ${j.to}` : ''}` : 'Received' })),
    ...boxes.filter(isPkt).map((b) => { const its = inPkt(b); const at = boxes.find((x) => x.id === b.in_box_id); return { key: `k${b.id}`, group: 'Packets', href: `/packet?id=${b.id}`, title: <PeCode no={b.box_no} />, tag: b.box_no,
      texts: [b.box_no, b.name, code(b.box_no), ...its.flatMap((i) => [i.no, i.code, code(i.no), batchText(i.machine, i.run)])], pcs: its.length, ct: weigh(its).ct, h: [meanOf(its.map((i) => i.height))], where: at ? boxTitle(at) : 'In no box' }; }),
    ...boxes.filter((b) => !isPkt(b)).flatMap((b) => b.items.filter((i) => !i.type).map((i) => ({ key: `c${i.id}`, group: 'Chocolates', href: `/piece?q=${encodeURIComponent(i.no)}`, title: <PeCode no={i.no} />, tag: i.no,
      texts: [i.no, i.code, code(i.no), batchText(i.machine, i.run)], pcs: i.pcs, ct: i.weight, h: [i.height], where: boxTitle(b) }))),
    ...(['seeds', 'blocks'] as const).flatMap((k) => (pieces?.[k] ?? []).map((r) => ({ key: r[0], group: 'Free pieces', href: `/piece?q=${encodeURIComponent(r[1])}`, title: <PeCode no={r[1]} />, tag: r[1],
      texts: [r[1], r[2]], ct: r[3], h: [r[6]], where: 'In stock' }))),
  ];
  const found = findIn(q, all, (e) => e); const groups = [...new Set(found.map((e) => e.group))];
  const no = q.trim().toUpperCase();
  return (
    <Sheet label="Search" title="Search" close={close} tall>
      <Find value={q} onChange={setQ} label="Search everything" />
      <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto">
        {groups.map((g) => { const list = found.filter((e) => e.group === g); return (
          <section key={g} aria-label={g}>
            <h3 className="px-1 text-xs font-semibold text-slate-500">{g} · {list.length}</h3>
            <ul className="surface divide-y divide-slate-200 overflow-hidden rounded-xl">{list.slice(0, PER).map((e) => <li key={e.key}>
              <Link href={e.href} onClick={close} className="press flex min-h-14 flex-col justify-center px-3 py-1.5">
                <span className="flex items-center justify-between gap-2"><span className="min-w-0 truncate font-semibold text-slate-900">{e.title}</span>{e.tag && <span className="shrink-0 text-xs text-slate-500">{e.tag}</span>}</span>
                <span className="truncate text-xs tabular-nums text-slate-600">{[e.pcs != null && `${e.pcs} pcs`, e.ct != null && Number(e.ct) > 0 && `${Number(e.ct).toFixed(2)} ct`, e.h?.[0] != null && `H ${Number(e.h[0]).toFixed(2)}`, e.where].filter(Boolean).join(' · ')}</span>
              </Link></li>)}</ul>
            {list.length > PER && <p className="px-1 text-xs text-slate-500">{list.length - PER} more: type a little more</p>}
          </section>); })}
        {/* a piece this phone does not list (held, final, used): its own page knows it */}
        {/^([BS]\d{2,}|(CH|PKT|P)[-_]?\d+.*)$/.test(no) && <Link href={`/piece?q=${encodeURIComponent(no)}`} onClick={close} className="press flex min-h-12 items-center rounded-xl px-3 font-semibold ring-1 ring-inset ring-slate-300">Open {no} ›</Link>}
        {q.trim() && !found.length && <p className="px-1 text-sm text-slate-600">Nothing on this phone matches.</p>}
      </div>
    </Sheet>);
}

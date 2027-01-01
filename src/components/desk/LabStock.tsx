'use client';
// Lab Stock Today (owner 30-12-2026): everything that waits for the Admin in the lab, on one screen: held pieces to verify, laser / polish
// approvals, lots to put in a Vault box (ticked and placed in one save, each into its own box), what lies in no box, and what is ready to load.
// Admin only (lib/sop isPlainAdmin: never the Owner). Every row leads with its run name and cycle; the DB number is the small muted tag.
import Link from 'next/link';
import { batchText } from '@/lib/batchName';
import Find from '@/components/Find';
import { findIn } from '@/lib/search';
import { type GroupView, groupView } from '@/lib/findGroup';
import { useFloor } from '@/lib/floor';
import { type ReactNode, useEffect, useState } from 'react';
import BoxMark, { BoxPick } from '@/components/boxes/BoxMark';
import { gradeable, KeepOut, lotActions, ToBox, useConfirm, useMakePacket } from '@/components/boxes/BoxWaiting';
import GradeLot, { type GradePiece } from '@/components/GradeLot';
import { Button, Pill } from '@/components/ui';
import Sheet from '@/components/ui/Sheet';
import { useReload } from '@/lib/answer';
import { boxTitle, rememberBoxes } from '@/lib/boxRole';
import { type Box, inPkt, isPkt, packetsOf, words } from '@/lib/boxView';
import { inVault } from '@/lib/boxAway';
import { boxesFor, firstStep, labelHref, lotHint, useBoxWaiting, type WaitBox, type WaitLot, waitTime } from '@/lib/boxWaiting';
import { ctText, weigh } from '@/lib/facts';
import { useHandovers, KIND_LABEL, waitsFor } from '@/lib/handover';
import { type Custody, lotRun, splitText } from '@/lib/holdCustody';
import { useKept } from '@/lib/keep';
import { lotStanding, ranOf, type Status } from '@/lib/lotStanding';
import { usePacketCodes } from '@/lib/packets';
import { batchCode, originMachine, runFrom } from '@/lib/peCode';
import { type PeHint, usePeNames } from '@/lib/peNames';
import { looseStock, runOfRans, useRans } from '@/lib/runNames';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';
import { supabase } from '@/lib/supabase';

type Outside = { rows: { id: string; type: string; no: string }[]; chocolates: number; pieces: number; packets?: number };
type Piece = { no: string; machine?: string | null; run?: string | null; batch_no?: string | null };
const APPROVALS = ['laser', 'polish', 'laser_return', 'polish_return', 'vault'];
const KIND: Record<WaitLot['kind'], string> = { chocolate: 'Chocolate', packet: 'Packet', pieces: 'Separate pieces', held: 'Held pieces' };
const amount = (pcs: number | null | undefined, ct: number | null | undefined, about?: boolean) => [pcs ? `${pcs} pcs` : null, ct ? `${about ? '≈ ' : ''}${Number(ct).toFixed(2)} ct` : null];
const line = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(' · ');
const chip = 'press btn-glass inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-3 text-sm font-semibold text-slate-900';

/** a list read again after every save */
function useFresh<T>(key: string, fn: 'box_board' | 'box_outside' | 'hold_custody') {
  const { data, reload } = useReload<T>(key, () => supabase().rpc(fn));
  useEffect(() => { const f = () => void reload(); window.addEventListener('pearl-saved', f); return () => window.removeEventListener('pearl-saved', f); }, [reload]);
  return data;
}

function Group({ id, title, badge, count, open, none, toggle, action, children }: GroupView & { id: string; title: string; count: number | null; toggle: () => void; action?: ReactNode; children: ReactNode }) {
  const head = <><span className="min-w-0">{title}</span><Pill tone={count && !none ? 'amber' : 'neutral'}>{badge}</Pill></>;
  return <div className="border-t border-slate-200 first:border-t-0" data-group={id}>
    <div className="flex items-center gap-2 pr-2">
      <h3 className="min-w-0 flex-1">{none
        // nothing here matches the search: not a button, there is nothing to open
        ? <span className="flex min-h-12 w-full items-center gap-2 px-3 py-1.5 text-sm font-semibold text-slate-500"><span aria-hidden className="invisible">›</span>{head}<span className="ml-auto text-xs font-normal">No matches</span></span>
        : <button type="button" aria-expanded={open} onClick={toggle} className="flex min-h-12 w-full items-center gap-2 px-3 py-1.5 text-left text-sm font-semibold text-slate-900">
          <span aria-hidden className={`text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}>›</span>{head}</button>}</h3>
      {open && action}</div>
    {open && (count === 0 ? <p className="px-3 pb-3 text-sm text-slate-600">Nothing waiting.</p> : children)}
  </div>;
}

/** two lines: the run name and cycle with its one status; then what it is, how much, and its number */
function Lines({ name, status, sub, tag, extra }: { name: string; status?: Status | null; sub: string; tag?: string | null; extra?: ReactNode }) {
  return <span className="min-w-0 flex-1">
    <span className="flex flex-wrap items-center gap-x-2"><b className="break-words text-slate-900" data-run>{name}</b>{status && <Pill tone={status.tone}>{status.label}</Pill>}</span>
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600"><span className="tabular-nums">{sub}</span>{extra}{tag && <span className="text-slate-500">{tag}</span>}</span>
  </span>;
}
const Go = ({ href, children }: { href: string; children: ReactNode }) => <li><Link href={href} className="press flex min-h-14 items-center gap-2 px-3 py-1.5">{children}<span aria-hidden className="shrink-0 text-slate-400">›</span></Link></li>;
const List = ({ label, children }: { label: string; children: ReactNode }) => <ul aria-label={label} className="divide-y divide-slate-200 border-t border-slate-200">{children}</ul>;

function Cockpit() {
  const { person, can } = useSession(); const pid = person!.personId;
  const waiting = useBoxWaiting(); const board = useFresh<Box[]>('boxes', 'box_board'); const custody = useFresh<Custody>(`hold_custody:${pid}`, 'hold_custody'); const outside = useFresh<Outside>(`box_outside:${pid}`, 'box_outside');
  const { handovers } = useHandovers();
  useEffect(() => { rememberBoxes(board); }, [board]);
  const lots = waiting.data?.lots ?? [], boxes = waiting.data?.boxes ?? [];
  const { floor } = useFloor();   // Find: a chocolate's carats and height, which the waiting lists do not carry
  const [find, setFind] = useState('');
  const holds = custody?.handovers.filter((h) => h.status === 'pending') ?? [];
  const approvals = handovers?.pending.filter((h) => h.status !== 'rejected' && (APPROVALS.includes(h.kind) || h.gate === 'polish')) ?? [];
  const loading = board?.find((b) => !isPkt(b) && b.role === 'loading') ?? null;
  // only what stands on the shelf: pieces that are out (laser, polish, a batch) are not ready to go
  const shelf = inVault(board ?? []);
  const ready = loading ? packetsOf(shelf, loading.id).filter((p) => inPkt(p).length > 0) : [];
  const loose = loading ? inPkt(shelf.find((b) => b.id === loading.id) ?? loading).filter((i) => i.type) : [];
  const pkt = (id: string | null) => (id ? board?.find((b) => b.id === id) ?? null : null);

  // ── names: run + cycle of every row, from the numbers in it ──
  const codes = usePacketCodes([...ready.map((p) => p.id), ...lots.flatMap((l) => (l.packet_id ? [l.packet_id] : []))]);
  const nos = [...lots.flatMap((l) => [l.no, l.batch_no, ...inPkt(pkt(l.packet_id) ?? { items: [] } as unknown as Box).map((i) => i.no)]), ...ready.flatMap((p) => inPkt(p).map((i) => i.no)), ...loose.map((i) => i.no),
    ...approvals.flatMap((h) => (h.pieces ?? []).flatMap((p) => [p.no, p.batch_no])), ...(outside?.rows ?? []).map((r) => r.no)];
  const name = usePeNames(nos); const ran = useRans(nos);
  const runOf = (items: Piece[]) => runOfRans(items.map(ran));
  // no run on record: its Pearl Exim code if it has one, never the DB number as the name (that stays in the muted tag)
  const codeOr = (no: string | null | undefined, hint?: PeHint) => { const s = name(no, hint); return s.serial ? s.code : looseStock(no ?? '—'); };
  const packetRun = (id: string, items: Piece[]) => { const runs = new Set(items.map((x) => { const r = ran(x); return r ? batchCode(r.machine, runFrom(r.first_machine, r.run)) : ''; }));
    const c = codes[id]; return (runs.size <= 1 ? lotRun([{ ran: ranOf(c) }]) : null) ?? runOf(items); };
  // held pieces say the cycle they were held after (0204), not the batch's latest
  const heldRan = new Map([...(custody?.free ?? []), ...(custody?.handovers ?? []).flatMap((h) => h.pieces)].map((p) => [p.cell_id, p.ran]));
  const lotName = (l: WaitLot) => {
    const hint: PeHint = lotHint(l); const own = () => { const r = l.machine || l.run ? { machine: l.machine, first_machine: originMachine(l.machine, l.run), run: l.run, cycle: null } : null; return lotRun([{ ran: r }]) ?? codeOr(l.no, hint); };
    if (l.kind === 'held' && l.cells?.length && (l.cells ?? []).every((c) => heldRan.get(c))) return lotRun((l.cells ?? []).map((c) => ({ ran: heldRan.get(c)! }))) ?? own();
    if (l.kind === 'packet') return packetRun(l.id, inPkt(pkt(l.id) ?? { items: [] } as unknown as Box)) ?? own();
    const i = name(l.no, hint).info; return lotRun([{ ran: ranOf(i) }]) ?? own();
  };

  // ── put in box: one status per lot, its box, many in one save ──
  const [grade, setGrade] = useState<GradePiece[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set()); const [other, setOther] = useState(false); const [to, setTo] = useState(''); const [more, setMore] = useState<string | null>(null);
  const clear = () => { setSel(new Set()); setOther(false); setTo(''); };
  const c = useConfirm(() => { clear(); void waiting.reload(); }, boxes); const mk = useMakePacket();
  const rows = lots.map((l) => {
    const s = lotStanding(l, boxes, l.packet_id ? inPkt(pkt(l.packet_id) ?? { items: [] } as unknown as Box).map((i) => i.hold) : undefined);
    const step = firstStep(l), split = !step && s.status?.kind === 'mixed';
    return { l, ...s, step, split, target: s.box && boxesFor(l, [s.box]).length ? s.box : null, tick: c.may && !step && !split, title: lotName(l) };
  });
  // the Find box narrows every group; what is ticked stays ticked. A row is found by its run name, every number in it (DB or Pearl Exim code), pieces, ct and height
  const code = (no: string | null | undefined, hint?: PeHint) => (no ? name(no, hint).code : null);
  const chocOf = (no: string) => floor?.batches?.find((b) => b.last_cycle?.chocolate?.chocolate_no === no)?.last_cycle?.chocolate ?? null;
  const itemsOf = (id: string | null) => { const b = pkt(id); return b ? inPkt(b) : []; };
  const numbers = (items: { no: string; code?: string | null }[]) => items.flatMap((i) => [i.no, i.code, code(i.no)]);
  const lotsShown = findIn(find, rows, (r) => { const items = itemsOf(r.l.packet_id);
    return { texts: [r.title, r.l.no, code(r.l.no, lotHint(r.l)), r.l.batch_no, r.l.packet_no, batchText(r.l.machine, r.l.run), ...numbers(items)], pcs: r.l.pcs, ct: r.l.ct,
      h: r.l.kind === 'chocolate' ? [chocOf(r.l.no)?.height] : items.map((i) => i.height) }; });
  const holdsShown = findIn(find, holds, (h) => ({ texts: [lotRun(h.pieces), h.proposed_by, ...h.pieces.flatMap((p) => [p.piece_no, code(p.piece_no), p.batch_no])], pcs: h.pieces.length, ct: h.proposed_ct, h: h.pieces.map((p) => p.height) }));
  const readyShown = findIn(find, ready, (p) => ({ texts: [p.box_no, packetRun(p.id, inPkt(p)), ...numbers(inPkt(p))], pcs: inPkt(p).length, ct: weigh(inPkt(p)).ct, h: inPkt(p).map((i) => i.height) }));
  const looseShown = findIn(find, loose.length ? [loose] : [], (l) => ({ texts: [runOf(l), ...numbers(l)], pcs: l.length, ct: weigh(l).ct, h: l.map((i) => i.height) }));
  const approvalsShown = findIn(find, approvals, (h) => ({ texts: [h.ref_no, runOf(h.pieces ?? []), ...(h.pieces ?? []).flatMap((p) => [p.no, p.code, code(p.no), p.batch_no])], pcs: h.count, ct: h.total_ct, h: (h.pieces ?? []).map((p) => p.height) }));
  const outShown = findIn(find, outside?.rows ?? [], (r) => { const items = r.type === 'packet' ? itemsOf(r.id) : [], ch = r.type === 'chocolate' ? chocOf(r.no) : null;
    return { texts: [r.no, code(r.no), runOf([{ no: r.no }]), ...numbers(items)], pcs: items.length || null, ct: ch?.weight ?? weigh(items).ct, h: ch ? [ch.height] : items.map((i) => i.height) }; });
  const tickable = rows.filter((r) => r.tick), picked = tickable.filter((r) => sel.has(r.l.key));
  const fits = boxes.filter((b) => picked.every((r) => boxesFor(r.l, [b]).length)), box = fits.find((b) => b.id === to);
  // Select all takes what is on the screen: a search never ticks rows it hides
  const inView = lotsShown.filter((r) => r.tick); const full = inView.length > 0 && inView.every((r) => sel.has(r.l.key)); const places = [...new Set(picked.map((r) => (r.target ? boxTitle(r.target) : null)))];
  const place = () => { const each = new Map<string, WaitBox>(picked.map((r) => [r.l.key, r.target!])); c.ask(picked.map((r) => r.l), (l) => each.get(l.key)!); };
  const flip = (k: string) => { const n = new Set(sel); if (!n.delete(k)) n.add(k); setSel(n); setTo(''); };
  const open = rows.find((r) => r.l.key === more);
  const menu = (l: WaitLot) => [...(labelHref(l) ? [{ label: 'Print label', href: labelHref(l)! }] : []), ...lotActions(l, can)];

  const [shown, setShown] = useKept<string[]>('labstock.open', ['hold', 'box']);
  const q = find.trim(); const [folded, setFolded] = useState<{ q: string; ids: string[] }>({ q: '', ids: [] });
  const shut = folded.q === q ? folded.ids : [];   // a new search opens the matches again
  const flipIn = (l: string[], id: string) => (l.includes(id) ? l.filter((y) => y !== id) : [...l, id]);
  const group = (id: string, title: string, count: number | null, found: number) => ({ id, title, count, ...groupView({ searching: !!q, total: count, found, chosen: shown.includes(id), folded: shut.includes(id) }),
    toggle: () => (q ? setFolded({ q, ids: flipIn(shut, id) }) : setShown((x) => flipIn(x, id))) });
  const outN = outside ? outside.chocolates + outside.pieces + (outside.packets ?? 0) : null;

  return <section aria-label="Lab stock today">
    <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Lab stock today</h2>
    <div className="mb-2"><Find value={find} onChange={setFind} /></div>
    {!!q && custody && handovers && waiting.data && outside && board && !(holdsShown.length || approvalsShown.length || lotsShown.length || outShown.length || readyShown.length || looseShown.length)
      && <p role="status" className="mb-2 rounded-2xl bg-slate-100 px-3 py-3 text-sm font-semibold text-slate-700">No matches for {q}</p>}
    <div className="surface rounded-2xl">
      <Group {...group('hold', 'Hold handovers to verify', custody ? holds.length : null, holdsShown.length)}>
        <List label="Hold handovers to verify">{holdsShown.map((h) => <Go key={h.id} href="/hold/custody">
          <Lines name={lotRun(h.pieces) ?? 'Held pieces'} sub={line([`proposed ${splitText(h.pieces.map((p) => p.proposed))}`, `${Number(h.proposed_ct).toFixed(2)} ct`, h.proposed_by])} /></Go>)}</List></Group>

      <Group {...group('approve', 'Laser and polish approvals', handovers ? approvals.length : null, approvalsShown.length)}>
        <List label="Laser and polish approvals">{approvalsShown.map((h) => <Go key={h.id} href={`/receive?h=${h.id}`}>
          <Lines name={runOf(h.pieces ?? []) ?? codeOr(h.pieces?.[0]?.no)} tag={line([h.ref_no, h.pieces?.[0]?.no])}
            sub={line([h.gate ? 'To polish' : KIND_LABEL[h.kind], ...amount(h.count, h.total_ct), h.mine ? 'your approval' : `waits for ${waitsFor(h)}`])} /></Go>)}</List></Group>

      <Group {...group('box', 'To put in a Vault box', waiting.data ? lots.length : null, lotsShown.length)}
        action={c.may && inView.length > 1 ? <button type="button" className={chip} onClick={() => { setSel(full ? new Set() : new Set([...sel, ...inView.map((r) => r.l.key)])); setTo(''); }}>{full ? 'Clear' : 'Select all'}</button> : null}>
        <ul aria-label="To put in a Vault box" className="divide-y divide-slate-200 border-t border-slate-200">{lotsShown.map((r) => { const l = r.l; return <li key={l.key} data-lot={l.kind} className="px-3 py-1.5">
          <div className="flex items-center gap-2">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
              {r.tick && <input type="checkbox" className="h-6 w-6 shrink-0" checked={sel.has(l.key)} onChange={() => flip(l.key)} aria-label={`Put in a box: ${r.title} ${l.no}`} />}
              <Lines name={r.title} status={r.status} tag={l.no} sub={line([KIND[l.kind], ...amount(l.pcs, l.ct, l.about), waitTime(l)])}
                extra={<>{!r.step && r.box && <span className="inline-flex items-center gap-1"><span aria-hidden>→</span><ToBox b={r.box} /></span>}{r.step !== 'decide' && r.wrong && <span data-now-in>now in {boxTitle(r.wrong)}</span>}</>} /></label>
            {(menu(l).length > 0 || gradeable(l)) && <button type="button" className={`${chip} w-11 !px-0`} aria-haspopup="dialog" aria-label={`More for ${r.title} ${l.no}`} onClick={() => setMore(l.key)}>⋯</button>}
          </div>
          {r.step === 'decide' ? <p className="mt-1"><Link href="/hold" className={chip}>Mark OK / REJECT</Link></p>
            : r.step === 'packet' ? <p className="mt-1">{mk.make ? <button type="button" className={chip} onClick={() => mk.make!(l)}>Make packet + label</button> : <span className="text-sm text-slate-600">Packet first</span>}</p>
            : r.split ? <p className="mt-1"><Link href={`/packet?id=${l.packet_id}`} className={chip}>Separate OK and REJECT</Link></p> : null}
        </li>; })}</ul></Group>

      <Group {...group('nobox', 'In no box', outN, outShown.length)}>
        <List label="In no box">{outShown.map((r) => <Go key={r.id} href={r.type === 'packet' ? `/packet?id=${r.id}` : `/piece?q=${encodeURIComponent(r.no)}`}>
          <Lines name={runOf([{ no: r.no }]) ?? codeOr(r.no)} tag={r.no} sub={r.type[0].toUpperCase() + r.type.slice(1)} /></Go>)}</List></Group>

      <Group {...group('ready', 'Ready to load', board ? ready.length + (loose.length ? 1 : 0) : null, readyShown.length + looseShown.length)}>
        <List label="Ready to load">{readyShown.map((p) => <Go key={p.id} href={`/packet?id=${p.id}`}>
          <Lines name={packetRun(p.id, inPkt(p)) ?? codeOr(p.box_no)} tag={p.box_no} sub={line(['Packet', words(p.items.length, p.seeds?.length ?? 0), ctText(weigh(inPkt(p)))])} extra={loading && <BoxMark b={loading} className="text-xs" />} /></Go>)}
          {looseShown.length > 0 && <Go href={`/boxes?box=${loading!.id}`}><Lines name={runOf(loose) ?? 'Loose pieces'} sub={line(['In no packet', `${loose.length} pcs`, ctText(weigh(loose))])} extra={loading && <BoxMark b={loading} className="text-xs" />} /></Go>}</List></Group>
    </div>

    {picked.length > 0 && <div role="region" aria-label="Put the ticked lots in their boxes" className="kb-unstick surface sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 mt-2 space-y-2 rounded-2xl p-3 shadow-lg lg:bottom-4">
      <div className="flex items-center justify-between gap-2"><p className="min-w-0 text-sm font-semibold text-slate-800">{picked.length} ticked{places.every(Boolean) ? ` → ${places.join(' + ')}` : ''}</p>
        <button type="button" className="min-h-11 shrink-0 px-2 text-sm font-semibold text-slate-600" onClick={clear}>Clear</button></div>
      {other || places.includes(null) ? <>
        {fits.length ? <BoxPick boxes={fits} value={to} onChange={setTo} /> : <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No one box may hold all of these. Tick lots that go in the same box.</p>}
        <Button full disabled={!box} onClick={() => box && c.ask(picked.map((r) => r.l), box)}>{box ? `Put ${picked.length} in ${boxTitle(box)} · Admin PIN` : 'Choose the box'}</Button></>
        : <Button full onClick={place}>Put {picked.length} in {places.length === 1 ? places[0] : 'their boxes'} · Admin PIN</Button>}
      {!places.includes(null) && <button type="button" className="min-h-11 w-full text-sm font-semibold text-slate-600" onClick={() => { setOther(!other); setTo(''); }}>{other ? 'Use their own boxes' : 'Choose another box'}</button>}
      <KeepOut lots={picked.map((r) => r.l)} keep={c.keep} />
    </div>}

    {open && <Sheet label={`More for ${open.title}`} title={<span>{open.title} <span className="text-xs font-normal text-slate-500">{open.l.no}</span></span>} close={() => setMore(null)}>
      {menu(open.l).map((a) => <Button key={a.href} kind="secondary" full href={a.href} onClick={() => setMore(null)}>{a.label}</Button>)}
      {gradeable(open.l) && can('floor.start_cycle') && <Button kind="secondary" full onClick={() => { setGrade(inPkt(pkt(open.l.packet_id) ?? { items: [] } as unknown as Box).map((i) => ({ id: i.id, no: i.no }))); setMore(null); }}>Mark OK / REJECT pieces</Button>}</Sheet>}
    {grade && <GradeLot pieces={grade} close={() => setGrade(null)} saved={() => void waiting.reload()} />}
    <div className="mt-2 empty:hidden">{c.note}</div>{c.el}{mk.pinEl}
  </section>;
}

/** nothing is read or drawn unless the person signed in is a plain Admin */
export default function LabStock() {
  const { person, boot } = useSession();
  return isPlainAdmin(person, boot) ? <Cockpit key={person!.personId} /> : null;
}

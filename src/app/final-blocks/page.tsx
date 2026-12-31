'use client';
// Final Blocks (owner 23-12-2026): the owner's private master packets and quick labels. Only is_owner: anyone else gets the ordinary "not found" page, and the
// server refuses every call on its own (0156). Nothing here is kept on the phone (no useAnswer / kv): floor phones are shared. Needs internet, except a quick label.
import { peShown } from '@/lib/peNames';
import { batchText, nameMatch } from '@/lib/batchName';
import { PeCode } from '@/components/PeCode';
import { notFound, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { LABEL_MM, LABEL_PRINT_CSS, PacketLabel } from '@/components/finalblocks/PacketLabel';
import { looseStock, runOfRans, useRans } from '@/lib/runNames';
import { Button, Card, Empty, List, Loading, Page, Pill, Row, Section, type Tone } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { byBatch, DEFAULT_TITLE, FLAG_TEXT, packetError, packetStop, sumCarats, typedCarats, typedPcs, type FreeBlock, type Group, type Packet, type PacketEvent, type PacketRow, type PacketStatus } from '@/lib/finalBlocks';
import { printDoc } from '@/lib/print';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const HOME = '/final-blocks';
const TONE: Record<PacketStatus, Tone> = { open: 'blue', closed: 'amber', sold: 'green' }; const NAME: Record<PacketStatus, string> = { open: 'Open', closed: 'Closed', sold: 'Sold' };
const BOX = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900';
const day = (s: string) => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const pcsText = (n: number) => `${n} pc${n === 1 ? '' : 's'}`;

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  let res; try { res = await supabase().rpc(fn, args); } catch (e) { throw new Error(packetError(String((e as Error).message))); }
  if (res.error) throw new Error(packetError(res.error.message)); return res.data as T;
}
/** one server read held in this screen only */
function useRead<T>(fn: string, id?: string) {
  const [s, setS] = useState<{ data: T | null; err: string }>({ data: null, err: '' }); const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    call<T>(fn, id ? { p_id: id } : undefined).then((data) => { if (live) setS({ data, err: '' }); }, (e: Error) => { if (live) setS((o) => ({ ...o, err: e.message })); });
    return () => { live = false; };
  }, [fn, id, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...s, reload };
}
const Err = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{text}</p> : null);
const Batch = ({ g }: { g: Group<FreeBlock> }) => (g.batch_no || g.run ? <PeCode no={g.batch_no} hint={{ kind: 'batch', machine: g.machine, run: g.run }} /> : <span className="font-semibold">No batch</span>);
const size = (b: FreeBlock) => [b.length, b.width, b.height].every((x) => x != null) ? `${Number(b.length)} × ${Number(b.width)} × ${Number(b.height)} mm` : b.height != null ? `${Number(b.height)} mm high` : '';
const ct = (w: string | null) => (Number(w ?? 0) > 0 ? `${sumCarats([w])} ct` : 'no weight');

function BlockLine({ b }: { b: FreeBlock }) {
  return (<span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-900">{b.cell_no != null ? `${b.cell_no} · ` : ''}<PeCode no={b.block_no} hint={{ machine: b.machine, run: b.run }} />{b.status === 'issued' ? ' · issued' : ''}</span>
    <span className="block truncate text-xs text-slate-600">{[size(b), b.color].filter(Boolean).join(' · ')}</span></span>);
}

// ── packets ──
function Packets() {
  const router = useRouter(); const { data, err } = useRead<PacketRow[]>('owner_packet_list'); const [busy, setBusy] = useState(false); const [fail, setFail] = useState('');
  const [id] = useState(() => crypto.randomUUID());   // the same id if "New packet" is tapped again after a lost answer
  const make = async () => { setBusy(true); setFail(''); try { await call('owner_packet_save', { p: { id } }); router.push(`${HOME}?id=${id}`); } catch (e) { setFail((e as Error).message); setBusy(false); } };
  return (
    <Page back="/more" title="Final Blocks" sub="Private: only the owner sees this">
      <div className="grid grid-cols-2 gap-3"><Button full disabled={busy} onClick={() => void make()}>New packet</Button><Button full kind="secondary" href={`${HOME}?quick=1`}>Quick label</Button></div>
      <Err text={fail || err} />
      {!data && !err && <Loading text="Loading packets…" />}
      {data?.length === 0 && <Empty>No packets yet. Tap New packet to combine finished blocks.</Empty>}
      {!!data?.length && <Section title="Master packets"><List>{data.map((p) => (
        <Row key={p.id} href={`${HOME}?id=${p.id}`} wrap title={<span className="flex flex-wrap items-center gap-2"><b>{p.packet_no}</b><Pill tone={TONE[p.status]}>{NAME[p.status]}</Pill></span>}
          sub={[p.title !== DEFAULT_TITLE && p.title, `${p.batches} batch${p.batches === 1 ? '' : 'es'}`, p.buyer].filter(Boolean).join(' · ')}
          right={<span className="tabular-nums"><b className="block text-slate-900">{p.carats} ct</b>{pcsText(p.pcs)}</span>} />))}</List></Section>}
    </Page>);
}

// ── one packet ──
const DONE: Record<string, string> = { created: 'Packet made', edited: 'Details changed', added: 'Added', removed: 'Removed', weights: 'Weights updated', closed: 'Closed', sold: 'Marked sold', reopened: 'Reopened' };
function Story({ h }: { h: PacketEvent[] }) {
  return (<Section title="History"><ul className="surface divide-y overflow-hidden">{h.map((e) => (
    <li key={e.id} className="px-4 py-2.5 text-sm"><p className="font-medium text-slate-900">{DONE[e.action] ?? e.action}{e.detail.pcs != null ? ` · ${pcsText(e.detail.pcs)} · ${e.detail.carats} ct` : ''}</p>
      {e.detail.reason && <p className="text-slate-800">“{e.detail.reason}”</p>}
      {e.detail.changes?.map((c) => <p key={c.block} className="break-words text-xs text-slate-600">{c.block}: {c.from ?? 'none'} → {c.to ?? 'none'} ct</p>)}
      {(e.action === 'added' || e.action === 'removed') && !!e.detail.blocks?.length && <p className="break-words text-xs text-slate-600">{e.detail.blocks.slice(0, 6).join(', ')}{e.detail.blocks.length > 6 ? ` and ${e.detail.blocks.length - 6} more` : ''}</p>}
      <p className="text-xs text-slate-600">{e.by ?? '—'} · {day(e.at)}</p></li>))}</ul></Section>);
}
function Details({ p, run }: { p: Packet; run: (f: () => Promise<unknown>) => Promise<boolean> }) {
  const [title, setTitle] = useState(p.title); const [buyer, setBuyer] = useState(p.buyer ?? ''); const [note, setNote] = useState(p.note ?? '');
  const open = p.status === 'open'; const same = title.trim() === p.title && buyer.trim() === (p.buyer ?? '') && note.trim() === (p.note ?? '');
  return (<Card className="space-y-3">
    <label className="block text-sm text-slate-700">Title on the label<input className={`${BOX} mt-1 disabled:opacity-60`} maxLength={60} disabled={!open} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={DEFAULT_TITLE} /></label>
    <label className="block text-sm text-slate-700">Buyer (not on the label)<input className={`${BOX} mt-1`} maxLength={120} value={buyer} onChange={(e) => setBuyer(e.target.value)} /></label>
    <label className="block text-sm text-slate-700">Note<input className={`${BOX} mt-1`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    {!same && <Button full kind="secondary" onClick={() => void run(() => call('owner_packet_save', { p: { id: p.id, buyer, note, ...(open ? { title } : {}) } }))}>Save details</Button>}
  </Card>);
}
function OnePacket({ id }: { id: string }) {
  const { data: p, err, reload } = useRead<Packet>('owner_packet_get', id); const [busy, setBusy] = useState(false); const [fail, setFail] = useState('');
  const [ask, setAsk] = useState<'sold' | 'reopen' | null>(null); const [why, setWhy] = useState('');
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setFail(''); try { await f(); setAsk(null); setWhy(''); return true; } catch (e) { setFail((e as Error).message); return false; } finally { reload(); setBusy(false); } };
  const step = (s: PacketStatus, reason?: string) => run(() => call('owner_packet_status', { p_id: id, p_status: s, p_reason: reason ?? null }));
  if (!p) return <Page back={HOME} title="Packet">{err ? <><Err text={err} /><Button kind="secondary" onClick={reload}>Try again</Button></> : <Loading text="Loading packet…" />}</Page>;
  const open = p.status === 'open'; const stop = packetStop(p); const groups = byBatch(p.items);
  return (
    <Page back={HOME} title={p.packet_no} sub={p.title} action={<Pill tone={TONE[p.status]}>{NAME[p.status]}</Pill>}>
      <Card><div className="flex items-end justify-between gap-3 tabular-nums"><p className="text-3xl font-semibold text-slate-900" data-carats>{p.carats}<span className="ml-1 text-base font-medium text-slate-600">ct</span></p>
        <p className="text-right text-slate-700"><b className="text-xl text-slate-900">{p.pcs}</b> PCS<span className="block text-sm text-slate-600">{groups.length} batch{groups.length === 1 ? '' : 'es'}</span></p></div>
        {p.sold_at ? <p className="mt-2 text-sm text-slate-600">Sold {day(p.sold_at)}</p> : p.closed_at ? <p className="mt-2 text-sm text-slate-600">Closed {day(p.closed_at)}</p> : null}</Card>
      <Err text={fail || err} />
      {stop && p.items.length > 0 && <div role="status" className="space-y-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900"><p>{stop}</p>
        {p.items.some((i) => i.flag === 'changed' || (i.flag === 'no_weight' && Number(i.weight ?? 0) > 0)) && <Button kind="secondary" disabled={busy} onClick={() => void run(() => call('owner_packet_refresh', { p_id: id }))}>Update weights</Button>}</div>}
      <div className="grid grid-cols-2 gap-3">
        {stop ? <Button full disabled>Print label</Button> : <Button full href={`${HOME}?id=${id}&label=1`}>Print label</Button>}
        {open && <Button full kind="secondary" href={`${HOME}?id=${id}&add=1`}>Add blocks</Button>}
        {open && <Button full kind="secondary" disabled={busy || !!stop} onClick={() => void step('closed')}>Close packet</Button>}
        {p.status === 'closed' && <Button full kind="secondary" disabled={busy} onClick={() => setAsk('sold')}>Mark sold</Button>}
        {p.status === 'closed' && <Button full kind="ghost" disabled={busy} onClick={() => void step('open')}>Reopen</Button>}
        {p.status === 'sold' && <Button full kind="ghost" disabled={busy} onClick={() => setAsk('reopen')}>Reopen</Button>}
      </div>
      {ask === 'sold' && <Card className="space-y-3"><p className="text-sm text-slate-800">Mark {p.packet_no} as sold? The blocks stay in factory stock, so staff see no change.</p>
        <div className="grid grid-cols-2 gap-3"><Button full kind="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button full disabled={busy} onClick={() => void step('sold')}>Yes, sold</Button></div></Card>}
      {ask === 'reopen' && <Card className="space-y-3"><label className="block text-sm text-slate-700">Why reopen a sold packet?<input className={`${BOX} mt-1`} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} /></label>
        <div className="grid grid-cols-2 gap-3"><Button full kind="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button full disabled={busy || !why.trim()} onClick={() => void step('open', why)}>Reopen packet</Button></div></Card>}
      <Section title="Blocks inside">{groups.length === 0 ? <Empty>No blocks yet. Tap Add blocks.</Empty> : <div className="space-y-3">{groups.map((g) => (
        <details key={g.key} className="surface overflow-hidden" open={groups.length === 1 || g.rows.some((r) => r.flag)}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-4 py-2"><span className="min-w-0 flex-1"><Batch g={g} /></span><span className="text-right text-sm tabular-nums text-slate-700">{pcsText(g.rows.length)} · <b className="text-slate-900">{g.carats} ct</b></span><span aria-hidden className="text-slate-500">▾</span></summary>
          {open && <div className="px-4 pb-2"><Button kind="ghost" disabled={busy} onClick={() => void run(() => call('owner_packet_remove', { p_id: id, p_blocks: g.rows.map((r) => r.block_id) }))}>Remove these {g.rows.length}</Button></div>}
          <ul className="divide-y divide-slate-100 border-t border-slate-200">{g.rows.map((b) => (
            <li key={b.block_id} className="flex min-h-12 items-center gap-2 px-4 py-1.5"><BlockLine b={b} />
              <span className="text-right text-sm tabular-nums text-slate-800">{ct(b.weight)}{b.flag && <span className="block text-xs font-medium text-amber-800">{FLAG_TEXT[b.flag]}{b.flag === 'changed' ? `: ${ct(b.now_weight)}` : ''}</span>}</span>
              {open && <button aria-label={`Remove ${b.code ?? b.block_no}`} disabled={busy} onClick={() => void run(() => call('owner_packet_remove', { p_id: id, p_blocks: [b.block_id] }))} className="press -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-slate-600">×</button>}</li>))}</ul>
        </details>))}</div>}</Section>
      <Section title="Details"><Details key={`${p.status}|${p.title}|${p.buyer}|${p.note}`} p={p} run={run} /></Section>
      <Story h={p.history} />
    </Page>);
}

// ── add blocks ──
function AddBlocks({ id }: { id: string }) {
  const router = useRouter(); const { data, err, reload } = useRead<FreeBlock[]>('owner_packet_stock'); const [pick, setPick] = useState<Set<string>>(new Set()); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [fail, setFail] = useState('');
  const s = q.trim().toLowerCase(); const rows = (data ?? []).filter((b) => !s || [b.batch_no, b.machine, b.run, b.block_no, b.code].some((x) => x?.toLowerCase().includes(s)) || nameMatch(s, batchText(b.machine, b.run), peShown(b.block_no).code));
  const chosen = (data ?? []).filter((b) => pick.has(b.block_id));
  const put = (ids: string[], on: boolean) => setPick((o) => { const n = new Set(o); for (const x of ids) if (on) n.add(x); else n.delete(x); return n; });
  const add = async () => { setBusy(true); setFail(''); try { await call('owner_packet_add', { p_id: id, p_blocks: chosen.map((b) => b.block_id) }); router.replace(`${HOME}?id=${id}`); } catch (e) { setFail((e as Error).message); setBusy(false); reload(); } };
  return (
    <Page back={`${HOME}?id=${id}`} title="Add blocks" sub="Finished blocks that are in no packet">
      <input className={BOX} type="search" placeholder="Batch, machine or block number" aria-label="Search blocks" value={q} onChange={(e) => setQ(e.target.value)} />
      <Err text={err} />
      {!data && !err && <Loading text="Loading blocks…" />}
      {data && rows.length === 0 && <Empty>{s ? 'Nothing matches.' : 'No free finished blocks.'}</Empty>}
      <div className="space-y-3">{byBatch(rows).map((g) => { const ids = g.rows.map((r) => r.block_id); const n = ids.filter((x) => pick.has(x)).length; return (
        <details key={g.key} className="surface overflow-hidden">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2">
            <input type="checkbox" className="h-6 w-6 shrink-0" aria-label={`All of ${g.batch_no ?? 'no batch'}`} checked={n === ids.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length; }} onClick={(e) => e.stopPropagation()} onChange={(e) => put(ids, e.target.checked)} />
            <span className="min-w-0 flex-1"><Batch g={g} /></span><span className="text-right text-sm tabular-nums text-slate-700">{n ? `${n} of ${ids.length}` : pcsText(ids.length)} · <b className="text-slate-900">{g.carats} ct</b></span><span aria-hidden className="text-slate-500">▾</span></summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-200">{g.rows.map((b) => (<li key={b.block_id}><label className="flex min-h-12 items-center gap-3 px-4 py-1.5">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={pick.has(b.block_id)} onChange={(e) => put([b.block_id], e.target.checked)} /><BlockLine b={b} /><span className="text-sm tabular-nums text-slate-800">{ct(b.weight)}</span></label></li>))}</ul>
        </details>); })}</div>
      <div className="solid-bar sticky bottom-24 z-10 space-y-2 rounded-2xl p-3 lg:bottom-4"><Err text={fail} />
        <Button full big disabled={busy || !chosen.length} onClick={() => void add()}>{chosen.length ? `Add ${pcsText(chosen.length)} · ${sumCarats(chosen.map((b) => b.weight))} ct` : 'Tick the blocks to add'}</Button></div>
    </Page>);
}

// ── labels ──
function LabelPaper({ title, pcs, carats, name, run, ready = true }: { title: string; pcs: number | string; carats: string; name: string; run?: string | null; ready?: boolean }) {
  return (<>
    <style>{LABEL_PRINT_CSS}</style>
    <div className="label-paper rounded-2xl bg-slate-200 px-2 py-6"><PacketLabel title={title} pcs={pcs} carats={carats} run={run} /></div>
    <div className="no-print space-y-2"><Button full big disabled={!ready} onClick={() => void printDoc({ name, w: LABEL_MM.w, h: LABEL_MM.h, pages: '.label' })}>Print label</Button>
      <p className="text-center text-xs text-slate-600">Brother QL-820NWB · {LABEL_MM.w} × {LABEL_MM.h} mm · margins None · scale 100%. No printer? Choose “Save as PDF”.</p></div>
  </>);
}
function PacketPrint({ id }: { id: string }) {
  const { data: p, err } = useRead<Packet>('owner_packet_get', id); const stop = p && packetStop(p);
  const items = p?.items ?? []; const ran = useRans(items.map((b) => b.block_no));
  const run = items.length ? runOfRans(items.map((b) => ran({ no: b.block_no, machine: b.machine, run: b.run, batch_no: b.batch_no }))) ?? looseStock(p!.packet_no) : null;
  return (<Page back={`${HOME}?id=${id}`} title="Label" sub={p?.packet_no}><Err text={err} />{!p && !err && <Loading text="Loading label…" />}
    {stop ? <Empty>{stop}</Empty> : p && <LabelPaper title={p.title} pcs={p.pcs} carats={p.carats} name={`${p.packet_no} ${p.title}`} run={run} />}</Page>);
}
function QuickLabel() {
  const [title, setTitle] = useState(DEFAULT_TITLE); const [pcs, setPcs] = useState(''); const [carats, setCarats] = useState('');
  const n = typedPcs(pcs); const c = typedCarats(carats); const ready = 'ok' in n && 'ok' in c;
  return (
    <Page back={HOME} title="Quick label" sub="Not saved: only printed">
      <Card className="no-print space-y-3">
        <label className="block text-sm text-slate-700">Title<input className={`${BOX} mt-1`} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={DEFAULT_TITLE} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm text-slate-700">PCS<input className={`${BOX} mt-1 tabular-nums`} inputMode="numeric" value={pcs} onChange={(e) => setPcs(e.target.value)} placeholder="75" /></label>
          <label className="block text-sm text-slate-700">Carats<input className={`${BOX} mt-1 tabular-nums`} inputMode="decimal" value={carats} onChange={(e) => setCarats(e.target.value)} placeholder="547.055" /></label></div>
        {['err' in n && n.err, 'err' in c && c.err].filter(Boolean).map((t) => <p key={String(t)} role="alert" className="text-sm text-red-700">{t}</p>)}
      </Card>
      <LabelPaper title={title} pcs={'ok' in n ? n.ok : '0'} carats={'ok' in c ? c.ok : '0.000'} name={`${title.trim() || DEFAULT_TITLE} label`} ready={ready} />
    </Page>);
}

function Inner() {
  const { person, boot } = useSession(); const sp = useSearchParams(); const id = sp.get('id');
  if (!person || !boot) return <Loading text="Loading…" />;
  if (!isOwner(person, boot)) notFound();
  if (sp.get('quick')) return <QuickLabel />;
  if (!id) return <Packets />;
  return sp.get('add') ? <AddBlocks key={id} id={id} /> : sp.get('label') ? <PacketPrint key={id} id={id} /> : <OnePacket key={id} id={id} />;
}
export default function FinalBlocksPage() { return <Suspense fallback={<Loading text="Loading…" />}><Inner /></Suspense>; }

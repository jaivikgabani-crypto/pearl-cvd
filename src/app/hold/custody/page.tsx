'use client';
// Held pieces change hands in two stages (owner 30-12-2026, 0204). Stage 1: the operator picks held pieces, proposes OK / REJECT, weighs them
// together and hands them to Deenanath. Stage 2: the Admin / Owner checks every piece again, weighs each group and saves: one packet per group,
// OK into the OK Box or the Loading Box, REJECT into the Rejection Box, then the labels in one tap. Both stages stay on record.
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import Find from '@/components/Find';
import { PacketLabel } from '@/components/boxes/Vault';
import { LabelPaper, LOTS_PRINT_CSS } from '@/components/labels/LotLabel';
import Num from '@/components/Num';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { Button, Card, Empty, Page, Pill } from '@/components/ui';
import { NumField } from '@/components/ui/Field';
import { useReload } from '@/lib/answer';
import { boxTitle } from '@/lib/boxRole';
import type { Box } from '@/lib/boxView';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import type { HoldTag } from '@/lib/hold';
import { batchText } from '@/lib/batchName';
import { findIn } from '@/lib/search';
import { byRun, changedOf, ctDiff, type Custody, freeWhy, type Handover, heightOk, heightText, heldAfter, type Ran, ranName, splitOf, splitText, verdicts, whyOf } from '@/lib/holdCustody';
import { uuid } from '@/lib/outbox';
import { peShown } from '@/lib/peNames';
import { printDoc } from '@/lib/print';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const Tag = ({ t }: { t: HoldTag }) => <Pill tone={t === 'OK' ? 'green' : 'red'}>{t}</Pill>;
const chip = (on: boolean) => `ui-chip press min-h-11 rounded-xl px-3 font-medium ${on ? 'ui-on' : ''}`;
const textBox = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';
/** one muted line under the piece: what it was held after · its height · why */
const meta = (ran: Ran | null, height: number | null, why: string | null) => [ranName(ran), height == null ? null : `${f2(height)} mm`, why].filter(Boolean).join(' · ');

/** OK | Rej on the row itself (green / red), 40 px tall */
function OkRej({ value, onChange, label }: { value: HoldTag | null; onChange: (t: HoldTag) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-1">
      {(['OK', 'REJECT'] as const).map((t) => <Button key={t} kind={value !== t ? 'secondary' : t === 'OK' ? 'ok' : 'danger'} pressed={value === t} ariaLabel={t === 'OK' ? 'OK' : 'Reject'} onClick={() => onChange(t)} className="h-10! w-10 px-0! text-sm">{t === 'OK' ? 'OK' : 'Rej'}</Button>)}
    </div>);
}

/** the OK piece's height, on its own row: filled with the height it is known at, to check or correct (0211) */
const Height = ({ code, value, onChange }: { code: string; value: string; onChange: (v: string) => void }) =>
  <NumField className="w-24 shrink-0" label={<span className="sr-only">{code} height (mm)</span>} unit="mm" value={value} onChange={onChange} error={value && !heightOk(value) ? '0–100' : null} />;

type Free = Custody['free'][number];
const isBacklog = (p: Free) => !!p.reason?.includes('CUTOVER_BACKLOG');
/** held pieces to pick from: nothing ticked at first (owner 31-12-2026), a run ticked in one tap, the cutover backlog folded away at the bottom */
function Pick({ list, total, heldAt, on, setOn, tagOf, setTag, height }: { /** stage 2 in one go: the OK piece's height box */ height?: (p: Free) => React.ReactNode; list: Free[]; /** every free piece, also what Find hides */ total: Free[]; heldAt: Record<string, string>; on: Set<string>; setOn: (ids: string[], v: boolean) => void; tagOf: (p: Free) => HoldTag | null; setTag: (id: string, t: HoldTag) => void }) {
  const live = list.filter((p) => !isBacklog(p)), old = list.filter(isBacklog);
  // the backlog stays folded until it is asked for (or a piece of it is ticked already); "Select all" never ticks what is folded away
  const [open, setOpen] = useState<boolean | null>(null); const showOld = open ?? old.some((p) => on.has(p.cell_id));
  const main = live.length ? live : showOld ? old : []; const all = main.length > 0 && main.every((p) => on.has(p.cell_id));
  const groups = (of: Free[]) => byRun(of, heldAt).map((g) => { const ids = g.pieces.map((p) => p.cell_id); const n = ids.filter((i) => on.has(i)).length; return (
    <section key={g.key} className="surface overflow-hidden" data-run-group>
      <label className="flex min-h-11 items-center gap-2 border-b border-slate-200 bg-slate-500/5 px-2 font-semibold">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={n === ids.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length; }} aria-label={`All of ${g.run ?? peShown(g.batch, { kind: 'batch' }).code}`} onChange={() => setOn(ids, n !== ids.length)} />
        <span className="min-w-0 flex-1 truncate">{g.run ?? <PeCode no={g.batch} hint={{ kind: 'batch' }} />}</span><span className="shrink-0 text-xs font-normal text-slate-500">{n ? `${n} of ` : ''}{ids.length} pcs</span>
      </label>
      <ul className="divide-y" aria-label="Held pieces">{g.pieces.map((p) => { const sel = on.has(p.cell_id); const code = peShown(p.piece_no).code; const line = meta(null, p.height, freeWhy(p)); return (
        <li key={p.cell_id} className="flex items-center gap-1.5 px-2 py-1.5">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={sel} aria-label={`Hand over ${code}`} onChange={() => setOn([p.cell_id], !sel)} />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold"><PeCode no={p.piece_no} /></span><span className="block truncate text-xs text-slate-500" title={line} data-meta>{line}</span></span>
          </label>
          {sel && tagOf(p) === 'OK' && height?.(p)}
          {sel && <OkRej value={tagOf(p)} label={`${code} is`} onChange={(t) => setTag(p.cell_id, t)} />}
        </li>); })}</ul>
    </section>); });
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2"><p className="text-sm text-slate-600">{on.size} of {total.length} selected</p>
        <Button kind="secondary" disabled={!main.length} onClick={() => (all ? setOn(total.map((p) => p.cell_id), false) : setOn(main.map((p) => p.cell_id), true))}>{all ? 'Clear' : 'Select all'}</Button></div>
      {groups(live)}
      {old.length > 0 && <>
        <button type="button" className="press flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-left font-semibold ring-1 ring-inset ring-slate-300" aria-expanded={showOld} onClick={() => setOpen(!showOld)}>Cutover backlog ({old.length})<span aria-hidden>{showOld ? '▴' : '▾'}</span></button>
        {showOld && groups(old)}
      </>}
    </div>);
}

/** stage 1: which held pieces, the proposed split, one scale reading of all of them. `direct` (Deenanath, who receives them himself): both stages at
 *  once, the OK and REJECT groups weighed apart, under one PIN */
function HandOver({ d, who, done, boxes, direct, pick }: { /** ticked on arrival (the shortcut from the batch page) */ pick?: string | null; d: Custody; who: string; done: (id: string) => Promise<void>; boxes?: Box[] | null; direct?: boolean }) {
  const { gate, pinEl } = usePinGate();
  const [chosen, setSel] = useState<string[] | null>(null); const sel = chosen ?? pick?.split(',') ?? []; const [tags, setTags] = useState<Record<string, HoldTag>>({}); const [ct, setCt] = useState(''); const [rjCt, setRjCt] = useState(''); const [loading, setLoading] = useState(false); const [note, setNote] = useState(''); const [hs, setHs] = useState<Record<string, string>>({});
  const newIds = () => ({ handover: uuid(), ok: uuid(), reject: uuid() }); const [ids, setIds] = useState(newIds);
  const [find, setFind] = useState('');
  const shown = findIn(find, d.free, (p) => ({ texts: [p.piece_no, peShown(p.piece_no).code, p.batch_no, p.packet_no, ranName(p.ran), p.ran && batchText(p.ran.machine, p.ran.run)], ct: p.weight, h: [p.height] }));
  // when each was held, for "newest held first" (a hold at polish or at the laser is dated by that event, as hold_box does); the backlog keeps the batch order
  const [heldAt, setHeldAt] = useState<Record<string, string>>({}); const liveIds = d.free.filter((p) => !isBacklog(p)).map((p) => p.piece_id).join(',');
  useEffect(() => { if (!liveIds) return; let live = true;
    void Promise.resolve(supabase().from('piece_events').select('piece_id, at').in('event_type', ['held', 'polished', 'separated']).in('piece_id', liveIds.split(',')).order('at', { ascending: false })).then(({ data }) => {
      if (!live || !Array.isArray(data)) return; const m: Record<string, string> = {}; for (const e of data as { piece_id: string; at: string }[]) if (e.at > (m[e.piece_id] ?? '')) m[e.piece_id] = e.at; setHeldAt(m); }, () => {});
    return () => { live = false; }; }, [liveIds]);
  const picked = d.free.filter((p) => sel.includes(p.cell_id)); const tagOf = (p: Free) => tags[p.cell_id] ?? p.decision; const n = splitOf(picked.map(tagOf));
  const missing = picked.filter((p) => !tagOf(p)).length;
  const noHeight = direct ? picked.filter((p) => tagOf(p) === 'OK' && !heightOk(heightText(hs[p.cell_id], p.height))).length : 0;
  const ready = picked.length > 0 && !missing && !noHeight && (direct ? (!n.ok || Number(ct) > 0) && (!n.reject || Number(rjCt) > 0) : Number(ct) > 0);
  const setOn = (of: string[], v: boolean) => setSel(v ? [...new Set([...sel, ...of])] : sel.filter((i) => !of.includes(i)));
  const send = () => gate(direct ? `Receive ${picked.length} held pieces to the Vault` : `Hand ${picked.length} held pieces to Deenanath`, async () => {
    const pieces = picked.map((p) => ({ cell_id: p.cell_id, tag: tagOf(p) })); const words = note.trim() || null;
    const total = direct ? Math.round(((n.ok ? Number(ct) : 0) + (n.reject ? Number(rjCt) : 0)) * 1000) / 1000 : Number(ct);
    await act('hold.handover', { handover_id: ids.handover, ct: total, note: words, pieces }, who, new Date(), direct ? null : undefined);
    if (direct) await act('hold.audit', { handover_id: ids.handover, pieces: verdicts(picked, tagOf, hs), ...(n.ok ? { ok_ct: Number(ct), ok_box: loading ? 'loading' : 'ok', ok_packet_id: ids.ok } : {}),
      ...(n.reject ? { reject_ct: Number(rjCt), reject_packet_id: ids.reject } : {}), note: words }, who);
    const id = ids.handover; setIds(newIds()); setCt(''); setRjCt(''); setNote(''); setTags({}); setHs({}); setSel([]); await done(id);
  });
  if (!d.free.length) return <Empty>No held piece waits to be handed over.</Empty>;
  const box = (role: string, fallback: string) => { const b = boxes?.find((x) => x.role === role); return b ? boxTitle(b) : fallback; };
  return (
    <div className="space-y-3" data-keep-kb>
      <Find value={find} onChange={setFind} />
      {!shown.length && <Empty>No held piece here.</Empty>}
      <Pick list={shown} total={d.free} heldAt={heldAt} on={new Set(picked.map((p) => p.cell_id))} setOn={setOn} tagOf={tagOf} setTag={(id, t) => setTags((x) => ({ ...x, [id]: t }))}
        height={direct ? (p) => <Height code={peShown(p.piece_no).code} value={heightText(hs[p.cell_id], p.height)} onChange={(v) => setHs((x) => ({ ...x, [p.cell_id]: v }))} /> : undefined} />
      <Card className="space-y-3">
        <p className="font-semibold" aria-live="polite">{picked.length} piece{picked.length === 1 ? '' : 's'} · proposed {splitText(picked.map(tagOf))}</p>
        {!direct ? <Num label={`Total ct of the ${picked.length} pieces, weighed together`} ariaLabel="Total ct of the held pieces" unit="ct" value={ct} onChange={setCt} />
          : <div className="grid grid-cols-2 gap-2">
            {n.ok > 0 && <Num label={`OK ct · ${n.ok} pcs`} ariaLabel="Verified ct of the OK pieces" unit="ct" value={ct} onChange={setCt} />}
            {n.reject > 0 && <Num label={`REJECT ct · ${n.reject} pcs`} ariaLabel="Verified ct of the rejected pieces" unit="ct" value={rjCt} onChange={setRjCt} />}
          </div>}
        {direct && n.ok > 0 && <div role="group" aria-label="Box for the OK pieces" className="grid grid-cols-2 gap-2">
          <button type="button" className={chip(!loading)} aria-pressed={!loading} onClick={() => setLoading(false)}>{box('ok', 'OK Box')}</button>
          <button type="button" className={chip(loading)} aria-pressed={loading} onClick={() => setLoading(true)}>{box('loading', 'Loading Box')}</button>
        </div>}
        <label className="block text-sm font-medium">Note (optional)<input className={`${textBox} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {noHeight > 0 && <p className="text-sm text-amber-800">{noHeight} OK piece{noHeight === 1 ? ' needs its' : 's need their'} height.</p>}
        {missing > 0 && <p className="text-sm text-amber-800">{missing} piece{missing === 1 ? ' has' : 's have'} no OK / REJECT yet.</p>}
        <Button full disabled={!ready} onClick={send}>{direct ? (picked.length ? `Receive ${picked.length} piece${picked.length === 1 ? '' : 's'} directly to Vault` : 'Receive directly to Vault') : picked.length ? `Hand over ${picked.length} piece${picked.length === 1 ? '' : 's'}` : 'Hand over to Deenanath'}</Button>
      </Card>
      {pinEl}
    </div>);
}

/** stage 2: every piece again, the groups weighed, the box for the OK ones */
function Verify({ h, boxes, who, done }: { h: Handover; boxes: Box[] | null; who: string; done: (id: string) => Promise<void> }) {
  const { gate, pinEl } = usePinGate();
  const [tags, setTags] = useState<Record<string, HoldTag>>({}); const [okCt, setOkCt] = useState(''); const [rjCt, setRjCt] = useState(''); const [loading, setLoading] = useState(false); const [note, setNote] = useState(''); const [hs, setHs] = useState<Record<string, string>>({});
  const [ids] = useState(() => ({ ok: uuid(), reject: uuid() }));
  const verdict = (p: Handover['pieces'][number]) => tags[p.cell_id] ?? p.proposed;
  const n = splitOf(h.pieces.map(verdict)); const changed = changedOf(h.pieces, verdict); const diff = ctDiff(h.proposed_ct, Number(okCt), Number(rjCt), n);
  const noHeight = h.pieces.filter((p) => verdict(p) === 'OK' && !heightOk(heightText(hs[p.cell_id], p.height))).length;
  const ready = !noHeight && (!n.ok || Number(okCt) > 0) && (!n.reject || Number(rjCt) > 0);
  const boxOf = (role: string, fallback: string) => { const b = boxes?.find((x) => x.role === role); return b ? boxTitle(b) : fallback; };
  const okBox = loading ? boxOf('loading', 'Loading Box') : boxOf('ok', 'OK Box'); const rjBox = boxOf('reject', 'Rejection Box');
  const save = () => gate(`Verify ${h.pieces.length} pieces: ${n.ok} OK · ${n.reject} REJECT`, async () => {
    await act('hold.audit', { handover_id: h.id, pieces: verdicts(h.pieces, verdict, hs), ...(n.ok ? { ok_ct: Number(okCt), ok_box: loading ? 'loading' : 'ok', ok_packet_id: ids.ok } : {}),
      ...(n.reject ? { reject_ct: Number(rjCt), reject_packet_id: ids.reject } : {}), note: note.trim() || null }, who);
    await done(h.id);
  });
  return (
    <div className="space-y-3" data-keep-kb>
      <ul className="divide-y rounded-xl ring-1 ring-inset ring-slate-200" aria-label="Pieces to verify">{h.pieces.map((p) => { const code = peShown(p.piece_no).code; const v = verdict(p); const over = v !== p.proposed; const line = meta(p.ran, p.height, whyOf(p)); return (
        <li key={p.cell_id} data-changed={over || undefined} className={`flex items-center gap-2 px-2 py-1.5 ${over ? 'rounded-xl ring-2 ring-inset ring-amber-500' : ''}`}>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold"><PeCode no={p.piece_no} /></span><span className="block text-xs text-slate-500" data-meta>{line}</span></span>
          {v === 'OK' && <Height code={code} value={heightText(hs[p.cell_id], p.height)} onChange={(x) => setHs((m) => ({ ...m, [p.cell_id]: x }))} />}
          <OkRej value={v} label={`${code} verified`} onChange={(t) => setTags((x) => ({ ...x, [p.cell_id]: t }))} />
        </li>); })}</ul>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-500/5 p-3 text-sm" aria-label="Proposed and verified" role="group">
        <div><p className="text-xs text-slate-500">Proposed · {h.proposed_by}</p><p className="font-semibold">{splitText(h.pieces.map((p) => p.proposed))}</p><p className="tabular-nums">{f2(h.proposed_ct)} ct</p></div>
        <div><p className="text-xs text-slate-500">Verified · you</p><p className="font-semibold">{n.ok} OK · {n.reject} REJECT</p>
          <p className="tabular-nums">{ready ? `${f2((n.ok ? Number(okCt) : 0) + (n.reject ? Number(rjCt) : 0))} ct` : '— ct'}{diff && <span className="font-semibold text-amber-800"> ({diff})</span>}</p></div>
        {changed.length > 0 && <ul className="col-span-2 space-y-0.5 text-amber-800" aria-label="Changed pieces">{changed.map((p) => <li key={p.cell_id}><PeCode no={p.piece_no} />: {p.proposed} → {verdict(p)}</li>)}</ul>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {n.ok > 0 && <Num label={`OK ct · ${n.ok} pcs`} ariaLabel="Verified ct of the OK pieces" unit="ct" value={okCt} onChange={setOkCt} />}
        {n.reject > 0 && <Num label={`REJECT ct · ${n.reject} pcs`} ariaLabel="Verified ct of the rejected pieces" unit="ct" value={rjCt} onChange={setRjCt} />}
      </div>
      {n.ok > 0 && <div role="group" aria-label="Box for the OK pieces" className="grid grid-cols-2 gap-2">
        <button type="button" className={chip(!loading)} aria-pressed={!loading} onClick={() => setLoading(false)}>{boxOf('ok', 'OK Box')}</button>
        <button type="button" className={chip(loading)} aria-pressed={loading} onClick={() => setLoading(true)}>{boxOf('loading', 'Loading Box')}</button>
      </div>}
      <p className="text-sm text-slate-600">{[n.ok > 0 && `OK packet → ${okBox}`, n.reject > 0 && `REJECT packet → ${rjBox}`].filter(Boolean).join(' · ')}</p>
      <label className="block text-sm font-medium">Note (optional)<input className={`${textBox} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {noHeight > 0 && <p className="text-sm text-amber-800">{noHeight} OK piece{noHeight === 1 ? ' needs its' : 's need their'} height.</p>}
      <Button full disabled={!ready} onClick={save}>Verify and make the packet{n.ok > 0 && n.reject > 0 ? 's' : ''}</Button>
      {pinEl}
    </div>);
}

function Pending({ h, boxes, who, verifies, takesBack, done }: { h: Handover; boxes: Box[] | null; who: string; verifies: boolean; takesBack: boolean; done: (id: string) => Promise<void> }) {
  const { gate, pinEl } = usePinGate(); const [open, setOpen] = useState(false); const [back, setBack] = useState(false); const [why, setWhy] = useState('');
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0"><b>{h.pieces.length} pieces · {splitText(h.pieces.map((p) => p.proposed))}</b>
          {heldAfter(h.pieces) && <span className="block text-sm font-medium" data-held-after>{heldAfter(h.pieces)}</span>}
          <span className="block text-sm text-slate-600">proposed by {h.proposed_by} · {when(h.proposed_at)} · {f2(h.proposed_ct)} ct{h.note ? ` · ${h.note}` : ''}</span></p>
        <span className="shrink-0 whitespace-nowrap"><Pill tone="amber">With Deenanath</Pill></span>
      </div>
      {!open && <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label="Pieces handed over">{h.pieces.map((p) => <li key={p.cell_id} className="flex items-center gap-1"><PeCode no={p.piece_no} /> <Tag t={p.proposed} /></li>)}</ul>}
      {verifies ? (open ? <Verify h={h} boxes={boxes} who={who} done={done} /> : <Button full onClick={() => setOpen(true)}>Receive and verify</Button>)
        : <p className="text-sm text-slate-600">An Admin or the Owner verifies it, signed in on this phone.</p>}
      {takesBack && (!back ? <Button kind="ghost" full onClick={() => setBack(true)}>Take back…</Button> : <div className="space-y-2" data-keep-kb>
        <label className="block text-sm font-medium">Why is it taken back?<input autoFocus className={`${textBox} mt-1`} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        <Button kind="danger" full disabled={!why.trim()} onClick={() => gate('Take the handover back', async () => { await act('hold.handover_cancel', { handover_id: h.id, reason: why.trim() }, who); await done(h.id); })}>Take the handover back</Button>
      </div>)}
      {pinEl}
    </Card>);
}

/** a closed handover: what was proposed, what was verified, the packets and their labels */
function Closed({ h, boxes, shown, show }: { h: Handover; boxes: Box[] | null; shown: boolean; show: () => void }) {
  if (h.status === 'cancelled') return <Card className="no-print text-sm text-slate-600">{h.pieces.length} piece{h.pieces.length === 1 ? '' : 's'} handed over by {h.proposed_by} · taken back by {h.cancelled_by} · {when(h.cancelled_at)}: {h.cancel_reason}</Card>;
  const changed = h.pieces.filter((p) => p.final && p.final !== p.proposed); const n = splitOf(h.pieces.map((p) => p.final));
  const diff = ctDiff(h.proposed_ct, h.ok_ct, h.reject_ct, n); const packets = h.packets ?? [];
  const measured = h.pieces.map((p) => ({ ...p, height: p.final_height ?? p.height }));
  const labels = packets.map((k) => boxes?.find((b) => b.id === k.box_id)).filter((b): b is Box => !!b);
  return (
    <Card className={shown ? 'space-y-2 print:m-0! print:space-y-0! print:border-0! print:bg-transparent! print:p-0! print:shadow-none!' : 'no-print space-y-2'}>
      <div className="no-print space-y-2">
        {heldAfter(measured) && <p className="font-medium" data-held-after>{heldAfter(measured)}</p>}
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div><p className="text-xs text-slate-500">Proposed · {h.proposed_by} · {when(h.proposed_at)}</p><p className="font-semibold">{splitText(h.pieces.map((p) => p.proposed))}</p><p className="tabular-nums">{f2(h.proposed_ct)} ct</p></div>
          <div><p className="text-xs text-slate-500">Verified · {h.verified_by} · {when(h.verified_at)}</p><p className="font-semibold">{n.ok} OK · {n.reject} REJECT</p>
            <p className="tabular-nums">{f2(Number(h.ok_ct ?? 0) + Number(h.reject_ct ?? 0))} ct{diff && <span className="font-semibold text-amber-800"> ({diff})</span>}</p></div>
        </div>
        {changed.length > 0 && <ul className="space-y-0.5 text-sm text-amber-800" aria-label="Changed pieces">{changed.map((p) => <li key={p.cell_id}><PeCode no={p.piece_no} />: {p.proposed} → {p.final}</li>)}</ul>}
        <ul className="space-y-1 text-sm" aria-label="Packets made">{packets.map((k) => <li key={k.box_id} className="flex flex-wrap items-center gap-x-2">
          <span className="w-full font-semibold" data-held-after>{heldAfter(measured.filter((p) => p.final === k.tag))}</span>
          <Link href={`/packet?id=${k.box_id}`} className="underline"><PeCode no={k.box_no} /></Link><Tag t={k.tag} /><span>{k.pcs} pcs · {f2(k.ct)} ct · {k.vault_name ?? k.vault_no}</span></li>)}</ul>
        {!shown && boxes && labels.length > 0 && <Button kind="secondary" full onClick={show}>Show the packet label{labels.length === 1 ? '' : 's'}</Button>}
      </div>
      {shown && labels.length > 0 && <>
        <div className="no-print"><Button full onClick={() => void printDoc({ name: `Packet ${packets.map((k) => k.box_no).join(' ')}`, w: 62, h: 28.9, pages: '.label' })}>Print packet label{labels.length === 1 ? '' : 's'} · {labels.length}</Button>
          <p className="mt-1 text-xs text-slate-500">Brother 62 × 28.9 mm · margins None · scale 100%</p></div>
        <div className="space-y-3 print:space-y-0" data-labels>{labels.map((b) => <LabelPaper key={b.id}><PacketLabel b={b} qr={b.box_no} code={peShown(b.box_no).code} chocolate={null} held={measured.filter((p) => p.final === packets.find((k) => k.box_id === b.id)?.tag).map((p) => ({ ran: p.ran, height: p.height, why: whyOf(p) }))} /></LabelPaper>)}</div>
      </>}
    </Card>);
}

export default function HoldCustodyPage() {
  const { person, boot, can, online } = useSession();
  const owner = isOwner(person, boot); const verifies = !!person && (owner || person.role === 'admin'); // Deenanath (Admin) receives and never hands over (owner 31-12-2026): what nobody handed over he takes straight into the Vault
  const hands = !verifies && can('floor.start_cycle'); const direct = !owner && person?.role === 'admin' && can('floor.start_cycle'); const sees = verifies || hands;
  const list = useReload<Custody>(online && sees && person ? `hold_custody:${person.personId}` : null, () => supabase().rpc('hold_custody'));
  const board = useReload<Box[]>(online && verifies ? 'box_board' : null, () => supabase().rpc('box_board'));
  const [shown, setShown] = useState<string | null>(null);
  // Deenanath's shortcut from the batch page (?pick=cells): those come ticked, their section first. Read once the address is there
  const pick = useSyncExternalStore(() => () => {}, () => new URLSearchParams(location.search).get('pick'), () => null);
  const done = async (id: string) => { setShown(id); await board.reload(); await list.reload(); };
  if (!sees) return <Page back title="Hold handover"><Empty>Operators hand held pieces over here; an Admin or the Owner verifies them.</Empty></Page>;
  const d = list.data; const who = person!.id;
  const pending = d?.handovers.filter((h) => h.status === 'pending') ?? []; const closed = d?.handovers.filter((h) => h.status !== 'pending') ?? [];
  const open = shown ?? closed.find((h) => h.status === 'verified')?.id ?? null;
  return (
    <Page back title="Hold handover" sub={d ? (verifies ? `${pending.length} to verify · ${d.free.length} not handed over` : `${d.free.length} to hand over · ${pending.length} with Deenanath`) : online ? 'Loading…' : 'Needs internet'}>
      <style>{LOTS_PRINT_CSS}</style>
      {list.err && <p className="no-print rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">Could not read the list. Check the internet and open it again.</p>}
      {d && <div className="flex flex-col gap-6 print:block">
        {verifies && !pending.length && <p className="no-print text-sm text-slate-600">Nothing handed over waits to be verified.</p>}
        {pending.length > 0 && <section className="no-print space-y-3" aria-label={verifies ? 'Incoming to verify' : 'With Deenanath'}><h2 className="font-semibold">{verifies ? 'Incoming to verify' : 'With Deenanath'}</h2>
          {pending.map((h) => <Pending key={h.id} h={h} boxes={board.data} who={who} verifies={verifies} takesBack={h.proposed_by_id === person!.personId || verifies || person!.role === 'supervisor'} done={done} />)}</section>}
        {hands && <section className="no-print space-y-3" aria-label="Hand over"><h2 className="font-semibold">Hand over held pieces</h2><HandOver d={d} who={who} done={list.reload} /></section>}
        {verifies && <Link href="/hold" className="no-print flex min-h-11 items-center text-sm font-semibold underline">Vault hold stock ›</Link>}
        {direct && d.free.length > 0 && <section className={`no-print space-y-3 ${pick ? '-order-1' : ''}`} aria-label="Not handed over"><h2 className="font-semibold">Not handed over: receive directly</h2><HandOver d={d} who={who} done={done} boxes={board.data} direct pick={pick} /></section>}
        {closed.length > 0 && <section className="space-y-3 print:m-0! print:space-y-0" aria-label="Closed handovers"><h2 className="no-print font-semibold">Verified and taken back</h2>
          {closed.map((h) => <Closed key={h.id} h={h} boxes={verifies ? board.data : null} shown={open === h.id} show={() => setShown(h.id)} />)}</section>}
        {!pending.length && !closed.length && !hands && !(direct && d.free.length) && <Empty>Nothing has been handed over yet.</Empty>}
      </div>}
    </Page>);
}

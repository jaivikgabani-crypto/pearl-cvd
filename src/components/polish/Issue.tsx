'use client';
// Issue to polish (owner 05-12-2026), laid out like the laser: pick pieces (a batch waiting after its cycle, or scan seeds / blocks from stock),
// choose the side for the whole job, change it per piece where it differs (e.g. 9 × growth side, 1 × both sides), who takes it, one PIN.
// Growth side is the usual after a cycle; thin seed plates from stock default to both sides; seed side when the seed side is dull.
import { peShown, peText } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { useMemo, useState } from 'react';
import Issued from '@/components/Issued';
import { ScanSheet } from '@/components/Scanner';
import { TwoSignOff } from '@/components/SignOff';
import RosterPicker from '@/components/RosterPicker';
import { type Roster, type SizeKey } from '@/lib/peCode';
import { useTouch } from '@/lib/device';
import { act, type Batch, batchTitle, type Pieces } from '@/lib/floor';
import { layoutVer } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import { SIDES, type Side, sidesText } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';
import { numMatch } from '@/lib/numMatch';
import { batchName, nameMatch, batchText } from '@/lib/batchName';
import PacketPicker from '@/components/PacketPicker';
import { dropPacketCodes, issueLabels, type PBox, type PItem, usePacketBoard, usePacketCodes } from '@/lib/packets';

interface Pick { key: string; batch_id: string | null; batch_no: string | null; /** machine + run (owner 10-12-2026) */ name?: string | null; cell_no: number | null; type: 'seed' | 'block'; piece_id: string | null;
  /** the numbers it was picked with (0153) */ ver?: number; no: string; code: string | null; before: number | null; side: Side | null /* null = the job's side */ }
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** batch pieces that can go now (not held) */
function batchPicks(b: Batch): Pick[] {
  const now = b.now_heights ?? b.last_cycle?.final_heights ?? {};
  return [...b.cells].sort((x, y) => x.cell_no - y.cell_no).map((c) => ({ key: `${b.id}:${c.cell_no}`, batch_id: b.id, batch_no: b.batch_no, name: b.ident_run ? batchTitle(b) : null, cell_no: c.cell_no,
    type: c.piece_type, piece_id: c.piece_id ?? null, ver: layoutVer(b), no: c.piece_no, code: null, before: now[String(c.cell_no)] ?? null, side: null }));
}

export default function PolishIssue({ waiting, pieces, preselect, done, ghantis = [] }: { waiting: Batch[]; pieces: Pieces | null; preselect?: string | null; done: () => void; ghantis?: Roster[] }) {
  const DK = `polish-issue:${preselect ?? 'any'}`;   // form draft on this phone (owner 16-12-2026)
  const { person, boot } = useSession(); const touch = useTouch();
  const [jobSide, setJobSide] = useDraftState<Side>(DK, 'jobSide', 'growth');
  const [issued, setIssued] = useState<{ ids: string[]; what: string; labels?: ReturnType<typeof issueLabels>['labels'] } | null>(null);   // challan offer after issue (owner 09-12-2026)
  // packet-based handover (owner 20-12-2026): pick a whole packet or some of its blocks; a partial issue splits it into -A / -B
  const packets = usePacketBoard(); const pcodes = usePacketCodes((packets ?? []).map((b) => b.id));
  const [fromPkt, setFromPkt] = useState<Record<string, { box: PBox; ids: string[] }>>({});
  const [pickedAll, setPicked] = useDraftState<Pick[]>(DK, 'picked', () => { const b = waiting.find((x) => x.id === preselect); return b ? batchPicks(b) : []; });
  // a pick from before the numbers of its batch changed is dropped: pick it again by its new number
  const picked = pickedAll.filter((p) => { const b = p.batch_id ? waiting.find((x) => x.id === p.batch_id) : null; return !b || layoutVer(b) === (p.ver ?? 0); });
  const [q, setQ] = useState(''); const [toPick, setTo] = useDraftState(DK, 'to', ''); const [notes, setNotes] = useDraftState(DK, 'notes', '');
  const [err, setErr] = useState<string | null>(null); const [scan, setScan] = useState(false); const [signing, setSigning] = useState(false);
  const [ghanti, setGhanti] = useDraftState(DK, 'ghanti', ''); const [override, setOverride] = useDraftState(DK, 'override', '');
  const eff = (p: Pick): Side => p.side ?? jobSide;
  const taken = new Set(picked.map((p) => p.key));

  const stock = useMemo(() => [
    ...(pieces?.blocks ?? []).map((r) => ({ type: 'block' as const, r })), ...(pieces?.seeds ?? []).map((r) => ({ type: 'seed' as const, r }))], [pieces]);
  const stockPick = (type: 'seed' | 'block', r: (typeof stock)[number]['r']): Pick => ({ key: `s:${r[0]}`, batch_id: null, batch_no: null, name: r[8] || r[9] ? batchName(r[8], r[9]) : null, cell_no: null, type, piece_id: r[0],
    no: r[1], code: shortCode(type, r[2]), before: r[6], side: type === 'seed' && jobSide === 'growth' ? 'both' : null });   // thin seed plates: both sides
  const results = useMemo(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const code = fromShortCode(q).toLowerCase();
    const cells = waiting.flatMap(batchPicks).filter((p) => !taken.has(p.key) && (p.no.toLowerCase().includes(t) || (p.batch_no ?? '').toLowerCase().includes(t) || (p.name ?? '').toLowerCase().replace(/[\s/-]+/g, ' ').includes(t.replace(/[\s/-]+/g, ' ')) || (p.code ?? '').toLowerCase() === t || numMatch(q, p.before))).slice(0, 15);
    const st = stock.filter(({ r }) => !taken.has(`s:${r[0]}`) && ((/[a-z]/i.test(q) && !!(r[8] || r[9]) && nameMatch(q, batchText(r[8], r[9]))) || r[1].toLowerCase().includes(t) || r[2] === q.trim() || r[1].toLowerCase() === code
      || (shortCode('block', r[2]) ?? '').toLowerCase() === t || (shortCode('seed', r[2]) ?? '').toLowerCase() === t || numMatch(q, r[3], r[4], r[5], r[6]))).slice(0, 20).map(({ type, r }) => stockPick(type, r));
    return [...cells, ...st];
  }, [q, waiting, stock, picked, jobSide]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pickPacket = (box: PBox, items: PItem[]) => {
    const list = items.filter((i) => !taken.has(`s:${i.id}`)).map((i): Pick => ({ key: `s:${i.id}`, batch_id: null, batch_no: null, name: i.machine || i.run ? batchName(i.machine, i.run) : null, cell_no: null,
      type: 'block', piece_id: i.id, no: i.no, code: i.code, before: i.height, side: null }));
    add(list); setFromPkt((f) => ({ ...f, [box.id]: { box, ids: [...new Set([...(f[box.id]?.ids ?? []), ...list.map((x) => x.piece_id!)])] } })); setQ('');
  };
  const add = (p: Pick | Pick[]) => setPicked((x) => [...x, ...(Array.isArray(p) ? p : [p]).filter((y) => !x.some((z) => z.key === y.key))]);
  const addScanned = (raw: string) => {
    const v = normalizeScan(raw), up = v.toUpperCase(), code = fromShortCode(v);
    const cell = waiting.flatMap(batchPicks).find((p) => p.no.toUpperCase() === up || p.no === code);
    const st = stock.find(({ r }) => r[2] === v || r[1].toUpperCase() === up || r[1] === code || (shortCode(stock.find((s) => s.r === r)!.type, r[2]) ?? '').toUpperCase() === up);
    const p = cell ?? (st ? stockPick(st.type, st.r) : null);
    if (!p) return { ok: false, text: `${raw}: not in stock or in a batch waiting for polish` };
    if (taken.has(p.key)) return { ok: false, text: `${peShown(p.no).code} is already in the list` };
    add(p); return { ok: true, text: `Added ${peText(peShown(p.no))}` };
  };
  if (!person || !boot) return null;

  const groups = [...new Set(picked.map((p) => p.batch_id ?? ''))];
  // owner 19-12-2026: only polish people take pieces to polish (the owner never)
  const workers = staffFor(boot, ['polish']); const to = pickedOr(workers, toPick);
  const summary = picked.length ? sidesText(picked.map(eff)) : '';
  const plainAdmin = person.role === 'admin' && !boot.people.find((p) => p.id === person.personId)?.owner;
  const go = () => {
    setErr(null);
    if (!picked.length) return setErr('Add at least one piece.');
    if (!to) return setErr('Choose who takes it to polish.');
    setSigning(true);
  };
  const send = async (taker: string | null) => {
    const toName = staffName(boot, taker); const ids: string[] = [];
    for (const g of groups) {   // one polish job per batch, and one for the stock pieces
      const list = picked.filter((p) => (p.batch_id ?? '') === g);
      const view = { batch_no: list[0].batch_no, to: toName, pieces: list.map((p, k) => ({ cell_no: p.cell_no ?? k + 1, type: p.type, piece_id: p.piece_id, no: p.no, code: p.code,
        side: eff(p), before: p.before, after: null, held: false, reason: null })) };
      const base = { job_id: uuid(), side: jobSide, issued_to: taker, notes: notes.trim() || null, count: list.length, summary: sidesText(list.map(eff)), view,
        ghanti_id: ghanti || null, override_reason: override.trim() || null };
      if (g) {
        const b = waiting.find((x) => x.id === g)!; const all = b.cells.length === list.length;
        await act('polish.issue', { ...base, batch_id: g, layout_version: list[0].ver ?? 0, batch_no: list[0].batch_no, cells: all ? [] : list.map((p) => p.cell_no),
          piece_sides: Object.fromEntries(list.filter((p) => eff(p) !== jobSide).map((p) => [String(p.cell_no), eff(p)])) }, person.id, undefined, undefined, { draft: DK });
      } else {
        await act('polish.issue', { ...base, batch_id: null, pieces: list.map((p) => ({ piece_type: p.type, piece_id: p.piece_id, side: eff(p) })) }, person.id, undefined, undefined, { draft: DK });
      }
      ids.push(base.job_id);
    }
    const live = Object.fromEntries(Object.entries(fromPkt).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => picked.some((p) => p.piece_id === id)) }]));
    const { splits, labels } = issueLabels(live, pcodes);
    for (const sp of splits) { try { await act('packet.split', sp, person.id); } catch { /* the issue is saved; the packet keeps its old letter */ } }
    dropPacketCodes(splits.map((x) => x.box_id));
    setSigning(false);
    setIssued({ labels, ids, what: `${picked.length} pcs to ${staffName(boot, to) ?? toName ?? ''}${ids.length > 1 ? ` · ${ids.length} jobs` : ''}` });
  };

  if (issued) return <Issued type="polish" ids={issued.ids} what={issued.what} done={done} labels={issued.labels} />;
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-semibold">Side for the whole job</h2>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Side for the whole job">{SIDES.map((s) => (
          <button key={s.v} type="button" onClick={() => setJobSide(s.v)} aria-pressed={jobSide === s.v}
            className={`min-h-16 rounded-2xl border p-2 text-left transition-colors ${jobSide === s.v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>
            <span className="block font-semibold leading-tight">{s.label}</span><span className="text-[11px] leading-tight opacity-75">{s.hint}</span></button>))}</div>
        <p className="mt-2 text-xs text-slate-500">A piece that needs a different side: change it in the list below.</p>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex gap-2">
          <input className={input} placeholder="Scan, or type seed / block no., carat or size" aria-label="Search pieces" value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { e.preventDefault(); const r = addScanned(q); if (r.ok) setQ(''); else setErr(r.text); } }} />
          {touch && <button type="button" onClick={() => setScan(true)} className="h-12 shrink-0 rounded-xl bg-slate-900 px-4 text-white" aria-label="Scan with camera">📷 Scan</button>}
        </div>
        <PacketPicker q={q} packets={packets} codes={pcodes} taken={new Set(picked.map((p) => p.piece_id ?? ''))} onPick={pickPacket} />
        {results.length > 0 && <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((r) => <li key={r.key}><button className="min-h-14 w-full px-3 py-2 text-left" onClick={() => { add(r); setQ(''); }}>
            <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white ${r.type === 'seed' ? 'bg-emerald-700' : 'bg-violet-600'}`}>{r.type}</span>
            <PeCode no={r.no} /><span className="block text-xs text-slate-500">{r.batch_no ? `${r.name ? `${r.name} · ` : ''}${r.batch_no} · piece ${r.cell_no}` : 'stock'} · {f2(r.before)} mm</span></button></li>)}
        </ul>}
        {q.trim().length >= 2 && !results.length && <p className="mt-2 text-sm text-slate-500">No seed / block in stock or in a waiting batch matches.</p>}
        <WaitingBatches list={waiting.filter((b) => !picked.some((p) => p.batch_id === b.id))} onAdd={(b) => add(batchPicks(b))} />

        {picked.length > 0 && <ul className="mt-3 divide-y divide-slate-100" aria-label="Pieces to polish">{picked.map((p) => (
          <li key={p.key} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 text-sm"><PeCode no={p.no} />
              <span className="block text-xs text-slate-500">{p.batch_no ? `${p.name ? `${p.name} · ` : ''}${p.batch_no} · ${p.cell_no}` : `${p.name ? `${p.name} · ` : ''}stock ${p.type}`} · {f2(p.before)} mm</span></span>
            <span className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200" role="group" aria-label={`Side for ${peShown(p.no).code}`}>{SIDES.map((s) => (
              <button key={s.v} type="button" aria-pressed={eff(p) === s.v} onClick={() => setPicked((x) => x.map((y) => (y.key === p.key ? { ...y, side: s.v === jobSide ? null : s.v } : y)))}
                className={`h-10 px-2 text-xs font-semibold ${eff(p) === s.v ? (s.v === jobSide ? 'bg-slate-900 text-white' : 'bg-amber-700 text-white') : 'bg-white text-slate-600'}`}>
                {s.v === 'growth' ? 'Growth' : s.v === 'seed' ? 'Seed' : 'Both'}</button>))}</span>
            <button className="h-10 w-9 shrink-0 text-red-600" onClick={() => setPicked((x) => x.filter((y) => y.key !== p.key))} aria-label={`Remove ${peShown(p.no).code}`}>✕</button>
          </li>))}</ul>}
        <p className="mt-2 text-sm font-semibold" aria-live="polite">{picked.length} pcs{summary ? ` · ${summary}` : ''}{groups.length > 1 ? ` · ${groups.length} jobs` : ''}</p>
      </section>

      {/* ghanti (owner 19-12-2026, PR #3): guidance only; size from the batch's seed size */}
      <RosterPicker label="Ghanti" list={ghantis} procs={[...new Set(picked.map((p) => (p.type === 'seed' ? 'Seed' : 'Block')))]}
        sizes={[...new Set(picked.map((p) => { const sz = Number(waiting.find((b) => b.id === p.batch_id)?.seed_size); return (sz ? (Math.abs(sz - 20) <= 1.5 ? '20x20' : Math.abs(sz - 10) <= 1.5 ? '10x10' : 'other') : null) as SizeKey | null; }))]}
        value={ghanti} onChange={setGhanti} />
      {plainAdmin && <details className="rounded-2xl bg-white p-4 shadow-sm"><summary className="cursor-pointer text-sm font-medium text-slate-600">Admin override (pieces not faced)</summary>
        <p className="mt-2 text-xs text-slate-500">Only faced pieces go to polish. Give a reason to send unfaced pieces; it is logged with your PIN.</p>
        <input className={`${input} mt-2`} placeholder="Override reason" aria-label="Override reason" value={override} onChange={(e) => setOverride(e.target.value)} /></details>}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <select className={input} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Given to">
          <option value="">{workers.length ? 'Given to (polish)…' : 'No active polish person: add one in Admin → People'}</option>
          {workers.map((o) => <option key={o.id} value={o.id}>{o.name}{o.role === 'polish' ? ' · polish' : ''}</option>)}
        </select>
        <input className={input} placeholder="Note (optional)" aria-label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>
      {scan && <ScanSheet count={picked.length} onCode={addScanned} onClose={() => setScan(false)} />}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Send {picked.length} pcs to polish · PIN</button>
      {signing && <TwoSignOff first={{ title: 'Taken by (polish)', signer: to, allowedRoles: ['polish'] }} second={{ title: 'Handed over by (lab)' }} onCancel={() => setSigning(false)}
        onSigned={async (taker) => send(taker?.id ?? to)} />}
    </div>);
}

/** "Waiting for polish" (floor 21-12-2026: 16+ batches were a wall of pills above the search): search + scan stay at the top of the card;
 *  this is a folded list under it, open by itself only for a few batches, one slim row per batch in a scrolling box */
function WaitingBatches({ list, onAdd }: { list: Batch[]; onAdd: (b: Batch) => void }) {
  const [open, setOpen] = useState<boolean | null>(null);
  if (!list.length) return null;
  const shown = open ?? list.length <= 4;
  return (
    <div className="mt-3 rounded-xl border border-slate-200">
      <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-medium text-slate-700">
        <span>Waiting for polish · add a whole batch <span className="text-slate-500">({list.length})</span></span><span aria-hidden className="text-slate-500">{shown ? '▴' : '▾'}</span></button>
      {shown && <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto border-t border-slate-200" aria-label="Batches waiting for polish">{list.map((b) => (
        <li key={b.id}><button type="button" onClick={() => onAdd(b)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm active:bg-slate-100">
          <span className="font-semibold text-sky-700" aria-hidden>+</span><span className="min-w-0 flex-1 truncate font-medium text-slate-800">{batchTitle(b)}</span>
          <span className="shrink-0 tabular-nums text-slate-500">{b.cells.length} pcs</span></button></li>))}</ul>}
    </div>);
}

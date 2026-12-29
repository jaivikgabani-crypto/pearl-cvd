'use client';
// Laser work waits here before polish gets it (owner 27-12-2026, 0179): the approver checks pieces, ct, heights and photo, says which side is polished,
// holds what must not go (each with its own ct, so the ct of the packet stays right) and signs. Any Shift Incharge or Admin may, never who sent it.
import { useState } from 'react';
import HoldPick from '@/components/HoldPick';
import EnteringCt from '@/components/EnteringCt';
import { ctFor, ctValue, lotKey } from '@/lib/enteringCt';
import { PeCode } from '@/components/PeCode';
import { Button } from '@/components/ui';
import type { Handover, SendItem } from '@/lib/handover';
import { type HoldTag, holdText } from '@/lib/hold';
import { clean } from '@/components/laser/HeightTable';
import { useNumKeys } from '@/lib/numkeys';
import { type Side, SIDES } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';

interface Hold { tag: HoldTag | null; why: string; ct: string }
const um = (mm: number | null | undefined) => (mm == null ? '—' : String(Math.round(Number(mm) * 1000)));
/** what the approval still needs, or null; `items` = the pieces of this lot */
export function approveProblem(side: Side | null, to: string, items: SendItem[], holds: Record<string, Hold>, /** the ct going to polish (0194); null = not entered */ ct?: number | null): string | null {
  const name = (x: SendItem) => (x.cell_no ? `Piece ${x.cell_no}` : x.no);
  if (!side) return 'Choose the side to polish: Growth, Seed or Both.';
  for (const x of items) { const h = holds[x.id]; if (!h) continue; if (!h.tag || !h.why.trim()) return `${name(x)}: say OK or REJECT, and why it is held.`; if (!(Number(x.weight) > 0) && !(Number(h.ct) > 0)) return `${name(x)}: weigh it on its own, so the ct of the rest stays right.`; }
  if (items.length && items.every((x) => holds[x.id])) return 'Every piece is held: turn the lot back instead.';
  if (!to) return 'Choose who takes it to polish.';
  return ct === null ? 'Enter the weight going to polish (ct).' : null;
}
export default function Approve({ h, go, reject }: { h: Handover; go: (x: Record<string, unknown>, title: string) => void; reject: () => void }) {
  const { boot } = useSession(); const nk = useNumKeys(); const workers = staffFor(boot, ['polish']);
  const [side, setSide] = useState<Side | null>(h.side ?? null); const [who, setWho] = useState(h.polish_to ?? ''); const to = pickedOr(workers, who); const [note, setNote] = useState('');
  const [holds, setHolds] = useState<Record<string, Hold>>({}); const [err, setErr] = useState<string | null>(null);
  const items = (h.send?.items ?? []).filter((x) => !x.rest && x.piece_id && h.pieces?.some((p) => p.no === x.no)); const held = items.filter((x) => holds[x.id]); const n = items.length - held.length;
  // what goes to polish (0194): the laser's weight of the lot less the held pieces, or as weighed now
  const heldCt = held.reduce((s, x) => s + (Number(x.weight) || Number(holds[x.id].ct) || 0), 0); const lot = Number(h.send?.weight) - heldCt;
  const known = lot > 0 ? String(Math.round(lot * 1e4) / 1e4) : ''; const key = lotKey(held.map((x) => `${x.id}:${holds[x.id].ct}`));
  const [typedCt, setTypedCt] = useState<{ key: string; v: string }>({ key: '', v: '' }); const value = ctFor(typedCt, key, known); const ct = ctValue(value);
  const set = (id: string, v: Partial<Hold> | null) => { setErr(null); setHolds((s) => { const c = { ...s }; if (v) c[id] = { ...(c[id] ?? { tag: null, why: '', ct: '' }), ...v }; else delete c[id]; return c; }); };
  const chip = (on: boolean) => `min-h-12 rounded-xl border-2 px-2 text-sm font-semibold ${on ? 'ui-picked' : 'border-slate-300 bg-white text-slate-800'}`;
  const send = () => { const bad = approveProblem(side, to, items, holds, ct); setErr(bad); if (bad) return; const name = staffName(boot, to);
    go({ release: true, total_ct: ct, side, to_person: to, to_name: name, count: n, note: note.trim() || null, holds: held.map((x) => ({ id: x.piece_id, reason: holdText(holds[x.id].tag!, holds[x.id].why), ...(Number(x.weight) > 0 ? {} : { weight: Number(holds[x.id].ct) }) })) }, `Approve ${n} pcs for polish`); };
  return (
    <div className="mt-3 space-y-4">
      <section aria-label="Pieces to approve">
        <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto_4rem] items-center gap-2 border-b border-slate-200 pb-1 text-xs font-semibold text-slate-600"><span>Sr #</span><span>Piece</span><span>µm before → after</span><span /></div>
        <ul className="divide-y divide-slate-100">{items.map((x, k) => { const w = holds[x.id]; return (
          <li key={x.id} className="space-y-2 py-1.5">
            <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto_4rem] items-center gap-2 text-sm"><b className="tabular-nums">{x.cell_no ?? k + 1}</b><span className="min-w-0"><PeCode no={x.no} />{x.weight != null && <span className="block text-xs tabular-nums text-slate-600">{Number(x.weight).toFixed(3)} ct</span>}</span>
              <span className="whitespace-nowrap text-right font-semibold tabular-nums">{um(x.before)} → {um(x.after)}</span>
              <button type="button" aria-pressed={!!w} onClick={() => set(x.id, w ? null : {})} aria-label={`Hold piece ${x.cell_no ?? k + 1}`} className={`press h-11 rounded-lg text-xs font-semibold ${w ? 'bg-red-600 text-white' : 'text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{w ? 'On hold' : 'Hold'}</button></div>
            {w && <div className="space-y-2 rounded-xl bg-red-500/5 p-3"><HoldPick value={w.tag} onChange={(tag) => set(x.id, { tag })} label="Held piece is" />
              <input value={w.why} onChange={(e) => set(x.id, { why: e.target.value })} maxLength={80} placeholder="Why? e.g. crack" aria-label="Why is it held" className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" />
              {!(Number(x.weight) > 0) && <label className="block text-sm font-medium">Its own ct<input {...nk} value={w.ct} onChange={(e) => set(x.id, { ct: clean(e.target.value) })} aria-label="Held piece ct" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 tabular-nums" /></label>}
              <p className="text-xs text-slate-600">It goes to the Lab Office Vault, not to polish.</p></div>}
          </li>); })}</ul>
      </section>
      <section className="space-y-2"><h3 className="text-sm font-semibold">Side to polish</h3>
        <div role="group" aria-label="Side to polish" className="grid grid-cols-3 gap-2">{SIDES.map((x) => <button key={x.v} type="button" aria-pressed={side === x.v} onClick={() => { setErr(null); setSide(x.v); }} className={chip(side === x.v)}>{x.label}</button>)}</div></section>
      {workers.length !== 1 && <section className="space-y-2"><h3 className="text-sm font-semibold">Who takes it to polish</h3>
        {workers.length ? <div role="group" aria-label="Who takes it to polish" className="flex flex-wrap gap-2">{workers.map((x) => <button key={x.id} type="button" aria-pressed={to === x.id} onClick={() => { setErr(null); setWho(x.id); }} className={`${chip(to === x.id)} px-4`}>{x.name}</button>)}</div>
          : <p className="text-sm text-amber-900">No active polish person: add one in Admin → People.</p>}</section>}
      <EnteringCt value={value} known={known} onChange={(v) => { setErr(null); setTypedCt({ key, v }); }} />
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="Note for polish (optional)" aria-label="Note for polish" className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" />
      {err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}
      <div className="grid gap-2"><Button big onClick={send} disabled={ct === null}>Approve {n} pcs & send to Polish · PIN</Button><Button kind="secondary" onClick={reject}>Turn back to the laser</Button></div>
    </div>);
}

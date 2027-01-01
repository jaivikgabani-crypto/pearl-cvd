'use client';
// Admin corrections (0172, owner 24-12-2026). A plain Admin only, never the owner; own PIN + one line of reason. The server keeps what was there
// before and after for good (admin_overrides); the owner reads it under Admin overrides. Nothing that is really in use is touched: the server says what holds it.
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import MolyPicker from '@/components/floor/MolyPicker';
import Num from '@/components/Num';
import { PeCode } from '@/components/PeCode';
import Sheet from '@/components/ui/Sheet';
import { useAdminPin } from '@/components/AdminPin';
import { Button, Loading } from '@/components/ui';
import { type FixRow, pieceForm, pieceSet, STATUS_WORD } from '@/lib/adminFix';
import { act, type Batch, batchTitle, useFloor } from '@/lib/floor';
import type { Moly } from '@/lib/moly';
import { uuid } from '@/lib/outbox';
import type { PeHint } from '@/lib/peNames';
import { batchCode } from '@/lib/peCode';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const box = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base'; const seg = (on: boolean) => `press min-h-12 rounded-xl px-2 text-sm font-semibold ${on ? 'ui-picked' : 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300'}`;

/** the frame of every correction: what changes, the reason, the PIN */
function FixSheet({ title, close, done, build, children, say, action = 'Save correction' }: { title: string; close: () => void; done: () => void; /** the payload, or what is still missing */ build: () => Record<string, unknown> | string; children: ReactNode; /** what will happen, in lines */ say?: string[]; action?: string }) {
  const { person } = useSession(); const { askAdmin, adminEl } = useAdminPin(); const [reason, setReason] = useState(''); const [err, setErr] = useState(''); const [id] = useState(() => uuid());
  const go = () => {
    const p = build(); if (typeof p === 'string') return setErr(p); if (!reason.trim()) return setErr('Write why, in one line. The owner reads it.'); setErr('');
    askAdmin(title, async (admin) => { await act('admin.fix', { ...p, override_id: id, reason: reason.trim(), signed_by: admin }, person!.id); done(); });
  };
  return <><Sheet label={title} title={title} close={close} footer={<>{err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}<Button big full onClick={go}>{action} · PIN</Button></>}>
    {children}
    <label className="block text-sm font-medium">Reason (needed)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="One line: what went wrong" className={box} /></label>
    {!!say?.length && <ul aria-label="What changes" className="space-y-1 rounded-xl bg-slate-500/10 p-3 text-sm">{say.map((x) => <li key={x}>• {x}</li>)}</ul>}
    <p className="text-xs text-slate-600">Kept for good with your name, before and after. The owner sees it.</p>
  </Sheet>{adminEl}</>;
}

const TO: Record<'piece' | 'chocolate', [string, string, string][]> = { piece: [['available', 'In stock', 'lies in the OK box'], ['finished', 'Final', 'finished piece'], ['consumed', 'Used up', 'grown over or cut'], ['scrapped', 'Scrapped', 'broken or thrown']], chocolate: [['available', 'In stock', 'lies in the lab'], ['consumed', 'Used up', 'already separated']] };
/** one piece or many: status and colour; weight and size piece by piece */
export function FixPieces({ type, rows, hint, close, done }: { type: 'seed' | 'block' | 'chocolate'; rows: FixRow[]; hint?: (r: FixRow) => PeHint; close: () => void; done: () => void }) {
  const one = rows.length === 1 ? rows[0] : null; const [f, setF] = useState(() => pieceForm(one)); const [colors, setColors] = useState<{ id: string; code: string }[]>([]); const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => { void supabase().from('colors').select('id, code').order('sort_order').then(({ data }) => setColors(data ?? [])); }, []);
  const p = pieceSet(rows, f); const now = [...new Set(rows.map((r) => STATUS_WORD[r.status] ?? r.status))].join(', ');
  const word: Record<string, string> = { weight: 'Weight', length: 'Length', width: 'Width', height: 'Height' };
  const say = [p.set.status ? `${rows.length > 1 ? `${rows.length} pieces: ` : ''}${now} → ${TO[type === 'chocolate' ? 'chocolate' : 'piece'].find(([v]) => v === p.set.status)?.[1].toLowerCase()}` : null,
    ...(['weight', 'length', 'width', 'height'] as const).filter((k) => p.set[k] != null).map((k) => `${word[k]} ${one?.[k] ?? '—'} → ${p.set[k]} ${k === 'weight' ? 'ct' : 'mm'}`), p.set.color_id ? `Colour ${one?.color ? `${one.color} ` : ''}→ ${colors.find((c) => c.id === f.color)?.code}` : null].filter(Boolean) as string[];
  return <FixSheet title={one ? 'Correct this piece' : `Correct ${rows.length} pieces`} close={close} done={done} say={say} build={() => p.error ?? { op: 'pieces', type, ids: rows.map((r) => r.id), set: p.set }}>
    <div className="text-sm text-slate-700">{one ? <PeCode no={one.no} hint={hint?.(one)} /> : <details><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{rows.length} pieces</summary><ul className="space-y-1 pb-1">{rows.map((r) => <li key={r.id}><PeCode no={r.no} hint={hint?.(r)} /></li>)}</ul></details>}<p className="mt-1">Now: <b>{now}</b></p></div>
    <fieldset><legend className="mb-1 text-sm font-medium">It is really</legend><div className="grid grid-cols-2 gap-2">{TO[type === 'chocolate' ? 'chocolate' : 'piece'].map(([v, t, h]) => <button key={v} type="button" aria-pressed={f.status === v} onClick={() => set({ status: f.status === v ? '' : v })} className={seg(f.status === v)}>{t}<span className="block text-xs font-normal opacity-80">{h}</span></button>)}</div></fieldset>
    {one && <div className="grid grid-cols-2 gap-3"><Num label="Weight" unit="ct" value={f.weight} onChange={(v) => set({ weight: v })} /><Num label="Height" unit="mm" value={f.height} onChange={(v) => set({ height: v })} /><Num label="Length" unit="mm" value={f.length} onChange={(v) => set({ length: v })} /><Num label="Width" unit="mm" value={f.width} onChange={(v) => set({ width: v })} /></div>}
    <label className="block text-sm font-medium">Colour<select value={f.color} onChange={(e) => set({ color: e.target.value })} className={box}><option value="">{one?.color ? `${one.color} (as it is)` : 'As it is'}</option>{colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
  </FixSheet>;
}

/** molies marked in use that no batch has → free; or a worn moly out of use */
export function FixMolies({ molies, to, close, done }: { molies: { id: string; name: string }[]; to: 'available' | 'scrapped'; close: () => void; done: () => void }) {
  const n = molies.length; const s = n === 1 ? '' : 's';
  return <FixSheet title={to === 'available' ? `Give back ${n} mol${n === 1 ? 'y' : 'ies'}` : `Take ${n === 1 ? 'this moly' : `${n} molies`} out of use`} close={close} done={done} action={to === 'available' ? 'Give back' : 'Out of use'} build={() => ({ op: 'moly', ids: molies.map((m) => m.id), set: { status: to } })}
    say={[to === 'available' ? `${n} mol${n === 1 ? 'y is' : 'ies are'} free to pick again` : `${n} mol${n === 1 ? 'y' : 'ies'} can no longer be picked`]}>
    <p className="text-sm text-slate-700">{to === 'available' ? 'They are marked in use, but no waiting or growing batch has them. Check that they really lie in the rack.' : 'Worn, cracked or bent. It stays in the register with its cycles.'}</p>
    <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl bg-slate-500/10 p-3 text-sm" aria-label={`Mol${s ? 'ies' : 'y'}`}>{molies.map((m) => <li key={m.id}>{m.name}</li>)}</ul>
  </FixSheet>;
}

interface Cy { id: string; cycle_no: number; status: string; start_at: string; start_entered_at: string; end_at: string | null }
type Op = 'batch_name' | 'batch_moly' | 'cycle_shift' | 'cancel_start' | 'cancel_batch';
/** what an Admin can put right on a batch: its name, its molies, its cycle numbers; a start or a whole batch made by mistake */
export function FixBatch({ b, close, done: end }: { b: Batch; close: () => void; /** gone = the batch itself was cancelled */ done: (gone: boolean) => void }) {
  const done = () => end(op === 'cancel_batch');
  const { floor } = useFloor(); const [cy, setCy] = useState<Cy[] | null>(null); const [op, setOp] = useState<Op | null>(null); const [openedAt] = useState(() => Date.now());
  useEffect(() => { void supabase().from('cycles').select('id, cycle_no, status, start_at, start_entered_at, end_at').eq('batch_id', b.id).is('deleted_at', null).order('cycle_no').then(({ data }) => setCy((data ?? []) as Cy[])); }, [b.id]);
  const live = cy?.find((c) => c.status === 'running' && !c.end_at) ?? null; const own = (cy ?? []).filter((c) => c.status !== 'cancelled'); const fresh = !!live && openedAt - Date.parse(live.start_entered_at) < 864e5;
  const [name, setName] = useState({ m: b.ident_machine ?? '', run: b.ident_run ?? '' }); const [first, setFirst] = useState(''); const [clean, setClean] = useState(false);
  const all = useMemo<Moly[]>(() => { const own2 = (b.molies ?? []).filter((x) => x.id).map((x) => ({ id: x.id!, moly_no: x.moly_no, kind: x.kind, diameter: x.diameter, thickness: x.thickness, button: x.button, code: x.code }) as Moly); return [...own2, ...(floor?.molies ?? []).filter((m) => !own2.some((o) => o.id === m.id))]; }, [b.molies, floor?.molies]);
  const [top, setTop] = useState<Moly | null>(() => all.find((m) => m.id === b.molies?.[0]?.id) ?? null); const [low, setLow] = useState<Moly | null>(() => all.find((m) => m.id === b.molies?.[1]?.id) ?? null); const [slot, setSlot] = useState<'top' | 'low' | null>(null);
  const title = batchTitle(b, 'this batch');
  if (!op) return <Sheet label="Correct this batch" title={`Correct ${title}`} close={close} footer={<p className="text-xs text-slate-600">Every correction asks a reason and your PIN, and is kept for good.</p>}>
    {!cy ? <Loading text="Reading its cycles…" inline /> : <ul className="space-y-2 pb-2">{([['batch_name', 'Wrong machine or run name', `Now ${title}`, true], ['batch_moly', 'Wrong moly', (b.molies ?? []).length ? `Now ${(b.molies ?? []).map((m) => m.moly_no).join(', ')}` : 'None is written down', true],
      ['cycle_shift', 'Wrong cycle number', own.length ? `Now its first cycle here is ${own[0].cycle_no}` : 'It has not grown yet', own.length > 0],
      ['cancel_start', 'It was started by mistake', !live ? 'Nothing is running' : fresh ? `Cycle ${live.cycle_no}: as if it never started` : 'Started more than a day ago: shut it down instead', fresh],
      ['cancel_batch', 'The whole batch is a mistake', own.length ? 'It has grown: a grown batch is never cancelled' : 'Its pieces and molies go back', !own.length]] as [Op, string, string, boolean][]).map(([k, t, s, ok]) =>
      <li key={k}><button type="button" disabled={!ok} onClick={() => setOp(k)} className="press flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 py-2 text-left ring-1 ring-inset ring-slate-300 disabled:opacity-60"><span className="min-w-0"><span className={`block font-semibold ${k.startsWith('cancel') ? 'text-red-700' : 'text-slate-900'}`}>{t}</span><span className="block break-words text-sm text-slate-600">{s}</span></span><span aria-hidden className="text-slate-500">›</span></button></li>)}</ul>}
  </Sheet>;
  const p = { batch_id: b.id, op }; const back = () => setOp(null); const machines = (floor?.machines ?? []).map((m) => m.code);
  if (op === 'batch_name') { const id = floor?.machines.find((m) => m.code === name.m)?.id; const to = name.m && name.run.trim() ? batchCode(name.m, name.run) : null;
    return <FixSheet title="Wrong machine or run name" close={back} done={done} say={to && to !== title ? [`${title} → ${to}`, 'Its cycles follow; the old numbers still find it'] : []} build={() => (!id || !name.run.trim() ? 'Pick the machine and type the run name.' : { ...p, machine_id: id, run: name.run.trim() })}>
      <div className="grid grid-cols-2 gap-3"><label className="block text-sm font-medium">Machine it first ran on<select value={name.m} onChange={(e) => setName({ ...name, m: e.target.value })} className={box}><option value="">Pick</option>{machines.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="block text-sm font-medium">Run name<input value={name.run} onChange={(e) => setName({ ...name, run: e.target.value.toUpperCase() })} placeholder="DEC02-26" className={box} /></label></div></FixSheet>; }
  if (op === 'batch_moly') return <FixSheet title="Wrong moly" close={back} done={done} build={() => (!top ? 'Pick the top moly.' : { ...p, moly_ids: [low, top].filter(Boolean).map((m) => m!.id) })} say={top ? ['The holder Ø follows the top moly', 'A moly taken off is free again'] : []}>
    <MolyPicker label="Top moly" hint="the pieces lie on it" prefer="flat" molies={all.filter((m) => m.id !== low?.id)} value={top} onChange={setTop} open={slot === 'top'} setOpen={(v) => setSlot(v ? 'top' : null)} />
    <MolyPicker label="Bottom moly" hint="if there is one" prefer="groove" molies={all.filter((m) => m.id !== top?.id)} value={low} onChange={setLow} open={slot === 'low'} setOpen={(v) => setSlot(v ? 'low' : null)} /></FixSheet>;
  if (op === 'cycle_shift') { const f0 = own[0]?.cycle_no ?? 1; const d = Number(first) - f0; const okNo = Number.isInteger(Number(first)) && Number(first) >= 1 && Number(first) <= 60 && d !== 0;
    return <FixSheet title="Wrong cycle number" close={back} done={done} build={() => (okNo ? { ...p, first: Number(first) } : 'Type the real number of its first cycle here.')} say={okNo ? own.map((c) => `Cycle ${c.cycle_no} → cycle ${c.cycle_no + d}`) : []}>
      <p className="text-sm text-slate-700">Cycle {f0} is the first one this app has of this batch. Which cycle was it really? The later ones move along.</p><Num label="It was really cycle" value={first} onChange={setFirst} placeholder={String(f0)} /></FixSheet>; }
  if (op === 'cancel_start') return <FixSheet title="Cancel the start" action="Cancel the start" close={back} done={done} build={() => ({ op, cycle_id: live!.id, clean })} say={[`Cycle ${live?.cycle_no} of ${title} is taken off, its readings too`, own.length > 1 ? 'The batch waits for its next cycle again' : 'The batch waits as before; its next start names it', clean ? 'The machine must be cleaned first' : 'The machine is ready to start again']}>
    <fieldset><legend className="mb-1 text-sm font-medium">The machine is</legend><div className="grid grid-cols-2 gap-2">{([[false, 'Ready', 'nothing grew'], [true, 'Needs cleaning', 'plasma was on']] as const).map(([v, t, h]) => <button key={t} type="button" aria-pressed={clean === v} onClick={() => setClean(v)} className={seg(clean === v)}>{t}<span className="block text-xs font-normal opacity-80">{h}</span></button>)}</div></fieldset></FixSheet>;
  return <FixSheet title="Cancel the batch" action="Cancel the batch" close={back} done={done} build={() => p} say={[`${b.total_pieces ?? 'Its'} pieces go back to stock`, 'Its molies are free again', `${title} is no longer listed`]}><p className="text-sm text-slate-700">Only for a batch that was made by mistake and has never grown.</p></FixSheet>;
}

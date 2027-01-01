'use client';
// 0195 (owner 29-12-2026): "Edit pause / resume time (Admin)", before the Result, built like ShutdownEdit (0189). A plain Admin only (never
// the owner, an operator or a Shift Incharge; the server refuses them too). Old and new time, who and why are kept in admin_overrides.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { Field } from '@/components/ui/Field';
import Sheet from '@/components/ui/Sheet';
import { act, depositionHours, hhmm, type Machine } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { badPause, hoursIfMoved, pausesOf, type PauseKind } from '@/lib/pauseEdit';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';
import { istShort } from '@/lib/timeLock';

/** IST wall time "YYYY-MM-DDTHH:mm" for a datetime-local box, and back */
const toBox = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 16);
const fromBox = (v: string) => new Date(`${v}:00+05:30`).toISOString();
const NAME: Record<PauseKind, string> = { pause_at: 'pause', resume_at: 'resume' };

export default function PauseEdit({ m }: { m: Machine }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const [edit, setEdit] = useState<{ seq: number; kind: PauseKind } | null>(null); const [val, setVal] = useState(''); const [why, setWhy] = useState(''); const [now, setNow] = useState(0);
  const c = m.cycle;
  const pauses = c ? pausesOf(c) : [];
  if (!c || !pauses.length) return null;
  const may = isPlainAdmin(person, boot) && m.state === 'operational';
  /** the Admin who set the time that stands now */
  const editedBy = (field: string, cur: string) => [...(c.segment_edits ?? [])].reverse().find((e) => e.field === field && Date.parse(e.at) === Date.parse(cur));
  const rows = pauses.flatMap((p, i) => ([['pause_at', p.pausedAt], ['resume_at', p.resumedAt]] as const).flatMap(([kind, cur]) =>
    cur ? [{ seq: p.seq, kind, cur, n: pauses.length > 1 ? ` ${i + 1}` : '', edited: editedBy(`${NAME[kind]}:${p.seq}`, cur) }] : []));
  if (!may && !rows.some((r) => r.edited)) return null;
  const open = edit && rows.find((r) => r.seq === edit.seq && r.kind === edit.kind);
  const iso = val ? fromBox(val) : null;
  const bad = open && iso ? badPause(c, open.seq, open.kind, iso, now) : null;
  const same = !!open && !!iso && val === toBox(Date.parse(open.cur));
  const was = depositionHours(c, now) ?? 0;
  return (<div className="space-y-1" data-pause-edit>
    {rows.map((r) => (may || r.edited) && <div key={`${r.kind}${r.seq}`} className="text-sm">
      <p className="font-medium tabular-nums">{r.kind === 'pause_at' ? 'Paused' : 'Resumed'}{r.n} · {istShort(Date.parse(r.cur))}</p>
      {r.edited && <p className="text-xs font-medium text-violet-900">{r.kind === 'pause_at' ? 'Pause' : 'Resume'} time edited by Admin{r.edited.by ? ` · ${r.edited.by}` : ''}</p>}
      {may && <button type="button" onClick={() => { setVal(toBox(Date.parse(r.cur))); setWhy(''); setNow(Date.now()); setEdit({ seq: r.seq, kind: r.kind }); }}
        className="min-h-11 text-left text-sm font-semibold text-violet-900 underline">Edit {NAME[r.kind]}{r.n} time (Admin)</button>}
    </div>)}
    {open && may && <Sheet label={`Edit ${NAME[open.kind]} time`} title={`Edit ${NAME[open.kind]} time`} sub={`${m.code} · cycle ${c.cycle_no}`} close={() => setEdit(null)}
      footer={<Button disabled={!iso || !!bad || same || !why.trim()} onClick={() => gate(`Admin: ${NAME[open.kind]} time on ${m.code}`, async () => {
        await act('admin.override', { override_id: uuid(), kind: open.kind, machine_id: m.id, cycle_id: c.id, segment: open.seq, value: iso!, reason: why.trim() }, person!.id);
        setEdit(null); })}>Save new time · sign with PIN</Button>}>
      <dl className="surface grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-2xl p-3 text-sm">
        <dt className="text-slate-600">Now</dt><dd className="font-semibold tabular-nums">{istShort(Date.parse(open.cur))}</dd>
        <dt className="text-slate-600">Active methane</dt><dd className="font-semibold tabular-nums">{hhmm(was)}</dd>
      </dl>
      <Field label={`New ${NAME[open.kind]} time (IST)`} type="datetime-local" value={val} max={toBox(now)} onChange={(e) => setVal(e.target.value)} />
      <Field label="Why? (needed)" aria-label="Reason for the change" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} />
      {bad && <p className="text-sm font-medium text-red-700" role="alert">{bad}</p>}
      {iso && !bad && !same && <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-medium tabular-nums text-amber-900" role="status">Active methane {hhmm(was)} → <b>{hhmm(hoursIfMoved(c, open.seq, open.kind, iso, now))}</b></p>}
    </Sheet>}
    {pinEl}
  </div>);
}

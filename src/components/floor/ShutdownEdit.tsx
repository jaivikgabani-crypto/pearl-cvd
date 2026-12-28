'use client';
// 0189 (owner 28-12-2026): "Edit shut-down time (Admin)", before the Result. A plain Admin only (never the owner, an operator or a Shift
// Incharge; the server refuses them too). Old and new time, who and why are kept in admin_overrides.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { Field } from '@/components/ui/Field';
import Sheet from '@/components/ui/Sheet';
import { act, depositionHours, hhmm, type Machine } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { badShutdown, hoursIfShutAt } from '@/lib/shutdownEdit';
import { isPlainAdmin } from '@/lib/sop';
import { istShort } from '@/lib/timeLock';

/** IST wall time "YYYY-MM-DDTHH:mm" for a datetime-local box, and back */
const toBox = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 16);
const fromBox = (v: string) => new Date(`${v}:00+05:30`).toISOString();

export default function ShutdownEdit({ m }: { m: Machine }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const [open, setOpen] = useState(false); const [val, setVal] = useState(''); const [why, setWhy] = useState(''); const [now, setNow] = useState(0);
  const c = m.cycle; const cur = c?.shutdown_at;
  if (!c || !cur) return null;
  const edited = c.shutdown_edit;
  const may = isPlainAdmin(person, boot) && m.state === 'operational';
  const iso = val ? fromBox(val) : null;
  const bad = iso ? badShutdown(c, iso, now) : null;
  const same = !!iso && val === toBox(Date.parse(cur));
  const was = depositionHours(c) ?? 0;
  return (<>
    {edited && <p className="text-xs font-medium text-violet-900" data-shut-edited>Shut-down time edited by Admin{edited.by ? ` · ${edited.by}` : ''}</p>}
    {may && <button type="button" onClick={() => { setVal(toBox(Date.parse(cur))); setWhy(''); setNow(Date.now()); setOpen(true); }}
      className="min-h-11 text-left text-sm font-semibold text-violet-900 underline">Edit shut-down time (Admin)</button>}
    {open && may && <Sheet label="Edit shut-down time" title="Edit shut-down time" sub={`${m.code} · cycle ${c.cycle_no}`} close={() => setOpen(false)}
      footer={<Button disabled={!iso || !!bad || same || !why.trim()} onClick={() => gate(`Admin: shut-down time on ${m.code}`, async () => {
        await act('admin.override', { override_id: uuid(), kind: 'shutdown_at', machine_id: m.id, cycle_id: c.id, field: 'shutdown_at', value: iso!, reason: why.trim() }, person!.id);
        setOpen(false); })}>Save new time · sign with PIN</Button>}>
      <dl className="surface grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-2xl p-3 text-sm">
        <dt className="text-slate-600">Now</dt><dd className="font-semibold tabular-nums">{istShort(Date.parse(cur))}</dd>
        <dt className="text-slate-600">Active methane</dt><dd className="font-semibold tabular-nums">{hhmm(was)}</dd>
      </dl>
      <Field label="New shut-down time (IST)" type="datetime-local" value={val} max={toBox(now)} onChange={(e) => setVal(e.target.value)} />
      <Field label="Why? (needed)" aria-label="Reason for the change" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} />
      {bad && <p className="text-sm font-medium text-red-700" role="alert">{bad}</p>}
      {iso && !bad && !same && <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-medium tabular-nums text-amber-900" role="status">Active methane {hhmm(was)} → <b>{hhmm(hoursIfShutAt(c, iso))}</b></p>}
    </Sheet>}
    {pinEl}
  </>);
}

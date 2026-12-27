'use client';
import { useIsOwner } from '@/components/OwnerLooks';
import { useEffect, useState } from 'react';
import Entry from '@/components/utility/Entry';
import History from '@/components/utility/History';
import { fmtHours } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { Empty, List, Loading, Page, Row, Section } from '@/components/ui';
import { ageHours, isDue, type UForm, useUtility } from '@/lib/utility';

/** Utilities (owner 02-12-2026): Kodllin's monitoring forms — chiller, H2 generator, gas, water… — one tap per form/unit, overdue ones first. */
export default function UtilitiesPage() {
  const util = useUtility(); const { can: canP } = useSession(); const owner = useIsOwner(); const can = (k: string) => !owner && canP(k);
  const [open, setOpen] = useState<null | { form: UForm; unitId: string | null }>(null); const [hist, setHist] = useState<UForm | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!util) return <Loading text="Loading utilities…" hint="First time needs internet" />;
  if (open) {
    const form = util.forms.find((f) => f.id === open.form.id) ?? open.form;
    return <Entry key={`${form.id}:${open.unitId}`} form={form} unitId={open.unitId} onDone={(next) => setOpen(next ? { form, unitId: next } : null)} />;
  }
  if (hist) return <History form={hist} back={() => setHist(null)} />;
  const rows = util.forms.flatMap((f): { f: UForm; unitId: string | null }[] => (f.unit_label ? f.units.map((u) => ({ f, unitId: u.id })) : [{ f, unitId: null }]));
  const due = rows.filter((r) => isDue(r.f, r.f.last.find((l) => l.unit_id === r.unitId), now));
  return (
    <Page title="Utilities" sub={due.length ? `${due.length} due` : 'All done'}>
      {!can('utility.entry') && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">You can see utilities but not add readings.</p>}
      {util.forms.length === 0 && <Empty>No utility forms yet. Admin adds them under Admin → Utilities.</Empty>}
      <List><Row href="/cylinders" title="Gas cylinders for refilling" sub="Send with a challan, receive back" /></List>
      {util.forms.map((f) => (
        <Section key={f.id} title={`${f.icon ? `${f.icon} ` : ''}${f.name}`} action={<button onClick={() => setHist(f)} className="text-sm font-medium text-slate-900 underline">History</button>}>
          <List>{(f.unit_label ? f.units.map((u) => ({ id: u.id as string | null, name: u.name })) : [{ id: null, name: null as string | null }]).map((u) => {
            const last = f.last.find((l) => l.unit_id === u.id); const a = ageHours(last, now); const d = isDue(f, last, now);
            return <Row key={u.id ?? 'one'} onClick={can('utility.entry') ? () => setOpen({ form: f, unitId: u.id }) : undefined} tone={d ? 'red' : 'green'}
              title={u.name ?? (f.every_hours ? 'Add reading' : 'Add entry')} ariaLabel={u.name ?? f.name}
              sub={last ? `${fmtHours(a)} ago${last.by ? ` · ${last.by}` : ''}${last.pending ? ' · waiting to sync' : ''}` : 'never'}
              right={d ? <span className="font-semibold text-red-700">due</span> : undefined} />;
          })}</List>
        </Section>))}
    </Page>
  );
}

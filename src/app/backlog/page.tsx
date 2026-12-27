'use client';
// "Already done at laser (backlog)" (owner 27-12-2026, 0181): chocolates made before 21-12-2026 that the laser finished long ago but the app
// still shows as waiting. An Admin says what was done, sees exactly what happens to each piece, and signs with their PIN. No laser job is made.
// There is no undo.
import { useEffect, useState } from 'react';
import { useAdminPin } from '@/components/AdminPin';
import { PeCode } from '@/components/PeCode';
import { Button, Card, Page } from '@/components/ui';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { peShown } from '@/lib/peNames';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';
import { supabase } from '@/lib/supabase';

type Row = { id: string; no: string; batch_no: string | null; made_at: string; ct: number | null; machine: string | null; run: string | null; pcs: number | null };
type Cell = { cell_no: number; type: 'block' | 'seed'; no: string; here: boolean; state: string; seed_no: string | null };
type Info = { why?: string; row: Row | null; destination?: 'batch' | 'stock' | 'final'; cells?: Cell[] };
type Outcome = 'separated' | 'seed_removed' | 'sliced';
const OUTCOMES: [Outcome, string, string][] = [['separated', 'Separated into blocks', 'Each piece is a block on its own'],
  ['seed_removed', 'Seed removed', 'Blocks, and their seeds on their own'], ['sliced', 'Sliced into seeds', 'The whole chocolate was cut into new seeds']];
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const hint = (r: Row) => ({ machine: r.machine, run: r.run });
const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

export default function Backlog() {
  const { person, boot } = useSession(); const admin = isPlainAdmin(person, boot);
  const [q, setQ] = useState(''); const [list, setList] = useState<{ total: number; rows: Row[] } | null>(null); const [sel, setSel] = useState<string | null>(null);
  const [err, setErr] = useState(''); const [round, setRound] = useState(0);
  useEffect(() => {
    if (!admin) return; let live = true;
    const t = setTimeout(() => void supabase().rpc('backlog_laser_list', { p_q: q.trim() || null }).then(({ data, error }) => {
      if (!live) return; setErr(error ? 'The list could not be read. Check the internet and try again.' : ''); if (!error) setList(data as { total: number; rows: Row[] });
    }), q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, admin, round]);
  return (
    <Page title="Already done at laser" sub="Backlog: chocolates made before 21 December 2026" back="/">
      {!admin ? <Card><p className="text-sm">Only an Admin, signed in as themselves, records backlog.</p></Card>
        : sel ? <One key={sel} id={sel} close={(saved) => { setSel(null); if (saved) setRound((n) => n + 1); }} /> : <>
          <input type="search" aria-label="Search chocolate or batch" placeholder="Search PE code, CH or batch no." value={q} onChange={(e) => setQ(e.target.value)} className={input} />
          {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
          {list === null && !err ? <p role="status" className="text-sm text-slate-600">Reading the list…</p> : list && <>
            <p className="text-sm text-slate-600">{list.total} chocolate{list.total === 1 ? '' : 's'} still shown as waiting for the laser{list.total > list.rows.length ? ` · first ${list.rows.length} shown, search for the rest` : ''}</p>
            <ul aria-label="Backlog chocolates" className="space-y-2">{list.rows.map((r) => <li key={r.id}><button type="button" onClick={() => setSel(r.id)} className="press w-full rounded-2xl bg-white p-3 text-left ring-1 ring-slate-200">
              <PeCode no={r.no} hint={hint(r)} />
              <span className="block text-sm text-slate-600">{[r.pcs ? `${r.pcs} pcs` : null, r.ct ? `${Number(r.ct).toFixed(2)} ct` : null, `made ${day(r.made_at)}`].filter(Boolean).join(' · ')}</span></button></li>)}</ul></>}
        </>}
    </Page>);
}

function One({ id, close }: { id: string; close: (saved: boolean) => void }) {
  const { person } = useSession(); const { askAdmin, adminEl } = useAdminPin();
  const [info, setInfo] = useState<Info | null>(null); const [err, setErr] = useState(''); const [rid] = useState(() => uuid());
  const [what, setWhat] = useState<Outcome | null>(null); const [n, setN] = useState(''); const [ct, setCt] = useState(''); const [h, setH] = useState(''); const [note, setNote] = useState('');
  const [check, setCheck] = useState(false);
  useEffect(() => { let live = true; void supabase().rpc('backlog_laser_info', { p_id: id }).then(({ data, error }) => { if (!live) return; if (error) setErr('Could not be read. Check the internet and go back.'); else setInfo(data as Info); }); return () => { live = false; }; }, [id]);
  const back = <button type="button" onClick={() => (check ? setCheck(false) : close(false))} className="press min-h-11 text-sm font-semibold text-slate-900 underline">← {check ? 'Change' : 'Back to the list'}</button>;
  if (!info) return <>{back}<p role={err ? 'alert' : 'status'} className="text-sm text-slate-600">{err || 'Reading…'}</p></>;
  const r = info.row;
  if (info.why || !r) return <>{back}<Card>{r && <PeCode no={r.no} hint={hint(r)} />}<p role="alert" className="text-sm text-amber-900">{(info.why ?? '').replace(/^[A-Z_]+ \(([\s\S]+)\)$/, '$1')}</p></Card></>;
  const cells = info.cells ?? [], here = cells.filter((c) => c.here), gone = cells.filter((c) => !c.here); const dest = info.destination!;
  const seeds = Math.floor(Number(n)); const ready = !!what && (what !== 'sliced' || (seeds >= 1 && seeds <= 500)) && (what === 'sliced' || here.length > 0);
  const batch = <PeCode no={r.batch_no} hint={hint(r)} />;
  const goes = what === 'sliced' ? { head: `${seeds} new seed${seeds === 1 ? '' : 's'} go to FREE STOCK`, sub: 'Nothing of these pieces stays with the batch.' }
    : dest === 'batch' ? { head: 'The pieces STAY WITH THE BATCH', sub: 'It can still grow again: they go into its next cycle from here.' }
    : dest === 'final' ? { head: 'The pieces go to FINAL STOCK', sub: 'Its final cycle is done.' }
    : { head: 'The pieces go to FREE STOCK', sub: 'The batch is completed: they can be used in another batch.' };
  const fate = (c: Cell) => (what === 'sliced' ? 'cut up, used' : c.type === 'seed' ? (what === 'seed_removed' ? 'becomes a block, its seed set apart' : 'becomes a new block')
    : what === 'seed_removed' && c.seed_no ? 'block, its seed set apart' : 'block on its own');
  const save = () => askAdmin(`Done at laser: ${peShown(r.no, hint(r)).code}`, async (by) => {
    try {
      await act('backlog.laser', { id: rid, chocolate_id: r.id, outcome: what, destination: dest, signed_by: by, note: note.trim() || null,
        ...(what === 'sliced' ? { seeds, total_ct: Number(ct) > 0 ? Number(ct) : null, height: Number(h) > 0 ? Number(h) : null } : {}) }, person!.id);
      close(true);
    } catch { /* the red card says why */ }
  });
  return <>
    {back}
    <Card><PeCode no={r.no} hint={hint(r)} /><p className="text-sm text-slate-600">{[`made ${day(r.made_at)}`, r.ct ? `${Number(r.ct).toFixed(2)} ct` : null].filter(Boolean).join(' · ')}</p><p className="text-sm">Batch {batch}</p></Card>
    {!check ? <>
      <fieldset className="space-y-2"><legend className="mb-1 font-semibold">What was done at the laser?</legend>
        {OUTCOMES.map(([k, t, s]) => <label key={k} className={`flex min-h-14 items-center gap-3 rounded-2xl bg-white p-3 ring-1 ${what === k ? 'ring-2 ring-slate-900' : 'ring-slate-200'}`}>
          <input type="radio" name="outcome" className="h-5 w-5 shrink-0" checked={what === k} onChange={() => setWhat(k)} /><span><span className="block font-semibold">{t}</span><span className="block text-sm text-slate-600">{s}</span></span></label>)}</fieldset>
      {what === 'sliced' && <Card>
        <label className="block text-sm font-medium">Number of seeds (needed)<input className={input} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} /></label>
        <label className="mt-2 block text-sm font-medium">Total weight, ct (optional)<input className={input} inputMode="decimal" value={ct} onChange={(e) => setCt(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} /></label>
        <label className="mt-2 block text-sm font-medium">Height, mm (optional)<input className={input} inputMode="decimal" value={h} onChange={(e) => setH(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} /></label></Card>}
      {what && what !== 'sliced' && <p className="text-sm text-slate-600">No weights or heights are typed: the pieces show as not weighed.</p>}
      {what && what !== 'sliced' && !here.length && <p role="alert" className="text-sm font-medium text-amber-900">Every piece of it has already moved on: there is nothing to separate.</p>}
      <label className="block text-sm font-medium">Note (optional)<input className={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
      <Button big full disabled={!ready} onClick={() => setCheck(true)}>Check before saving</Button>
    </> : <section aria-label="Check before saving" className="space-y-3">
      <div role="status" className="rounded-2xl bg-slate-500/10 p-4 text-slate-900"><p className="text-lg font-bold">{goes.head}</p><p className="text-sm">{goes.sub}</p></div>
      <Card>
        <p className="font-semibold">The chocolate is used up{here.length ? ` · ${here.length} piece${here.length === 1 ? '' : 's'} change` : ''}</p>
        {what === 'sliced' && <p className="text-sm">{seeds} new seed number{seeds === 1 ? '' : 's'} are made on saving.</p>}
        <ul className="mt-2 divide-y divide-slate-100 text-sm">{here.map((c) => <li key={c.cell_no} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5"><span><b>{c.cell_no}.</b> <PeCode no={c.no} /></span><span className="text-slate-600">{fate(c)}</span></li>)}</ul></Card>
      {gone.length > 0 && <Card><p className="font-semibold">Already moved on: not changed ({gone.length})</p>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">{gone.map((c) => <li key={c.cell_no} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5"><span><b>{c.cell_no}.</b> <PeCode no={c.no} /></span><span className="text-slate-600">{c.state.replace(/_/g, ' ')}</span></li>)}</ul></Card>}
      <p className="text-sm font-semibold text-red-700">This cannot be undone.</p>
      <Button big full onClick={save}>Save · Admin PIN</Button>
    </section>}
    {adminEl}
  </>;
}

'use client';
// Add an old chocolate (owner 09-12-2026): a chocolate from an earlier cycle that was never entered (e.g. piled in the laser
// box). It goes in as if its cycle had just ended: a batch with one numbered piece per piece, the cycle on its machine
// on the date it ended, and the chocolate waiting for the laser. Works offline (outbox) like every entry.
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
import { useDraftState } from '@/lib/drafts';
import { useNumKeys } from '@/lib/numkeys';
import DraftBar from '@/components/DraftBar';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Page } from '@/components/ui';
import { act, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export default function OldStock() {
  const nk = useNumKeys(); const nkInt = useNumKeys('numeric');
  const DK = 'oldstock';   // form draft on this phone (owner 16-12-2026)
  const owner = useIsOwner(); const { person, can } = useSession(); const { floor } = useFloor(); const { laser } = useLaser(); const { gate, pinEl } = usePinGate();
  const lab = laser?.locations.find((l) => /growing lab/i.test(l.name))?.id ?? '';
  const [f, setF] = useDraftState(DK, 'f', { machine: '', old: '', pieces: '', weight: '', height: '', ended: '', seed: '10', final: false, location: '', color: '', note: '' });
  const [err, setErr] = useState(''); const [added, setAdded] = useState<{ id: string; text: string; code?: string }[]>([]);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  // the C number is given by the server when the entry syncs: ask for it until it is there (owner 09-12-2026)
  const waiting = added.filter((a) => !a.code).map((a) => a.id).join(',');
  useEffect(() => {
    if (!waiting) return; let tries = 0;
    const t = setInterval(() => {
      if (++tries > 60) { clearInterval(t); return; }
      if (!navigator.onLine) return;
      void supabase().from('chocolates').select('id, short_code').in('id', waiting.split(',')).then(({ data }) => {
        if (!data?.length) return; const by = new Map(data.map((c) => [c.id as string, c.short_code as string]));
        setAdded((a) => a.map((x) => (x.code || !by.get(x.id) ? x : { ...x, code: by.get(x.id) })));
      });
    }, 2000);
    return () => clearInterval(t);
  }, [waiting]);
  if (owner) return <Page back title="Add old chocolate"><OwnerLooks what="Adding old stock" /></Page>;
  if (!can('stock.purchase')) return <Page back title="Add old chocolate"><p className="text-slate-600">You need the purchase right to add old stock.</p></Page>;
  const go = () => {
    setErr('');
    if (!f.machine) return setErr('Which machine grew it?');
    if (!(Number(f.pieces) > 0)) return setErr('How many pieces are in the chocolate?');
    if (!(Number(f.weight) > 0)) return setErr('Weight of the chocolate in ct.');
    if (!f.ended) return setErr('The date its cycle ended.');
    if (!person) return;
    const code = floor?.machines.find((m) => m.id === f.machine)?.code ?? '';
    gate(`Add old chocolate · ${code} · ${f.weight} ct`, async () => {
      const id = uuid();
      await act('stock.old_chocolate', { chocolate_id: id, machine_id: f.machine, machine_code: code, old_batch: f.old.trim() || null, pieces: Number(f.pieces), weight: Number(f.weight),
        height: f.height ? Number(f.height) : null, ended_on: f.ended, seed_size: Number(f.seed), is_final: f.final, location_id: f.location || lab || null, color: f.color || null, note: f.note.trim() || null }, person.id, undefined, undefined, { draft: DK });
      setAdded((a) => [{ id, text: `${code} · ${f.old.trim() || 'old batch'} · ${f.pieces} pcs · ${f.weight} ct` }, ...a]);
      setF((x) => ({ ...x, old: '', pieces: '', weight: '', height: '', note: '', final: false, color: '' }));
    });
  };
  return (
    <Page back title="Add old chocolate" sub="From an earlier cycle, not in the app yet">
      <DraftBar draft={DK} />
      {added.length > 0 && <div role="status" className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-semibold">Added {added.length}: waiting for the laser</p>
        <ul className="mt-2 space-y-1">{added.map((a) => <li key={a.id} className="flex items-baseline gap-2">
          <b className="min-w-[4.5rem] text-lg text-emerald-950" aria-label="New chocolate number">{a.code ?? '…'}</b><span>{a.text}{!a.code && <span className="text-xs text-emerald-700"> · number when synced</span>}</span></li>)}</ul>
        {added.some((a) => a.code) && <Link href={`/labels?choc=${added.filter((a) => a.code).map((a) => a.code).reverse().join(',')}`} className="mr-4 mt-2 inline-block font-semibold text-slate-900 underline">Print labels ({added.filter((a) => a.code).length})</Link>}
        <Link href="/laser" className="mt-2 inline-block font-semibold text-slate-900 underline">Open Laser</Link></div>}
      <section className="surface space-y-3 rounded-2xl p-4">
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="mb-1 block text-sm font-semibold">Machine</span>
            <select className={input} value={f.machine} onChange={(e) => set('machine', e.target.value)} aria-label="Machine">
              <option value="">Choose…</option>{[...(floor?.machines ?? [])].sort((a, b) => a.code.localeCompare(b.code)).map((m) => <option key={m.id} value={m.id}>{m.code}</option>)}</select></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Old batch name</span>
            <input className={input} value={f.old} onChange={(e) => set('old', e.target.value)} aria-label="Old batch name" placeholder="e.g. SEP01-26" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Pieces</span>
            <input className={input} {...nkInt} value={f.pieces} onChange={(e) => set('pieces', e.target.value.replace(/\D/g, ''))} aria-label="Pieces" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Weight ct</span>
            <input className={input} {...nk} value={f.weight} onChange={(e) => set('weight', e.target.value.replace(/[^\d.]/g, ''))} aria-label="Weight ct" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Height mm</span>
            <input className={input} {...nk} value={f.height} onChange={(e) => set('height', e.target.value.replace(/[^\d.]/g, ''))} aria-label="Height mm" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Cycle ended on</span>
            <input type="date" max={today()} className={input} value={f.ended} onChange={(e) => set('ended', e.target.value)} aria-label="Cycle ended on" /></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Seed size</span>
            <select className={input} value={f.seed} onChange={(e) => set('seed', e.target.value)} aria-label="Seed size">
              {['10', '15', '20'].map((s) => <option key={s} value={s}>{s}×{s}</option>)}</select></label>
          <label className="block"><span className="mb-1 block text-sm font-semibold">Colour</span>
            <select className={input} value={f.color} onChange={(e) => set('color', e.target.value)} aria-label="Colour">
              <option value="">—</option>{(laser?.colors ?? []).map((c) => <option key={c.id} value={c.code}>{c.code}</option>)}</select></label>
          <label className="col-span-2 block"><span className="mb-1 block text-sm font-semibold">Where is it now</span>
            <select className={input} value={f.location || lab} onChange={(e) => set('location', e.target.value)} aria-label="Where is it now">
              {(laser?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        </div>
        <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={f.final} onChange={(e) => set('final', e.target.checked)} aria-label="Final cycle" />
          <span><b>Final cycle</b> <span className="text-sm text-slate-500">(goes for PKT, not back to a machine)</span></span></label>
        <input className={input} value={f.note} onChange={(e) => set('note', e.target.value)} aria-label="Remarks" placeholder="Remarks (optional)" />
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <Button big full onClick={go}>Add chocolate · sign with PIN</Button>
      <p className="text-xs text-slate-500">It shows under Laser → Waiting for laser. Each piece gets its own number in a new batch, so separating, layout and loading work as usual.</p>
      {pinEl}
    </Page>);
}

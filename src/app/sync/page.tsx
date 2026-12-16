'use client';
import { Busy, Page } from '@/components/ui';
import { useEffect, useState } from 'react';
import type { OutboxItem } from '@/lib/db';
import { conflictItems, counts, dismissConflict, pendingItems, subscribe } from '@/lib/outbox';
import { pendingPhotoCount } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { MINE, STUCK_KEY } from '@/components/SwRegister';

const KIND: Record<string, string> = { 'checklist.start': 'Checklist started', 'checklist.step': 'Checklist step', 'batch.load': 'Batch loaded', 'cycle.start': 'Cycle started',
  'reading.add': 'Reading', 'cycle.shutdown': 'Shut down', 'cycle.end': 'Cycle ended', 'machine.down': 'Machine down', 'machine.up': 'Machine up', 'maintenance.start': 'Maintenance start', 'maintenance.end': 'Back from maintenance', 'maintenance.part': 'Part / change', 'repair.send': 'Sent for repair', 'repair.back': 'Repair back', 'stock.old_chocolate': 'Old chocolate', 'box.create': 'New box', 'box.put': 'Put in box', 'box.take': 'Out of box', 'box.edit': 'Box rules', 'machine.photos': 'Machine photos',
  'person_session.open_offline': 'Sign-in (offline)' };
const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function SyncPage() {
  const { syncNow, online } = useSession();
  const [pending, setPending] = useState<OutboxItem[]>([]); const [conf, setConf] = useState<OutboxItem[]>([]);
  const [photos, setPhotos] = useState(0); const [last, setLast] = useState<Date | null>(null); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [stuck, setStuck] = useState<Record<string, unknown>[]>([]);
  useEffect(() => { try { setStuck(JSON.parse(localStorage.getItem(STUCK_KEY) || '[]')); } catch { /* */ } }, []);
  useEffect(() => {
    const load = async () => { setPending(await pendingItems()); setConf(await conflictItems()); setPhotos(await pendingPhotoCount()); setLast((await counts()).lastSync); };
    void load(); return subscribe(() => { void load(); });
  }, []);
  return (
    <Page title="Sync" back="/more">
      <div className="rounded-2xl bg-white p-4 shadow-sm text-sm">
        <p>{online ? 'Online' : 'Offline'} · last sync {last ? t(last.toISOString()) : 'never'}</p>
        <p className="text-slate-600">Version {MINE.slice(0, 7) || 'dev'}</p>
        <p>{pending.length} entr{pending.length === 1 ? 'y' : 'ies'} waiting · {photos} photo{photos === 1 ? '' : 's'} to upload</p>
        {/* always tappable while entries wait: it checks the server itself, the phone's offline flag can be stale (plan 16-12-2026) */}
        <button disabled={busy || (!online && pending.length === 0)} onClick={async () => { setBusy(true); setErr(await syncNow()); setBusy(false); }}
                className="mt-3 h-12 w-full rounded-xl bg-slate-900 font-semibold text-white disabled:opacity-40">{busy ? <Busy>Syncing…</Busy> : online ? 'Sync now' : 'Retry connection'}</button>
        {err && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-red-800">{err}</p>}
      </div>
      {conf.length > 0 && <section>
        <h2 className="mb-2 font-bold text-red-700">Needs review ({conf.length})</h2>
        <p className="mb-2 text-sm text-slate-600">The server refused these entries. They are kept here and on the server for the supervisor. Fix the cause (e.g. redo the step), then dismiss.</p>
        <ul className="space-y-2">{conf.map((c) => (
          <li key={c.client_id} className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm">
            <div className="font-semibold">{KIND[c.kind] ?? c.kind} · {t(c.device_time)}</div>
            <div className="text-red-800">{c.error}</div>
            <button onClick={() => void dismissConflict(c.client_id)} className="mt-2 min-h-11 rounded-lg border border-red-300 bg-white px-3">Dismiss</button>
          </li>))}</ul>
      </section>}
      {pending.length > 0 && <section>
        <h2 className="mb-2 font-bold">Waiting to sync</h2>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">{pending.map((p) => (
          <li key={p.client_id} className="flex justify-between p-3"><span>{KIND[p.kind] ?? p.kind}</span><span className="text-slate-500">{t(p.device_time)}</span></li>))}</ul>
      </section>}
      {/* a tap did not work (screen or button): what the phone answered (owner 10-12-2026, phones freeze). Screenshot this for support. */}
      {stuck.length > 0 && <section aria-label="Phone check">
        <h2 className="mb-2 font-bold">Phone check</h2>
        <p className="mb-2 text-sm text-slate-600">A tap did not work (screen or button). Send a screenshot of this to support.</p>
        <ul className="space-y-2">{stuck.map((r, i) => (
          <li key={i} className="rounded-2xl bg-white p-3 font-mono text-xs leading-relaxed text-slate-700 shadow-sm break-words">
            {Object.entries(r).map(([k, v]) => <div key={k}><b>{k}</b> {String(v)}</div>)}</li>))}</ul>
        <button onClick={() => { try { localStorage.removeItem(STUCK_KEY); } catch { /* */ } setStuck([]); }} className="mt-2 min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm">Clear</button>
      </section>}
    </Page>
  );
}

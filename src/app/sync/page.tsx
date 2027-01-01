'use client';
import { Busy, Page } from '@/components/ui';
import { useEffect, useState } from 'react';
import type { OutboxItem } from '@/lib/db';
import { conflictItems, counts, dismissConflict, pendingItems, retryConflict, subscribe } from '@/lib/outbox';
import { pendingPhotoCount, uploadPendingPhotos } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { MINE, STUCK_KEY } from '@/components/SwRegister';

const KIND: Record<string, string> = { 'checklist.start': 'Checklist started', 'checklist.step': 'Checklist step', 'batch.load': 'Batch loaded', 'batch.next': 'Next cycle prepared', 'batch.pieces': 'Batch pieces changed', 'history.link': 'Earlier cycles linked', 'history.archive': 'Older batches archived', 'admin.fix': 'Admin correction', 'history.sheet': 'Cycles from the sheet', 'cycle.start': 'Cycle started',
  'reading.add': 'Reading', 'plan.add': 'Plan', 'plan.close': 'Plan done / cancelled', 'handover.seen': 'Handover seen', 'cycle.shutdown': 'Shut down', 'cycle.end': 'Cycle ended', 'machine.down': 'Machine down', 'machine.up': 'Machine up', 'maintenance.start': 'Maintenance start', 'maintenance.end': 'Back from maintenance', 'maintenance.part': 'Part / change', 'maintenance.log': 'Maintenance work log', 'repair.send': 'Sent for repair', 'repair.back': 'Repair back', 'stock.old_chocolate': 'Old chocolate', 'box.create': 'New box', 'box.put': 'Put in box', 'box.take': 'Out of box', 'box.edit': 'Box rules', 'box.confirm': 'Confirmed in box', 'box.check': 'Box check', 'machine.photos': 'Machine photos',
  'person_session.open_offline': 'Sign-in (offline)', 'laser.issue': 'Issued to laser', 'job.edit': 'Laser / polish job corrected', 'laser.cancel': 'Laser job cancelled', 'laser.receive_separate': 'Laser received (separated)',
  'laser.send': 'Laser work sent', 'laser.resend': 'Laser work sent again', 'laser.receive_facing': 'Laser received (facing)', 'laser.receive_pkt_block': 'Laser received (block)', 'laser.receive_pkt_chocolate': 'Laser received (chocolate)', 'polish.issue': 'Issued to polish',
  'polish.receive': 'Polish received', 'polish.send': 'Polish work sent', 'polish.resend': 'Polish work sent again', 'polish.cancel': 'Polish cancelled', 'polish.ghanti': 'Ghanti chosen', 'transfer.dept': 'Transfer', 'owner.issue': 'Issued to owner', 'final.details': 'Final details', 'hold.release': 'From hold box', 'hold.decide': 'Held: OK / REJECT', 'hold.handover': 'Held: handed to Deenanath', 'hold.audit': 'Held: verified', 'hold.handover_cancel': 'Handover taken back' };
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
        {pending.length || conf.length || photos ? <p>{pending.length} older entr{pending.length === 1 ? 'y' : 'ies'} waiting · {photos} photo{photos === 1 ? '' : 's'} to upload</p>
          : <p className="mt-1 font-medium text-emerald-800">Online-only mode active — every save goes straight to the server.</p>}
        {/* always tappable while entries wait: it checks the server itself, the phone's offline flag can be stale (plan 16-12-2026) */}
        {pending.length > 0 && <button disabled={busy || !online} onClick={async () => { setBusy(true); setErr(await syncNow()); setBusy(false); }}
                className="mt-3 h-12 w-full rounded-xl btn-liquid font-semibold disabled:opacity-40">{busy ? <Busy>Syncing…</Busy> : online ? 'Send the older entries now' : 'Reconnect to send them'}</button>}
        {/* a photo that would not upload holds only the entries of its own batch / machine; try it again here (owner 16-12-2026) */}
        {photos > 0 && <button disabled={busy || !online} onClick={async () => { setBusy(true); const n = await uploadPendingPhotos().catch(() => 0); setErr((await syncNow()) ?? (n ? null : 'The photo could not be uploaded yet. Check the internet and try again.')); setBusy(false); }}
          className="mt-2 h-12 w-full rounded-xl border border-slate-300 bg-white font-semibold text-slate-900 disabled:opacity-40">Retry photo upload ({photos})</button>}
        {err && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-red-800">{err}</p>}
      </div>
      {conf.length > 0 && <section>
        <h2 className="mb-2 font-bold text-red-700">Needs review ({conf.length})</h2>
        <p className="mb-2 text-sm text-slate-600">The server refused these entries. Retry sends one again exactly as it was (e.g. after a fix on the server). If it was done again another way, dismiss it.</p>
        <ul className="space-y-2">{conf.map((c) => (
          <li key={c.client_id} className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm">
            <div className="font-semibold">{KIND[c.kind] ?? c.kind} · {t(c.device_time)}</div>
            <div className="text-red-800">{c.error}</div>
            <div className="mt-2 flex gap-2">
              <button disabled={busy} onClick={async () => { setBusy(true); await retryConflict(c.client_id); setErr(await syncNow()); setBusy(false); }}
                className="min-h-11 rounded-lg btn-liquid px-4 font-semibold disabled:opacity-40">Retry</button>
              <button onClick={() => void dismissConflict(c.client_id)} className="min-h-11 rounded-lg border border-red-300 bg-white px-3">Dismiss</button></div>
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

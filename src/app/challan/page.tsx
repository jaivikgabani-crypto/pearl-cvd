'use client';
// Delivery challan for job work (owner 09-12-2026: "if stock is issued for process, an option to print a challan").
// /challan?type=laser|polish|transfer|cylinder|repair&ids=<id>,<id>  — one challan per job, printed one after the other (A4).
// &one=1: ONE challan for several jobs going to the same party (owner 09-12-2026: several chocolates to the outside laser,
// several cylinder lots to the same refiller): one header, all items with their job number, a scan code per job.
// Each challan carries its number as a QR code and a Code 128 barcode: scanned in the app (Scan) it opens the receive
// screen of that job (owner 09-12-2026). Department transfers and gas cylinders for refilling too.
// Just issued on this phone: waits until the job reaches the server, like the owner issue slip.
import { PeCode, PeCodes } from '@/components/PeCode';
import { useRouter, useSearchParams } from 'next/navigation';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Busy, Button, Empty, Loading, Page } from '@/components/ui';
import RouteLine from '@/components/RouteLine';
import { LAB, place } from '@/lib/route';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';
import PhotoInput from '@/components/PhotoInput';
import { type PhotoRef, photoLinks, photosUploaded, uploadPendingPhotos } from '@/lib/photos';
import { announce } from '@/lib/saved';

type Piece = { job?: string; piece_no: string; type: string; cell_no?: number | null; side?: string | null; weight: number | null; length: number | null; width: number | null; height: number | null };
type Job = { id: string; job_no: string | null; challan_no: string | null; issued_at: string; status: string; process: string; outside: boolean;
  to: { name: string; mobile?: string | null; address?: string | null; gstin?: string | null } | null; issued_by: string | null; taken_by: string | null; /** in-house laser only: every machine it ran on (0150) */ machines?: string[];
  rate: number | null; rate_basis: string | null; notes: string | null; batch_no: string | null; pieces: Piece[];
  vehicle_no?: string | null; expected_back?: string | null; cylinders?: { job?: string; type: string; qty: number; nos: string | null; back: number | null }[];
  parts?: { job?: string; part_name: string; serial: string | null; qty: number; problem: string | null; back_serial: string | null; back_ok: boolean | null }[] };
type Kind = 'laser' | 'polish' | 'transfer' | 'cylinder' | 'repair';
type Data = { type: Kind; site: { name: string; company: string | null; address: string | null; gstin: string | null } | null; jobs: Job[] };
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const KIND: Record<Kind, string> = { laser: 'Laser job work', polish: 'Polish job work', transfer: 'Department transfer', cylinder: 'Gas cylinders for refilling', repair: 'Machine parts for repair' };
const BACK: Record<Kind, string> = { laser: '/laser', polish: '/polish', transfer: '/laser', cylinder: '/cylinders', repair: '/maintenance' };
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
/** several jobs to the same party → one challan: items keep their job number */
function combine(jobs: Job[]): Job {
  const no = (j: Job) => j.job_no ?? j.challan_no ?? '';
  const last = [...jobs].sort((a, b) => b.issued_at.localeCompare(a.issued_at))[0];
  return { ...last, id: 'combined', job_no: null, challan_no: null, process: uniq(jobs.flatMap((j) => j.process.split(' · '))).join(' · '),
    batch_no: uniq(jobs.map((j) => j.batch_no)).join(', ') || null, issued_by: uniq(jobs.map((j) => j.issued_by)).join(', ') || null,
    taken_by: uniq(jobs.map((j) => j.taken_by)).join(', ') || null, machines: uniq(jobs.flatMap((j) => j.machines ?? [])), vehicle_no: uniq(jobs.map((j) => j.vehicle_no)).join(', ') || null,
    notes: uniq(jobs.map((j) => j.notes)).join(' · ') || null, rate: uniq(jobs.map((j) => j.rate?.toString())).length === 1 ? jobs[0].rate : null,
    status: jobs.every((j) => j.status === 'back') ? 'back' : jobs.every((j) => j.status === 'cancelled') ? 'cancelled' : 'out',
    pieces: jobs.flatMap((j) => j.pieces.map((p) => ({ ...p, job: no(j) }))),
    cylinders: jobs.flatMap((j) => (j.cylinders ?? []).map((c) => ({ ...c, job: no(j) }))),
    parts: jobs.flatMap((j) => (j.parts ?? []).map((c) => ({ ...c, job: no(j) }))) };
}
/** QR (phones) + Code 128 (barcode guns) of the challan number: scanning it in the app opens the job to receive it */
function JobCodes({ kind, id, no, small }: { kind: Kind; id: string; no: string; small?: boolean }) {
  const bar = useRef<SVGSVGElement>(null); const [qr, setQr] = useState('');
  useEffect(() => { void QRCode.toString(`PEARLJOB|${kind}|${id}|${no}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 }).then(setQr); }, [kind, id, no]);
  useEffect(() => { if (bar.current) try { JsBarcode(bar.current, no, { format: 'CODE128', height: 36, width: 1.6, displayValue: false, margin: 0 }); } catch { /* not encodable: QR still works */ } }, [no]);
  return (
    <div className="flex items-center gap-3">
      <div className={`${small ? 'h-14 w-14' : 'h-20 w-20'} shrink-0 [&_svg]:h-full [&_svg]:w-full`} style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${no}`} dangerouslySetInnerHTML={{ __html: qr }} />
      <div className="min-w-0"><svg ref={bar} className="h-9 max-w-full" aria-label={`Barcode ${no}`} /><p className="font-mono text-sm">{no}</p>
        {!small && <p className="text-xs text-slate-500">{kind === 'transfer' ? 'Scan in the app to open this transfer' : 'Scan in the app to receive'}</p>}</div>
    </div>);
}
/** photos on a challan (owner 10-12-2026): add from camera or gallery, printed with the challan; × takes a wrong one off.
 *  Photos are fetched as files (not links) so they also print on phones, where the challan becomes a PDF. */
function ChallanPhotos({ kind, jobIds, addTo }: { kind: Kind; jobIds: string[]; addTo: string }) {
  const [list, setList] = useState<{ id: string; url: string }[] | null>(null);
  const [add, setAdd] = useState<PhotoRef[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const key = jobIds.join(',');
  const load = async () => {
    const { data, error } = await supabase().rpc('challan_photos', { p_type: kind, p_ids: jobIds });
    if (error) { setList([]); return; }
    const rows = (data ?? []) as { id: string; path: string }[];
    const links = await photoLinks(rows.map((r) => r.path));
    const got = await Promise.all(rows.map(async (r) => {
      const blob = links[r.path] ? await fetch(links[r.path]).then((x) => (x.ok ? x.blob() : null)).catch(() => null) : null;
      return blob ? { id: r.id, url: URL.createObjectURL(blob) } : null;
    }));
    setList(got.filter((x): x is { id: string; url: string } => !!x));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the jobs change
  useEffect(() => { void load(); }, [kind, key]);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await uploadPendingPhotos().catch(() => 0);
      if (!(await photosUploaded(add.map((x) => x.id)))) return setErr('The photo could not be uploaded. Check the internet and try again.');
      const { error } = await supabase().rpc('challan_add_photos', { p_type: kind, p_id: addTo, p_photos: add });
      if (error) return setErr(error.message.replace(/_/g, ' '));
      setAdd([]); announce({ level: 'small', title: 'Photo added to the challan' }); await load();
    } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!window.confirm('Take this photo off the challan?')) return;
    const { error } = await supabase().rpc('challan_remove_photo', { p_photo: id });
    if (error) setErr(error.message.replace(/_/g, ' ')); else setList((l) => (l ?? []).filter((x) => x.id !== id));
  };
  const has = (list?.length ?? 0) > 0;
  return (
    <section aria-label="Challan photos" className={has ? '' : 'no-print'}>
      {has && <><p className="mb-1 text-sm text-slate-500">Photos</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-3">{list!.map((p) => (
          <figure key={p.id} className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 print:break-inside-avoid">
            {/* eslint-disable-next-line @next/next/no-img-element -- local file of the photo, prints on every device */}
            <img src={p.url} alt="Challan photo" className="h-44 w-full object-contain print:h-48" />
            <button type="button" onClick={() => void remove(p.id)} aria-label="Remove photo" className="no-print absolute right-1 top-1 h-8 w-8 rounded-full bg-black/60 text-white">×</button>
          </figure>))}</div></>}
      <div className="no-print mt-2 rounded-xl border border-dashed border-slate-300 p-3">
        <PhotoInput label="Add photos to this challan (camera or gallery)" kind="challan" value={add} onChange={setAdd} />
        {add.length > 0 && <button disabled={busy} onClick={() => void save()} className="mt-2 h-12 w-full rounded-xl bg-slate-900 font-semibold text-white disabled:opacity-50">
          {busy ? <Busy>Saving…</Busy> : `Add ${add.length} photo${add.length > 1 ? 's' : ''} to the challan`}</button>}
        {err && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">{err}</p>}
        {list === null && <Loading text="Loading photos…" inline />}
      </div>
    </section>);
}
const dims = (p: Piece) => (p.length || p.width || p.height ? `${f2(p.length)}×${f2(p.width)}×${f2(p.height)}` : '—');

function ChallanInner() {
  const sp = useSearchParams(); const router = useRouter(); const { online } = useSession();
  const t0 = sp.get('type'); const type: Kind = t0 === 'polish' || t0 === 'transfer' || t0 === 'cylinder' || t0 === 'repair' ? t0 : 'laser'; const one = sp.get('one') === '1'; const ids = (sp.get('ids') ?? '').split(',').filter(Boolean); const back = sp.get('back') ?? BACK[type];
  const [d, setD] = useState<Data | null | undefined>(undefined); const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!online || !ids.length) return;
    let stop = false;
    void supabase().rpc('process_challan', { p_type: type, p_ids: ids }).then(({ data }) => {
      if (stop) return;
      const got = data as Data | null;
      if (got && got.jobs.length >= ids.length) setD(got);
      else if (tries < 20) { if (got?.jobs.length) setD(got); setTimeout(() => { if (!stop) setTries((t) => t + 1); }, 2000); }   // just issued: wait for it to reach the server
      else setD(got && got.jobs.length ? got : null);
    });
    return () => { stop = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ids comes from the address
  }, [sp, online, tries]);

  const title = 'Challan';
  if (!ids.length) return <Page back title={title}><Empty>No job chosen.</Empty></Page>;
  if (!online && !d) return <Page back title={title}><Empty>The challan needs internet. The issue is saved on this phone and will be sent.</Empty></Page>;
  if (d === undefined) return <Page back title={title}><p className="text-slate-500">{tries ? 'Sending the issue… the challan opens when it is saved.' : 'Loading…'}</p></Page>;
  if (d === null) return <Page back title={title}><Empty>Challan not found.</Empty></Page>;
  const waiting = ids.length - d.jobs.length;
  // one challan only for one party: different parties get their own challan
  const parties = uniq(d.jobs.map((j) => j.to?.name ?? '—'));
  const merge = one && d.jobs.length > 1 && parties.length === 1;
  const docs: { j: Job; src: Job[] }[] = merge ? [{ j: combine(d.jobs), src: d.jobs }] : d.jobs.map((j) => ({ j, src: [j] }));
  return (
    <Page wide title={merge ? `Challan · ${d.jobs.length} jobs` : d.jobs.length === 1 ? `Challan ${d.jobs[0].challan_no ?? d.jobs[0].job_no ?? ''}` : `${d.jobs.length} challans`} sub={merge ? `${KIND[type]} · ${parties[0]}` : KIND[type]}
      action={<span className="no-print flex gap-2"><Button kind="ghost" onClick={() => router.push(back)}>Done</Button><Button onClick={() => void printDoc({ name: d.jobs.length === 1 ? `Challan ${d.jobs[0].challan_no ?? d.jobs[0].job_no ?? ''}` : `Challans ${d.jobs.length}`, w: 210, h: 297, margin: 10, pages: '.challan' })}>Print / PDF</Button></span>}>
      <style>{'@media print { header, nav, .no-print { display: none !important } @page { size: A4; margin: 10mm } .challan { break-after: page } .challan:last-child { break-after: auto } }'}</style>
      {waiting > 0 && <p className="no-print mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">{waiting} more job{waiting === 1 ? ' is' : 's are'} still being sent; open the challan again in a minute.</p>}
      {one && d.jobs.length > 1 && !merge && <p className="no-print mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">These jobs go to different parties ({parties.join(', ')}), so each has its own challan.</p>}
      <div className="space-y-6">
        {docs.map(({ j, src }) => {
          const many = src.length > 1; const nos = src.map((x) => x.job_no ?? x.challan_no).filter(Boolean) as string[];
          const when = new Date(j.issued_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
          const ct = j.pieces.reduce((s, p) => s + (Number(p.weight) || 0), 0);
          return (
            <article key={src.map((x) => x.id).join(',')} className="challan space-y-4 rounded-2xl bg-white p-4 shadow-sm print:rounded-none print:p-0 print:shadow-none">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex items-start gap-3"><img src="/logo.svg" alt="Pearl Exim" width={1340} height={1230} className="h-24 w-auto shrink-0" /><div><p className="text-lg font-bold">{d.site?.company ?? 'Pearl Exim'}</p>
                  <p className="text-sm text-slate-600">{[d.site?.name, d.site?.address].filter(Boolean).join(' · ')}{d.site?.gstin ? ` · GSTIN ${d.site.gstin}` : ''}</p></div></div>
                <div className="sm:text-right"><p className="text-xl font-bold">Delivery challan</p><p className="text-sm text-slate-600">{d.type === 'transfer' ? 'internal transfer · not for sale' : d.type === 'cylinder' ? 'empty cylinders for refilling · returnable' : d.type === 'repair' ? 'machine parts for repair · returnable · not for sale' : 'for job work · not for sale'}</p>
                  <p className="font-mono">{many ? nos.join(', ') : j.challan_no ?? j.job_no ?? '—'}</p>{j.challan_no && j.job_no && <p className="text-xs text-slate-500">Job {j.job_no}</p>}<p className="text-sm text-slate-600">{when}</p></div>
              </div>
              {/* the same way of saying it as on the screens (owner 23-12-2026); a challan is a record, so its pieces come from the Lab Office */}
              <RouteLine r={{ from: place(LAB, j.issued_by), to: d.type === 'transfer' || j.outside ? place(j.to?.name ?? '—', j.outside && (d.type === 'laser' || d.type === 'polish') ? `outside ${d.type}` : null) : place(d.type === 'polish' ? 'Polish' : d.type === 'laser' ? 'Laser' : j.to?.name ?? '—', d.type === 'polish' || d.type === 'laser' ? j.to?.name : null), purpose: j.process || KIND[d.type] }} />
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <div><span className="text-slate-500">Sent to</span><p className="font-semibold">{j.to?.name ?? '—'}{j.outside || d.type === 'transfer' ? '' : ' (in-house)'}</p>
                  {j.to?.mobile && <p>{j.to.mobile}</p>}{j.to?.address && <p>{j.to.address}</p>}{j.to?.gstin && <p>GSTIN {j.to.gstin}</p>}</div>
                <div><span className="text-slate-500">Process</span><p className="font-semibold">{j.process}</p>{j.batch_no && <p>Batch <PeCodes nos={j.batch_no.split(', ')} /></p>}{!!j.machines?.length && <p>Machine {j.machines.join(' + ')}</p>}
                  {j.rate != null && <p>Rate {j.rate} {j.rate_basis === 'per_piece' ? 'per piece' : 'per ct'}</p>}{j.vehicle_no && <p>Vehicle {j.vehicle_no}</p>}{j.expected_back && <p>Expected back {new Date(j.expected_back).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>}</div>
                <div><span className="text-slate-500">Given by · taken by</span><p className="font-semibold">{j.issued_by ?? '—'} · {j.taken_by ?? '—'}</p>
                  {j.status === 'cancelled' && <p className="font-bold text-red-700">CANCELLED</p>}{j.status === 'back' && <p className="font-semibold text-emerald-700">Received back</p>}</div>
              </div>
              {many ? <div className="flex flex-wrap gap-x-6 gap-y-3">{src.filter((x) => x.job_no ?? x.challan_no).map((x) => <JobCodes key={x.id} small kind={d.type} id={x.id} no={x.job_no ?? x.challan_no ?? ''} />)}
                  <p className="w-full text-xs text-slate-500">Scan a job&apos;s code in the app to receive that job.</p></div>
                : (j.challan_no ?? j.job_no) && <JobCodes kind={d.type} id={j.id} no={j.job_no ?? j.challan_no ?? ''} />}
              {d.type === 'repair' ? (
                <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-500"><th className="py-1.5 pr-2">#</th>{many && <th className="pr-2">Job</th>}<th className="pr-2">Part</th><th className="pr-2">Serial no</th><th className="pr-2 text-right">Qty</th><th>Problem</th>{j.status === 'back' && <th className="text-right">Back</th>}</tr></thead>
                  <tbody>{(j.parts ?? []).map((c, k) => <tr key={k} className="border-b border-slate-100"><td className="py-1.5 pr-2">{k + 1}</td>{many && <td className="pr-2 font-mono text-xs">{c.job}</td>}<td className="pr-2 font-semibold">{c.part_name}</td>
                    <td className="pr-2 font-mono text-xs">{c.serial ?? '—'}</td><td className="pr-2 text-right tabular-nums">{c.qty}</td><td className="text-slate-600">{c.problem ?? '—'}</td>
                    {j.status === 'back' && <td className="text-right text-xs">{c.back_ok === false ? 'not repaired' : 'ok'}{c.back_serial && c.back_serial !== c.serial ? ` · ${c.back_serial}` : ''}</td>}</tr>)}</tbody>
                  <tfoot><tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5" colSpan={many ? 4 : 3}>Total</td><td className="pr-2 text-right tabular-nums">{(j.parts ?? []).reduce((a, c) => a + c.qty, 0)}</td><td colSpan={2} /></tr></tfoot>
                </table></div>) : d.type === 'cylinder' ? (
                <table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-500"><th className="py-1.5 pr-2">#</th>{many && <th className="pr-2">Lot</th>}<th className="pr-2">Cylinder</th><th className="pr-2 text-right">Qty</th><th>Cylinder numbers</th>{j.status === 'back' && <th className="text-right">Back</th>}</tr></thead>
                  <tbody>{(j.cylinders ?? []).map((c, k) => <tr key={k} className="border-b border-slate-100"><td className="py-1.5 pr-2">{k + 1}</td>{many && <td className="pr-2 font-mono text-xs">{c.job}</td>}<td className="pr-2 font-semibold">{c.type}</td>
                    <td className="pr-2 text-right tabular-nums">{c.qty}</td><td className="text-slate-600">{c.nos ?? '—'}</td>{j.status === 'back' && <td className="text-right tabular-nums">{c.back ?? c.qty}</td>}</tr>)}</tbody>
                  <tfoot><tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5" colSpan={many ? 3 : 2}>Total</td><td className="pr-2 text-right tabular-nums">{(j.cylinders ?? []).reduce((a, c) => a + c.qty, 0)}</td><td colSpan={2} /></tr></tfoot>
                </table>) : <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-500">
                    <th className="py-1.5 pr-2">#</th>{many && <th className="pr-2">Job</th>}<th className="pr-2">Piece</th>{d.type === 'polish' && <th className="pr-2">Cell · side</th>}
                    <th className="pr-2 text-right">Weight ct</th><th className="text-right">L×W×H mm</th></tr></thead>
                  <tbody>{j.pieces.map((p, k) => (
                    <tr key={`${p.piece_no}-${k}`} className="border-b border-slate-100">
                      <td className="py-1.5 pr-2 tabular-nums">{k + 1}</td>{many && <td className="pr-2 font-mono text-xs">{p.job}</td>}<td className="pr-2"><PeCode no={p.piece_no} /> <span className="text-xs text-slate-500">{p.type}</span></td>
                      {d.type === 'polish' && <td className="pr-2">{p.cell_no ?? '—'} · {p.side === 'both' ? 'both' : p.side === 'seed' ? 'seed' : 'growth'}</td>}
                      <td className="pr-2 text-right tabular-nums">{f2(p.weight)}</td><td className="whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">{dims(p)}</td></tr>))}</tbody>
                  <tfoot><tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5" colSpan={(d.type === 'polish' ? 3 : 2) + (many ? 1 : 0)}>{j.pieces.length} piece{j.pieces.length === 1 ? '' : 's'}</td>
                    <td className="pr-2 text-right tabular-nums">{ct > 0 ? ct.toFixed(2) : '—'}</td><td /></tr></tfoot>
                </table>
              </div>}
              {j.notes && <p className="text-sm"><span className="text-slate-500">Remarks:</span> {j.notes}</p>}
              <ChallanPhotos kind={d.type} jobIds={src.map((x) => x.id)} addTo={src[0].id} />
              <div className="grid grid-cols-2 gap-8 pt-10 text-sm">
                <div className="border-t border-slate-400 pt-1">Issued by (signature)</div><div className="border-t border-slate-400 pt-1 text-right">Received by (signature)</div>
              </div>
            </article>);
        })}
      </div>
    </Page>
  );
}

export default function ChallanPage() { return <Suspense><ChallanInner /></Suspense>; }

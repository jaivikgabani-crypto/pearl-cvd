'use client';
// The Pearl Exim delivery challan for repairs (owner 24-12-2026), one A4 page like the paper book: logo, To, date, challan number, DESCRIPTION OF GOODS,
// total, signature and the company foot, with a small code that opens "receive back" when scanned in the app.
// A narrow phone shows a plain list instead (25-12-2026: the A4 table was squeezed); the A4 page still is what Print / PDF makes, also there.
// Address, e-mail, contact, GST and who signs come from Admin → Site → Company (never from the code).
import QRCode from 'qrcode';
import { Fragment, useEffect, useState } from 'react';
import { addressUnder, goodsLine, isBack, type RLine } from '@/lib/maintenance';

export type ChallanSite = { name: string; company: string | null; address: string | null; gstin: string | null; email?: string | null; phone?: string | null; signatory?: string | null; signatory_title?: string | null };
export type RepairDoc = { ids: { id: string; no: string }[]; no: string; date: string; status: string; to: { name: string; mobile?: string | null; address?: string | null; gstin?: string | null } | null; taken_by: string | null; vehicle_no?: string | null; expected_back?: string | null; notes: string | null; parts: RLine[] };

const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
const money = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
function Code({ id, no }: { id: string; no: string }) {
  const [svg, setSvg] = useState(''); useEffect(() => { void QRCode.toString(`PEARLJOB|repair|${id}|${no}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 }).then(setSvg); }, [id, no]);
  return <div className="text-center"><div className="h-[20mm] w-[20mm] bg-white [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} role="img" aria-label={`Receive back code ${no}`} dangerouslySetInnerHTML={{ __html: svg }} /></div>;
}

export default function RepairChallan({ d, site }: { d: RepairDoc; site: ChallanSite | null }) {
  // always one page: the more lines, the tighter the table
  const n = d.parts.length; const [size, pad] = n <= 3 ? ['text-[14px] leading-snug', 'py-2'] : n <= 6 ? ['text-[12px] leading-snug', 'py-1.5'] : n <= 12 ? ['text-[10.5px] leading-tight', 'py-1'] : n <= 18 ? ['text-[9px] leading-tight', 'py-0.5'] : ['text-[7px] leading-none', 'py-0.5'];
  const blanks = Math.max(0, 6 - n); const inline = n > 6;   // "For: …" on the same line as the model when there are many
  const total = d.parts.reduce((a, p) => a + (Number(p.value) || 0), 0); const qty = d.parts.reduce((a, p) => a + p.qty, 0); const cell = 'border border-slate-900 px-2 align-top'; const foot = [['Regd. Office', site?.address], ['Email', site?.email], ['Contact', site?.phone], ['GST', site?.gstin]].filter(([, v]) => v) as [string, string][];
  const status = d.status === 'back' ? 'Received back' : d.status === 'cancelled' ? 'CANCELLED' : d.parts.some(isBack) ? `${d.parts.filter(isBack).length} of ${n} back` : null;
  const under = addressUnder(d.to?.name, d.to?.address); const back = d.expected_back ? dmy(`${d.expected_back}T12:00:00Z`) : null;
  const noFoot = <p className="no-print mt-4 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900" role="status">The foot of the challan is empty: an Admin adds the address, e-mail, contact, GST and who signs in Admin → Site → Company.</p>;
  return (<>
    <section aria-label={`Challan ${d.no}`} className="surface space-y-3 rounded-2xl p-4 sm:hidden print:hidden!">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-slate-600">To</p><p className="text-lg font-bold leading-snug">{d.to?.name ?? '—'}</p>{under && <p className="whitespace-pre-line text-sm text-slate-700">{under}</p>}{d.to?.mobile && <p className="text-sm text-slate-700">{d.to.mobile}</p>}{d.to?.gstin && <p className="text-sm text-slate-700">GST {d.to.gstin}</p>}</div>
        <div className="shrink-0 text-right"><p className="text-xs text-slate-600">Challan</p><p className="text-lg font-bold tabular-nums">{d.no}</p><p className="text-sm tabular-nums text-slate-700">{dmy(d.date)}</p></div></div>
      {status && <p className={`text-sm font-semibold ${d.status === 'cancelled' ? 'text-red-700' : 'text-emerald-800'}`}>{status}</p>}
      <ol className="divide-y divide-slate-200 border-y border-slate-200" aria-label="Goods">{d.parts.map((p, i) => { const g = goodsLine(p); return (
        <li key={p.id ?? i} className="flex gap-3 py-2.5 text-sm"><span className="w-5 shrink-0 tabular-nums text-slate-600">{i + 1}</span><div className="min-w-0 flex-1"><p className="font-semibold">{g.head}</p>{g.sub && <p className="break-words text-slate-700">{g.sub}</p>}{p.problem && <p className="text-slate-700">For: {p.problem}</p>}</div>
          <div className="shrink-0 text-right tabular-nums"><p className="font-semibold">{p.qty} pc{p.qty === 1 ? '' : 's'}</p>{p.value != null && <p className="text-slate-700">₹{money(Number(p.value))}</p>}</div></li>); })}</ol>
      <p className="flex justify-between text-sm font-bold tabular-nums"><span>Total {qty} pc{qty === 1 ? '' : 's'}</span><span>{total ? `₹${money(total)}` : ''}</span></p>
      <p className="text-sm text-slate-700">{[back && `Back by ${back}`, d.taken_by && `Taken by ${d.taken_by}`, d.vehicle_no && `Vehicle ${d.vehicle_no}`, d.notes].filter(Boolean).join(' · ')}</p>
      <p className="text-xs text-slate-600">Print / PDF makes the full A4 challan with logo, signature and code.</p>{!foot.length && noFoot}
    </section>
    <article aria-label={`Delivery challan ${d.no}`} className="challan a4-challan flex min-h-[260mm] flex-col rounded-2xl bg-white p-6 text-slate-900 shadow-sm max-sm:hidden print:flex! print:min-h-[262mm]! print:rounded-none print:p-0! print:shadow-none!">
      <div className="flex items-start justify-between gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- prints on every device */}
        <img src="/logo.svg" alt={site?.company ?? 'Pearl Exim'} width={1340} height={1230} className={`${n > 14 ? 'h-20' : 'h-28'} w-auto shrink-0`} />
        <div className="text-right"><h2 className="text-xl font-bold tracking-wide">DELIVERY CHALLAN</h2><p className="text-sm text-slate-700">Returnable · machine parts for repair</p>{status && <p className="no-print mt-1 text-sm font-semibold text-emerald-800">{status}</p>}</div></div>
      <div className="mt-4 flex items-start justify-between gap-4 text-[15px]">
        <div className="min-w-0"><p><span className="text-slate-700">To: </span><b className="text-base">{d.to?.name ?? '—'}</b></p>{under && <p className="whitespace-pre-line text-sm">{under}</p>}{d.to?.mobile && <p className="text-sm">{d.to.mobile}</p>}{d.to?.gstin && <p className="text-sm">GST {d.to.gstin}</p>}</div>
        <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-3 text-right"><dt className="text-slate-700">Date</dt><dd className="font-semibold tabular-nums">{dmy(d.date)}</dd><dt className="text-slate-700">Challan Number</dt><dd className="text-lg font-bold tabular-nums">{d.no}</dd></dl></div>
      <h3 className="mt-4 text-center text-sm font-bold tracking-widest">DESCRIPTION OF GOODS</h3>
      <table className={`mt-2 w-full border-collapse ${size}`}>
        <thead><tr className="bg-slate-100 text-left font-semibold"><th className={`${cell} w-16 whitespace-nowrap py-1.5 text-center`}>S. No.</th><th className={`${cell} py-1.5`}>Item(s)</th><th className={`${cell} w-14 py-1.5 text-center`}>Qty</th><th className={`${cell} w-24 py-1.5 text-right`}>Value</th></tr></thead>
        <tbody>{d.parts.map((p, i) => { const g = goodsLine(p); return (
          <tr key={p.id ?? i}><td className={`${cell} ${pad} text-center tabular-nums`}>{i + 1}</td><td className={`${cell} ${pad}`}><b>{g.head}</b>{inline ? <span className="break-words"> · {[g.sub, p.problem && `For: ${p.problem}`].filter(Boolean).join(' · ')}</span> : <>{g.sub && <span className="block break-words">{g.sub}</span>}{p.problem && <span className="block text-slate-700">For: {p.problem}</span>}</>}</td>
            <td className={`${cell} ${pad} text-center tabular-nums`}>{p.qty}</td><td className={`${cell} ${pad} text-right tabular-nums`}>{p.value != null ? money(Number(p.value)) : ''}</td></tr>); })}
          {Array.from({ length: blanks }, (_, i) => <tr key={`b${i}`} aria-hidden><td className={`${cell} h-9`} /><td className={cell} /><td className={cell} /><td className={cell} /></tr>)}</tbody>
        <tfoot><tr className="font-bold"><td className={`${cell} py-1.5`} /><td className={`${cell} py-1.5 text-right`}>Total</td><td className={`${cell} py-1.5 text-center tabular-nums`}>{qty}</td><td className={`${cell} py-1.5 text-right tabular-nums`}>{total ? money(total) : ''}</td></tr></tfoot>
      </table>
      <p className="mt-2 text-sm text-slate-700">Not for sale. To be returned after repair{back ? ` by ${back}` : ''}.{d.taken_by ? ` Taken by ${d.taken_by}.` : ''}{d.vehicle_no ? ` Vehicle ${d.vehicle_no}.` : ''}{d.notes ? ` ${d.notes}` : ''}</p>
      <div className="mt-auto flex items-end justify-between gap-4 pt-3">
        <div className="flex flex-wrap gap-4">{d.ids.map((x) => <div key={x.id}><Code id={x.id} no={x.no} /><p className="mt-1 text-[10px] text-slate-700">{d.ids.length > 1 ? x.no : 'Receive back'}</p></div>)}</div>
        <div className="text-center text-sm"><p>Received by</p><p className="mt-12 w-36 border-t border-slate-900 pt-1">Signature</p></div>
        <div className="text-center text-sm"><p>For <b>{site?.company ?? 'Pearl Exim'}</b></p><p className="mt-12 w-48 border-t border-slate-900 pt-1"><b>{site?.signatory ?? 'Authorised signatory'}</b>{site?.signatory_title && <><br />{site.signatory_title}</>}</p></div></div>
      {foot.length > 0 ? <footer className="mt-5 block! border-t-2 border-slate-900 pt-2 text-center text-xs leading-relaxed">{foot.map(([k, v], i) => <Fragment key={k}>{i === 0 ? null : i === 1 && foot[0][0] === 'Regd. Office' ? <br /> : ' · '}<span><b>{k}:</b> {v}</span></Fragment>)}</footer>
        : noFoot}
    </article></>);
}

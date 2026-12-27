'use client';
// The official Pearl Exim challan, one A4 page, for gas refill and for repair (owner 27-12-2026): PEARL EXIM, To, date and Challan No,
// what it is for, S.No | Description | QTY | C/Amount | Total Amount with a Total row, the signatory and the red foot.
// Name, address, e-mail, contact, GST and who signs come from Admin → Parties → Company (never from the code).
// A narrow phone shows a plain list instead (25-12-2026: the A4 table was squeezed); the A4 page still is what Print / PDF makes, also there.
import type { ReactNode } from 'react';
import { addressUnder } from '@/lib/maintenance';

export type ChallanSite = { name: string; company: string | null; address: string | null; gstin: string | null; email?: string | null; phone?: string | null; signatory?: string | null; signatory_title?: string | null };
export type ChallanTo = { name: string; line2?: string | null; mobile?: string | null; address?: string | null; gstin?: string | null } | null;
export type ChallanLine = { key: string; head: string; sub?: string | null; note?: string | null; qty: number; rate: number | null; total: number | null };
export type ChallanDoc = { no: string; ref?: string | null; refLabel?: string; date: string; heading: string; purpose: string; status: string | null; cancelled?: boolean; to: ChallanTo; lines: ChallanLine[]; after?: string; unit: string };

export const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
const money = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const amt = (n: number | null) => (n == null ? '' : money(n));

export default function PearlChallan({ d, site, codes }: { d: ChallanDoc; site: ChallanSite | null; codes: ReactNode }) {
  // always one page: the more lines, the tighter the table
  const n = d.lines.length; const [size, pad] = n <= 3 ? ['text-[14px] leading-snug', 'py-2'] : n <= 6 ? ['text-[12px] leading-snug', 'py-1.5'] : n <= 12 ? ['text-[10.5px] leading-tight', 'py-1'] : n <= 18 ? ['text-[9px] leading-tight', 'py-0.5'] : ['text-[7px] leading-none', 'py-0.5'];
  const blanks = Math.max(0, 6 - n); const inline = n > 6;
  const qty = d.lines.reduce((a, l) => a + l.qty, 0); const priced = d.lines.some((l) => l.total != null); const total = d.lines.reduce((a, l) => a + (l.total ?? 0), 0);
  const cell = 'border border-slate-900 px-2 align-top';
  const name = site?.company ?? 'Pearl Exim';
  const under = addressUnder(d.to?.name, d.to?.address);
  const contact = [site?.email && `Email: ${site.email}`, site?.phone && `Contact: ${site.phone}`].filter(Boolean).join(' || ');
  const hasFoot = !!(site?.address || contact || site?.gstin);
  const noFoot = <p className="no-print mt-4 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900" role="status">The foot of the challan is empty: an Admin adds the address, e-mail, contact, GST and who signs in Admin → Parties → Company.</p>;
  return (<>
    <section aria-label={`Challan ${d.no}`} className="surface space-y-3 rounded-2xl p-4 sm:hidden print:hidden!">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-slate-600">To</p><p className="text-lg font-bold leading-snug">{d.to?.name ?? '—'}</p>{d.to?.line2 && <p className="text-sm text-slate-700">{d.to.line2}</p>}{under && <p className="whitespace-pre-line text-sm text-slate-700">{under}</p>}{d.to?.mobile && <p className="text-sm text-slate-700">{d.to.mobile}</p>}{d.to?.gstin && <p className="text-sm text-slate-700">GST {d.to.gstin}</p>}</div>
        <div className="shrink-0 text-right"><p className="text-xs text-slate-600">Challan No</p><p className="text-lg font-bold tabular-nums">{d.no}</p><p className="text-sm tabular-nums text-slate-700">{dmy(d.date)}</p>{d.ref && <p className="text-xs text-slate-600">{d.refLabel} {d.ref}</p>}</div></div>
      <p className="text-sm font-semibold">{d.purpose}</p>
      {d.status && <p className={`text-sm font-semibold ${d.cancelled ? 'text-red-700' : 'text-emerald-800'}`}>{d.status}</p>}
      <ol className="divide-y divide-slate-200 border-y border-slate-200" aria-label="Goods">{d.lines.map((l, i) => (
        <li key={l.key} className="flex gap-3 py-2.5 text-sm"><span className="w-5 shrink-0 tabular-nums text-slate-600">{i + 1}</span><div className="min-w-0 flex-1"><p className="font-semibold">{l.head}</p>{l.sub && <p className="break-words text-slate-700">{l.sub}</p>}{l.note && <p className="text-slate-700">{l.note}</p>}</div>
          <div className="shrink-0 text-right tabular-nums"><p className="font-semibold">{l.qty} pc{l.qty === 1 ? '' : 's'}</p>{l.total != null && <p className="text-slate-700">{l.qty > 1 && l.rate != null ? `× ₹${money(l.rate)} = ` : ''}₹{money(l.total)}</p>}</div></li>))}</ol>
      <p className="flex justify-between text-sm font-bold tabular-nums"><span>Total {qty} {d.unit}{qty === 1 ? '' : 's'}</span><span>{priced ? `₹${money(total)}` : ''}</span></p>
      {d.after && <p className="text-sm text-slate-700">{d.after}</p>}
      <p className="text-xs text-slate-600">Print / PDF makes the full A4 challan with logo, signature and code.</p>{!hasFoot && noFoot}
    </section>
    <article aria-label={`Delivery challan ${d.no}`} className="challan a4-challan flex min-h-[260mm] flex-col rounded-2xl bg-white p-6 text-slate-900 shadow-sm max-sm:hidden print:flex! print:min-h-[262mm]! print:rounded-none print:p-0! print:shadow-none!">
      <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <div className="flex min-w-0 items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- prints on every device */}
          <img src="/logo.svg" alt="" width={1340} height={1230} className={`${n > 14 ? 'h-20' : 'h-28'} w-auto shrink-0`} />
          <h2 className="text-3xl font-extrabold uppercase tracking-wide">{name}</h2></div>
        <div className="shrink-0 text-right"><p className="text-lg font-bold tracking-wide">DELIVERY CHALLAN</p><p className="text-sm text-slate-700">{d.heading}</p>{d.status && <p className="no-print mt-1 text-sm font-semibold text-emerald-800">{d.status}</p>}</div></div>
      <div className="mt-4 flex items-start justify-between gap-4 text-[15px]">
        <div className="min-w-0"><p><span className="text-slate-700">To: </span><b className="text-base">{d.to?.name ?? '—'}</b></p>{d.to?.line2 && <p className="text-sm font-semibold">{d.to.line2}</p>}{under && <p className="max-w-[105mm] whitespace-pre-line text-sm">{under}</p>}{d.to?.mobile && <p className="text-sm">{d.to.mobile}</p>}{d.to?.gstin && <p className="text-sm">GST {d.to.gstin}</p>}</div>
        <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-3 text-right"><dt className="text-slate-700">Date</dt><dd className="font-semibold tabular-nums">{dmy(d.date)}</dd><dt className="text-slate-700">Challan No</dt><dd className="text-lg font-bold tabular-nums">{d.no}</dd>
          {d.ref && <><dt className="text-slate-700">{d.refLabel}</dt><dd className="tabular-nums">{d.ref}</dd></>}</dl></div>
      <p className="mt-4 border border-slate-900 bg-slate-100 px-3 py-2 text-sm font-semibold">{d.purpose}</p>
      <table className={`mt-3 w-full border-collapse ${size}`}>
        <thead><tr className="bg-slate-100 text-left font-semibold"><th className={`${cell} w-14 whitespace-nowrap py-1.5 text-center`}>S.No</th><th className={`${cell} py-1.5`}>Description</th><th className={`${cell} w-14 py-1.5 text-center`}>QTY</th><th className={`${cell} w-24 py-1.5 text-right`}>C/Amount</th><th className={`${cell} w-28 py-1.5 text-right`}>Total Amount</th></tr></thead>
        <tbody>{d.lines.map((l, i) => (
          <tr key={l.key}><td className={`${cell} ${pad} text-center tabular-nums`}>{i + 1}</td><td className={`${cell} ${pad}`}><b>{l.head}</b>{inline ? <span className="break-words">{[l.sub, l.note].filter(Boolean).map((t) => ` · ${t}`).join('')}</span> : <>{l.sub && <span className="block break-words">{l.sub}</span>}{l.note && <span className="block text-slate-700">{l.note}</span>}</>}</td>
            <td className={`${cell} ${pad} text-center tabular-nums`}>{l.qty}</td><td className={`${cell} ${pad} text-right tabular-nums`}>{amt(l.rate)}</td><td className={`${cell} ${pad} text-right tabular-nums`}>{amt(l.total)}</td></tr>))}
          {Array.from({ length: blanks }, (_, i) => <tr key={`b${i}`} aria-hidden><td className={`${cell} h-9`} /><td className={cell} /><td className={cell} /><td className={cell} /><td className={cell} /></tr>)}</tbody>
        <tfoot><tr className="font-bold"><td className={`${cell} py-1.5`} /><td className={`${cell} py-1.5 text-right`}>Total</td><td className={`${cell} py-1.5 text-center tabular-nums`}>{qty}</td><td className={`${cell} py-1.5`} /><td className={`${cell} py-1.5 text-right tabular-nums`}>{priced ? money(total) : ''}</td></tr></tfoot>
      </table>
      {d.after && <p className="mt-2 text-sm text-slate-700">{d.after}</p>}
      <div className="mt-auto flex items-end justify-between gap-4 pt-3">
        <div className="flex min-w-0 flex-wrap gap-4">{codes}</div>
        <div className="text-center text-sm"><p>Received by</p><p className="mt-12 w-32 border-t border-slate-900 pt-1">Signature</p></div>
        <div className="text-center text-sm"><p>For <b>{name}</b></p><p className="mt-12 w-44 border-t border-slate-900 pt-1"><b>{site?.signatory ?? 'Authorised signatory'}</b>{site?.signatory_title && <><br />{site.signatory_title}</>}</p></div></div>
      {hasFoot ? <footer className="mt-5 block! border-t-4 border-red-700 pt-2 text-center text-xs font-semibold leading-relaxed text-red-700">
        {site?.address && <p>{site.address}</p>}<p>{contact}{site?.gstin ? `${contact ? '\u2003' : ''}GST:${site.gstin}` : ''}</p></footer> : noFoot}
    </article></>);
}

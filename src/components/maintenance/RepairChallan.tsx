'use client';
// The repair challan (owner 24-12-2026): machine parts on the official Pearl Exim A4 page (components/PearlChallan.tsx), with a small code
// that opens "receive back" when scanned in the app. Its number stays on the paper book's series, from 147.
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import PearlChallan, { type ChallanSite, type ChallanTo, dmy } from '@/components/PearlChallan';
import { goodsLine, isBack, type RLine } from '@/lib/maintenance';

export type { ChallanSite };
export type RepairDoc = { ids: { id: string; no: string }[]; no: string; date: string; status: string; to: ChallanTo; taken_by: string | null; vehicle_no?: string | null; expected_back?: string | null; notes: string | null; parts: RLine[] };

function Code({ id, no, label }: { id: string; no: string; label: string }) {
  const [svg, setSvg] = useState(''); useEffect(() => { void QRCode.toString(`PEARLJOB|repair|${id}|${no}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 }).then(setSvg); }, [id, no]);
  return <div className="text-center"><div className="mx-auto h-[20mm] w-[20mm] bg-white [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} role="img" aria-label={`Receive back code ${no}`} dangerouslySetInnerHTML={{ __html: svg }} /><p className="mt-1 text-[10px] text-slate-700">{label}</p></div>;
}

export default function RepairChallan({ d, site }: { d: RepairDoc; site: ChallanSite | null }) {
  const n = d.parts.length; const back = d.expected_back ? dmy(`${d.expected_back}T12:00:00Z`) : null;
  const status = d.status === 'back' ? 'Received back' : d.status === 'cancelled' ? 'CANCELLED' : d.parts.some(isBack) ? `${d.parts.filter(isBack).length} of ${n} back` : null;
  // the value typed for a line is for the whole line: C/Amount is that shared over its pieces
  const lines = d.parts.map((p, i) => { const g = goodsLine(p); const total = p.value != null ? Number(p.value) : null;
    return { key: p.id ?? String(i), head: g.head, sub: g.sub, note: p.problem ? `For: ${p.problem}` : null, qty: p.qty, total, rate: total == null ? null : Math.round((total / Math.max(1, p.qty)) * 100) / 100 }; });
  return <PearlChallan site={site} d={{ no: d.no, date: d.date, heading: 'Returnable · machine parts for repair', purpose: 'Purpose: Repair. Machine parts sent for repair, returnable. Not for sale.', status, cancelled: d.status === 'cancelled', to: d.to, lines, unit: 'pc',
      after: [back && `Expected back by ${back}.`, d.taken_by && `Taken by ${d.taken_by}.`, d.vehicle_no && `Vehicle ${d.vehicle_no}.`, d.notes].filter(Boolean).join(' ') }}
    codes={d.ids.map((x) => <Code key={x.id} id={x.id} no={x.no} label={d.ids.length > 1 ? x.no : 'Receive back'} />)} />;
}

'use client';
import JsBarcode from 'jsbarcode';
import { useEffect, useRef, useState } from 'react';
import { type LabelItem, readLabels } from '@/lib/labels';

function Code128({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => { if (ref.current) JsBarcode(ref.current, value, { format: 'CODE128', height: 34, width: 1.4, margin: 0, displayValue: false }); }, [value]);
  return <svg ref={ref} className="h-[11mm] w-full" preserveAspectRatio="none" />;
}

export default function Labels() {
  const [items, setItems] = useState<LabelItem[]>([]); const [size, setSize] = useState<'thermal' | 'a4'>('thermal');
  useEffect(() => setItems(readLabels()), []);
  return (
    <main className="p-4">
      <style>{size === 'thermal'
        ? '@media print { @page { size: 50mm 25mm; margin: 0 } header, nav, .no-print { display: none !important } body { background: #fff } .label { width: 50mm; height: 25mm; page-break-after: always; border: none !important; margin: 0 !important } .sheet { display: block !important } }'
        : '@media print { @page { size: A4; margin: 8mm } header, nav, .no-print { display: none !important } body { background: #fff } .sheet { grid-template-columns: repeat(3, 1fr) !important; gap: 2mm !important } .label { border: 0.2mm dashed #999 !important } }'}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-bold">Labels ({items.length})</h1>
        <select className="h-12 rounded-xl border border-slate-300 px-3" value={size} onChange={(e) => setSize(e.target.value as 'thermal' | 'a4')}>
          <option value="thermal">Thermal 50 × 25 mm</option><option value="a4">A4 sheet, 3 across</option></select>
        <button onClick={() => window.print()} disabled={!items.length} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white disabled:opacity-40">Print</button>
      </div>
      {!items.length && <p className="text-slate-600">Nothing selected. Choose pieces in Stock or after a purchase.</p>}
      <div className="sheet grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((it, i) => (
          <div key={i} className="label flex h-[25mm] w-[50mm] flex-col justify-between overflow-hidden rounded border border-slate-300 bg-white px-[2mm] py-[1.5mm]">
            <div className="truncate text-[8.5pt] font-bold leading-tight">{it.no}</div>
            {it.barcode ? <Code128 value={it.barcode} /> : <div className="text-[7pt] text-slate-500">no barcode</div>}
            <div className="flex justify-between text-[7pt] leading-tight"><span>{it.barcode}</span><span>{it.line2}</span></div>
          </div>))}
      </div>
    </main>
  );
}

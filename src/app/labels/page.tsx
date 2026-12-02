'use client';
import JsBarcode from 'jsbarcode';
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { dimsText, type LabelItem, qrPayload, readLabels } from '@/lib/labels';

/** Code 128 sized for fast phone scanning on the TSC (203 dpi): each bar module = exactly 3 printer dots (0.375 mm), never stretched,
 *  with a blank quiet zone of 10 modules on both sides. Falls back to 2 dots only if a very long barcode would not fit the label. */
function Code128({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null); const [mm, setMm] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    JsBarcode(el, value, { format: 'CODE128', height: 40, width: 1, margin: 10, displayValue: false, background: '#ffffff' });
    const w = parseFloat(el.getAttribute('width') ?? ''), h = parseFloat(el.getAttribute('height') ?? '');
    el.setAttribute('viewBox', `0 0 ${w} ${h}`); el.removeAttribute('width'); el.removeAttribute('height');
    setMm(w * (w * 0.375 <= 46 ? 0.375 : 0.25));
  }, [value]);
  return <svg ref={ref} style={{ width: mm ? `${mm}mm` : '100%', height: '6.5mm', shapeRendering: 'crispEdges' }} preserveAspectRatio="none" className="mx-auto block" aria-label={`barcode ${value}`} />;
}

/** QR with the piece details — 18 mm, error correction M: phones and 2D guns read it in a moment. */
function QR({ value }: { value: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className="h-[18mm] w-[18mm] shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} aria-label={`QR ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function Labels() {
  const [items, setItems] = useState<LabelItem[]>([]); const [size, setSize] = useState<'thermal' | 'a4'>('thermal');
  useEffect(() => setItems(readLabels()), []);
  return (
    <main className="p-4">
      <style>{`@media print {
        header, nav, .no-print { display: none !important }
        html, body { margin: 0 !important; padding: 0 !important; height: auto !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important }
        .label { border: none !important; border-radius: 0 !important; margin: 0 !important; box-shadow: none !important }
        ${size === 'thermal'
          ? '@page { size: 50mm 30mm; margin: 0 } .sheet { display: block !important } .label { width: 50mm !important; height: 29mm !important; overflow: hidden !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always } .label:last-child { break-after: auto; page-break-after: auto }'
          : '@page { size: A4; margin: 8mm } .sheet { display: grid !important; grid-template-columns: repeat(3, 50mm) !important; gap: 2mm !important } .label { outline: 0.2mm dashed #999 }'}
      }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-bold">Labels ({items.length})</h1>
        <select className="h-12 rounded-xl border border-slate-300 px-3" value={size} onChange={(e) => setSize(e.target.value as 'thermal' | 'a4')}>
          <option value="thermal">Thermal 50 × 30 mm</option><option value="a4">A4 sheet, 3 across</option></select>
        <span className="hidden text-xs text-slate-500 sm:inline">Print dialog: paper 50 × 30 mm · margins None · scale 100%</span>
        <button onClick={() => window.print()} disabled={!items.length} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white disabled:opacity-40">Print</button>
      </div>
      {!items.length && <p className="text-slate-600">Nothing selected. Choose pieces in Stock or after a purchase.</p>}
      <div className="sheet grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((it, i) => (
          <div key={i} className="label flex h-[30mm] w-[50mm] flex-col justify-between overflow-hidden rounded border border-slate-300 bg-white px-[1.5mm] py-[1.2mm]">
            <div className="flex gap-[1.5mm]">
              <QR value={qrPayload(it)} />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-[13pt] font-black leading-none">{it.code ?? ''}</div>
                <div className="mt-[0.8mm] text-[9pt] font-bold">{it.weight != null && it.weight !== '' ? `${Number(it.weight).toFixed(2)} ct` : it.line2}</div>
                {dimsText(it) && <div className="text-[7pt]">{dimsText(it)} mm</div>}
              </div>
            </div>
            {it.barcode && <Code128 value={it.barcode} />}
          </div>))}
      </div>
    </main>
  );
}

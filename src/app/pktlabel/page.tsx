'use client';
// Packet labels after an issue (owner 20-12-2026): Brother 62 × 28.9 mm, one per packet part (-A issued, -B stays, or the whole packet).
// The labels come from the confirmation card on /laser or /polish via sessionStorage (they are made from what was just issued).
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Button, Empty } from '@/components/ui';
import { PKT_PRINT_KEY, type PktLabel } from '@/lib/packets';
import { printDoc } from '@/lib/print';

function Qr({ value }: { value: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className="h-[24mm] w-[24mm] shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function PacketLabels() {
  const [labels, setLabels] = useState<PktLabel[] | null>(null);
  useEffect(() => { try { setLabels(JSON.parse(sessionStorage.getItem(PKT_PRINT_KEY) ?? '[]') as PktLabel[]); } catch { setLabels([]); } }, []);
  if (!labels) return null;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important } .label { border: none !important; border-radius: 0 !important; margin: 0 !important }
        @page { size: 62mm 28.9mm; margin: 0 } .label { height: 28mm !important; break-after: page } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Packet label{labels.length === 1 ? '' : 's'} · {labels.length}</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        {labels.length > 0 && <button onClick={() => void printDoc({ name: `Packet ${labels.map((l) => l.code).join(' ')}`, w: 62, h: 28.9, pages: '.label' })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print</button>}
      </div>
      <p className="no-print mb-3 text-xs text-slate-500">Brother 62 × 28.9 mm · margins None · scale 100%</p>
      {!labels.length && <Empty>No labels to print. Open them again from the issue card.</Empty>}
      <div className="space-y-3">{labels.map((l, i) => (
        <div key={i} className="label mx-auto flex h-[28.9mm] w-[62mm] items-center gap-[1.5mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.5mm] text-black">
          <Qr value={l.qr} />
          <div className="min-w-0 flex-1 leading-none">
            <div className="text-[8.5pt] font-black leading-[1.1]">{l.code}</div>
            {(l.machine || l.run) && <div className="mt-[0.8mm] inline-block rounded-[0.6mm] bg-black px-[0.8mm] py-[0.5mm] text-[8pt] font-black text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">{[l.machine, l.run].filter(Boolean).join(' · ')}</div>}
            <div className="mt-[0.8mm] text-[10pt] font-black">{l.pcs} pcs · {l.ct.toFixed(2)} ct</div>
            <div className="mt-[0.6mm] text-[6.5pt] font-bold">Avg H {l.avgH !== null ? l.avgH.toFixed(2) : '–'} mm · {l.tag}</div>
          </div>
        </div>))}</div>
    </main>);
}

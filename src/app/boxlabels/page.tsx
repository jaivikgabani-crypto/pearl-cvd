'use client';
// Print all labels of a box in one go (owner 20-12-2026, Phase 2 BOX-1): one Brother 62 × 28.9 mm label per lot of the box's stock
// list, in Sr No. order (1 → 66): Sr #, the self-decoding code (CH · / PK ·), M/C + Lot, pcs, ct, avg H, size and the YELLOW / FINAL tag.
// The QR opens the record through /scan on this site (any phone camera, or the app's own scanner).
import QRCode from 'qrcode';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Empty, Loading } from '@/components/ui';
import { manifestLines, manifestQr, useManifest } from '@/lib/manifest';
import { printDoc } from '@/lib/print';

/** path = /scan?c=…; the QR holds the full link on this site (pearllgd.com, or the test copy it is printed from) */
function Qr({ path }: { path: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(`${location.origin}${path}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [path]);
  return <div className="h-[25mm] w-[25mm] shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${path}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function BoxLabelsPage() { return <Suspense><BoxLabels /></Suspense>; }

function BoxLabels() {
  const sp = useSearchParams(); const box = { id: sp.get('box'), no: sp.get('no') ?? '' };
  const rows = useManifest(box.id);
  if (!box.id) return <main className="mx-auto w-full max-w-3xl px-4 pt-6"><Empty>Open this from a box on the Boxes page.</Empty></main>;
  if (rows === null) return <main className="mx-auto w-full max-w-3xl px-4 pt-6"><Loading text="Loading the stock list" /></main>;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important } .label { border: none !important; border-radius: 0 !important; margin: 0 !important }
        @page { size: 62mm 28.9mm; margin: 0 } .label { height: 28mm !important; break-after: page } .label:last-child { break-after: auto } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">All labels{box.no ? ` in ${box.no}` : ''} · {rows.length}</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        {rows.length > 0 && <button onClick={() => void printDoc({ name: `Labels ${box.no || 'box'} Sr 1-${rows.length}`, w: 62, h: 28.9, pages: '.label' })}
          className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print all {rows.length}</button>}
      </div>
      <p className="no-print mb-3 text-xs text-slate-500">Brother QL-820NWB · 62 × 28.9 mm · margins None · scale 100% · Sr No. order. Scan a label with any phone camera to open it.</p>
      {!rows.length && <Empty>This box has no stock list yet.</Empty>}
      <div className="space-y-3">{rows.map((r) => {
        const t = manifestLines(r);
        return (
          <div key={r.id} className="label mx-auto flex h-[28.9mm] w-[62mm] items-center gap-[1.2mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.2mm] text-black" data-sr={r.sr}>
            <Qr path={manifestQr(r)} />
            <div className="min-w-0 flex-1 leading-none">
              <div className="text-[7.5pt] font-black leading-[1.1] [overflow-wrap:anywhere]">{t.top}</div>
              {t.lot && <div className="mt-[0.7mm] inline-block max-w-full rounded-[0.6mm] bg-black px-[0.8mm] py-[0.4mm] text-[7pt] font-black text-white [overflow-wrap:anywhere] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">{t.lot}</div>}
              <div className="mt-[0.7mm] text-[9pt] font-black">{t.qty}</div>
              <div className="mt-[0.5mm] flex flex-wrap items-center gap-x-[1mm] gap-y-[0.3mm] text-[6.5pt] font-bold">
                <span>{t.more}</span>
                {t.tag && <span className="rounded-[0.6mm] border-[0.3mm] border-black px-[0.6mm] font-black [overflow-wrap:anywhere]">{t.tag}</span>}
              </div>
            </div>
          </div>); })}</div>
    </main>);
}

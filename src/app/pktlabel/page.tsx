'use client';
// Packet labels after an issue (owner 20-12-2026): Brother 62 × 28.9 mm, one per packet part (-A issued, -B stays, or the whole packet).
// The labels come from the confirmation card on /laser or /polish via sessionStorage (they are made from what was just issued).
import { useEffect, useState } from 'react';
import { LabelPaper, LOTS_PRINT_CSS, LotLabel } from '@/components/labels/LotLabel';
import { Button, Empty } from '@/components/ui';
import { slipDate } from '@/lib/labels';
import { lotStats, runTight, runWords } from '@/lib/lotLabel';
import { PKT_PRINT_KEY, type PktLabel } from '@/lib/packets';
import { printDoc } from '@/lib/print';

export default function PacketLabels() {
  const [labels, setLabels] = useState<PktLabel[] | null>(null); const [today] = useState(() => slipDate(new Date().toISOString()));
  useEffect(() => { try { setLabels(JSON.parse(sessionStorage.getItem(PKT_PRINT_KEY) ?? '[]') as PktLabel[]); } catch { setLabels([]); } }, []);
  if (!labels) return null;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-6 pt-4">
      <style>{LOTS_PRINT_CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Packet label{labels.length === 1 ? '' : 's'} · {labels.length}</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        {labels.length > 0 && <button onClick={() => void printDoc({ name: `Packet ${labels.map((l) => l.code).join(' ')}`, w: 62, h: 28.9, pages: '.label' })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print</button>}
      </div>
      <p className="no-print mb-3 text-xs text-slate-500">Brother 62 × 28.9 mm · margins None · scale 100%</p>
      {!labels.length && <Empty>No labels to print. Open them again from the issue card.</Empty>}
      <div className="space-y-3 print:space-y-0">{labels.map((l, i) => <LabelPaper key={i}><LotLabel kind={l.kind ?? 'blocks'} qr={l.qr} caption={runTight(l.code)} run={runWords(l.code)} own={l.no && l.no !== l.code ? l.no : null}
        stats={lotStats(l.kind ?? 'blocks', { pcs: l.pcs }, l.avgH, l.ct, l.about)} lead={l.tag} spec={[today, ...(/^PK · /.test(l.code) ? [] : [l.machine, l.run])].filter(Boolean).join(' · ')} /></LabelPaper>)}</div>
    </main>);
}

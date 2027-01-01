'use client';
// Packet labels after an issue (owner 20-12-2026): Brother 62 × 28.9 mm, one per packet part (-A issued, -B stays, or the whole packet).
// The labels come from the confirmation card on /laser or /polish via sessionStorage (they are made from what was just issued).
import { useEffect, useState } from 'react';
import { LabelPaper, LOTS_PRINT_CSS, LotLabel } from '@/components/labels/LotLabel';
import { Button, Empty } from '@/components/ui';
import { type Box, inPkt } from '@/lib/boxView';
import { slipDate } from '@/lib/labels';
import { lotStats, runTight, runWords } from '@/lib/lotLabel';
import { PKT_PRINT_KEY, type PktLabel, useBoxBoard } from '@/lib/packets';
import { looseStock, runOfRans, useRans } from '@/lib/runNames';
import { printDoc } from '@/lib/print';

export default function PacketLabels() {
  const [labels, setLabels] = useState<PktLabel[] | null>(null); const [today] = useState(() => slipDate(new Date().toISOString()));
  useEffect(() => { try { setLabels(JSON.parse(sessionStorage.getItem(PKT_PRINT_KEY) ?? '[]') as PktLabel[]); } catch { setLabels([]); } }, []);
  const board = useBoxBoard();
  // a label printed again from a packet card carries no list of pieces: the ones in the packet now
  const nosOf = (l: PktLabel) => { if (l.nos?.length) return l.nos; const b = board?.find((x) => x.box_no === l.qr); return b ? inPkt(b as unknown as Box).map((i) => i.no) : []; };
  const ran = useRans((labels ?? []).flatMap(nosOf));
  if (!labels) return null;
  // the head of the label: the run and cycle of its pieces, else what its code says; never only PKT-59-A
  const runLineOf = (l: PktLabel) => runOfRans(nosOf(l).map((no) => ran({ no, machine: l.machine, run: l.run }))) ?? (/^PKT-/i.test(l.code) ? looseStock(l.code) : runWords(l.code));
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-6 pt-4">
      <style>{LOTS_PRINT_CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Packet label{labels.length === 1 ? '' : 's'} · {labels.length}</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        {labels.length > 0 && <button onClick={() => void printDoc({ name: `Packet ${labels.map((l) => l.code).join(' ')}`, w: 62, h: 28.9, pages: '.label' })} className="h-12 rounded-xl btn-liquid px-5 font-semibold">Print</button>}
      </div>
      <p className="no-print mb-3 text-xs text-slate-500">Brother 62 × 28.9 mm · margins None · scale 100%</p>
      {!labels.length && <Empty>No labels to print. Open them again from the issue card.</Empty>}
      <div className="space-y-3 print:space-y-0">{labels.map((l, i) => { const run = runLineOf(l); const own = l.no && l.no !== l.code ? l.no : /^PKT-/i.test(l.code) && !run.includes(l.code) ? l.code : null; return <LabelPaper key={i}><LotLabel kind={l.kind ?? 'blocks'} qr={l.qr} caption={runTight(l.code)} run={run} own={own}
        stats={lotStats(l.kind ?? 'blocks', { pcs: l.pcs }, l.avgH, l.ct, l.about)} lead={l.tag} spec={[today, l.job].filter(Boolean).join(' · ')} /></LabelPaper>; })}</div>
    </main>);
}

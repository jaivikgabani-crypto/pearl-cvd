'use client';
// Cycle start label (owner 21-12-2026): Brother 62 × 28.9 mm, black on white, pasted on the paper Main Sheet header. QR opens the
// running machine; M/C No, Run Name, Cycle #, start date & time, Pcs Qty, Start Carat, Avg Height and a compact Moly line.
// Read from the floor copy on the phone, so it prints right after Start cycle, offline too. /labels/start?code=PE23 · ?code=all = every running machine
import QRCode from 'qrcode';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, Empty, Loading } from '@/components/ui';
import { bareRun, batchTag } from '@/lib/batchName';
import { fromMachine } from '@/lib/peCode';
import { useFloor } from '@/lib/floor';
import { molyLine, startQr, startWhen } from '@/lib/labels';
import { printDoc } from '@/lib/print';

function Qr({ value }: { value: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className="h-[19mm] w-[19mm] shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} aria-label={`QR ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

type FloorMachine = NonNullable<ReturnType<typeof useFloor>['floor']>['machines'][number];

/** One 62 × 28.9 mm start label for a running machine. */
function StartLabel({ m, origin }: { m: FloorMachine; origin: string }) {
  const c = m.cycle!; const b = m.batch!;
  const full = batchTag(b, m.code)?.run ?? c.run_no ?? b.ident_run ?? ''; const from = fromMachine(m.code, full);
  const runName = [bareRun(full)?.replace(/^([A-Z]{3})(\d{2})-(\d{2})$/i, '$1-$2-$3').toUpperCase(), from && `from ${from}`].filter(Boolean).join(' · ');   // MAY02-26 → MAY-02-26
  const hs = b.cells.map((x) => Number(c.start_heights?.[String(x.cell_no)] ?? x.start_height)).filter((h) => h > 0);
  const avgH = hs.length ? hs.reduce((a, h) => a + h, 0) / hs.length : null;
  const ct = Number(c.weight_entering ?? b.total_weight ?? 0);
  const moly = molyLine(b.molies, b.moly_stacking_text);
  const rows: [string, string][] = [['Run', runName || '—'], ['Cycle', `Cycle ${c.cycle_no}`], ['Start', startWhen(c.start_at)], ['Pcs', `${b.total_pieces ?? b.cells.length} pcs`],
    ['Start ct', ct > 0 ? `${ct.toFixed(2)} ct` : '—'], ['Avg Ht', avgH != null ? `${avgH.toFixed(2)} mm` : '—']];
  return (
    <div className="label mx-auto flex h-[28.9mm] w-[62mm] items-center gap-[1.2mm] overflow-hidden border-[0.3mm] border-[#000] bg-[#fff] px-[1mm] text-[#000]">
      <div className="flex flex-col items-center"><Qr value={startQr(origin, m.code, b.batch_no)} /><div className="mt-[0.4mm] text-[11pt] font-black leading-none">{m.code}</div></div>
      <div className="min-w-0 flex-1 leading-none">
        <div className="grid grid-cols-[auto_1fr] gap-x-[1mm] gap-y-[0.35mm] text-[6.4pt]">{rows.map(([k, v]) => <div key={k} className="contents">
          <span>{k}</span><b className={`truncate ${k === 'Run' || k === 'Cycle' ? 'text-[7.4pt] font-black' : ''}`}>{v}</b></div>)}</div>
        {/* 2-moly stacks wrap to 2 lines instead of being cut with … (owner 21-12-2026) */}
        {moly && <div className="mt-[0.7mm] line-clamp-2 break-words border-t-[0.2mm] border-[#000] pt-[0.5mm] text-[5.8pt] font-bold leading-[1.15]">Moly {moly}</div>}
      </div>
    </div>);
}

function StartInner() {
  // ?code=all (owner 21-12-2026): the start label of every running machine, one label per page, printed at once
  const code = (useSearchParams().get('code') ?? '').toUpperCase(); const { floor } = useFloor();
  const [origin, setOrigin] = useState('');
  useEffect(() => { setOrigin(location.origin); }, []); // eslint-disable-line react-hooks/set-state-in-effect -- the address is only known in the browser
  if (!floor) return <Loading text="Loading…" hint="First time needs internet" />;
  const all = code === 'ALL';
  const list = floor.machines.filter((x) => x.cycle && x.batch && (all || x.code.toUpperCase() === code))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  if (!list.length) return <main className="mx-auto max-w-3xl p-4"><Empty>{all ? 'No machine' : code || 'This machine'} has no running cycle to label.</Empty></main>;
  const title = all ? `Start labels · ${list.length} running machines` : `Start label · ${list[0].code}`;
  const name = all ? `Start labels ${list.length}` : `Start ${list[0].code} C${list[0].cycle!.cycle_no}`;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important; max-width: none !important }
        .label, .label * { color: #000 !important; background: #fff !important } @page { size: 62mm 28.9mm; margin: 0 } .labels { display: block !important; gap: 0 !important }
        .label { margin: 0 !important; border-color: #000 !important; break-after: page; page-break-after: always } .label:last-child { break-after: auto; page-break-after: auto } }`}</style>
      <div className="no-print flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">{title}</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        <button onClick={() => void printDoc({ name, w: 62, h: 28.9, pages: '.label' })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print{all ? ` ${list.length}` : ''}</button>
      </div>
      <p className="no-print text-xs text-slate-600">Brother 62 × 28.9 mm · margins None · scale 100% · paste on the Main Sheet header{all ? ' · one label per machine' : ''}</p>
      <div className="labels flex flex-col gap-3">{list.map((m) => <StartLabel key={m.code} m={m} origin={origin} />)}</div>
    </main>);
}
export default function StartLabelPage() { return <Suspense fallback={<Loading text="Loading…" />}><StartInner /></Suspense>; }

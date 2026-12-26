'use client';
// The label of a chocolate, a packet or a storage box (owner 26-12-2026): Brother QL-820NWB, die-cut 62 × 28.9 mm, black on white. What it is shows from
// arm's length: CHOCOLATE = black band, BLOCKS = white head with a thick rule and a square, SEEDS = hatched stripe and a round pill with a diamond.
// The printer cannot reach the edge of a die-cut label, so everything stays in the middle 58 × 22 mm and it prints whole at 100% scale.
// #fff / #000 on purpose (palette white / black turn over in dark mode, a label is paper); no greys, they print as dots.
import QRCode from 'qrcode';
import { useEffect, useState, type ReactNode } from 'react';
import { Fit, LABEL_PRINT_CSS } from '@/components/finalblocks/PacketLabel';
import type { LotKind, Stat } from '@/lib/lotLabel';

export { LABEL_MM } from '@/components/finalblocks/PacketLabel';
const WORD: Record<LotKind, string> = { chocolate: 'CHOCOLATE', blocks: 'BLOCKS', seeds: 'SEEDS', mixed: 'BLOCKS + SEEDS' };

function Qr({ value, className }: { value: string; className: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 }).then(setSvg); }, [value]);
  return <div className={`${className} shrink-0 [&_svg]:h-full [&_svg]:w-full`} style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${value}`} role="img" dangerouslySetInnerHTML={{ __html: svg }} />;
}
const Tick = ({ on, word }: { on: boolean; word: string }) => (
  <span className={`flex items-center gap-[0.6mm] whitespace-nowrap ${on ? 'font-black' : 'font-medium'}`} aria-label={`${word} ${on ? 'ticked' : 'not ticked'}`}>
    <svg viewBox="0 0 10 10" className="h-[3.1mm] w-[3.1mm] shrink-0" aria-hidden><rect x="0.6" y="0.6" width="8.8" height="8.8" fill={on ? '#000' : '#fff'} stroke="#000" strokeWidth="1.2" />{on && <path d="M2.2 5.2 4.2 7.3 7.9 2.9" fill="none" stroke="#fff" strokeWidth="1.5" />}</svg>{word}</span>);
/** solid slanted lines, no grey: 0.45 mm wide so the thermal head draws them clean */
const Hatch = () => <svg viewBox="0 0 58 1.5" className="block h-[1.5mm] w-[58mm] shrink-0" aria-hidden data-hatch>{Array.from({ length: 48 }, (_, i) => <path key={i} d={`M${i * 1.25 - 1} 1.9 L${i * 1.25 + 1} -0.2`} stroke="#000" strokeWidth="0.45" />)}</svg>;

const PAPER = 'label mx-auto box-border h-[28.9mm] w-[62mm] overflow-hidden bg-[#fff] px-[2mm] py-[3.4mm] font-sans leading-none text-[#000] [&_span]:whitespace-nowrap';

export interface LotLabelProps { kind: LotKind; qr: string; /** under the QR, one line */ caption: string; /** PE12 · TR01 · C1, or "3 batches" */ run: string; from?: string | null; /** its own number: CH_1101, PKT-21, or the batch number until the packet exists */ own?: string | null;
  stats: [Stat, Stat, Stat]; spec: string; /** the planned laser work, on a label printed at the end of a cycle */ plan?: { word: string; on: boolean }[]; /** a packet in stock: REJECT / OK and the box it lies in */ tag?: string | null; box?: string | null; line?: string; /** the last line */ foot?: ReactNode; remark?: string | null }

export function LotLabel({ kind, qr, caption, run, from, own, stats, spec, plan, tag, box, line, foot, remark }: LotLabelProps) {
  const choc = kind === 'chocolate', seeds = kind === 'seeds'; const name = <>{run}{from && <span style={{ fontSize: '0.62em' }}> from {from}</span>}</>;
  return (
    <div className={`${PAPER} flex flex-col`} data-lot={kind}>
      {seeds && <Hatch />}
      <div className={`flex shrink-0 items-center gap-[1.2mm] ${choc ? 'h-[5mm] bg-[#000] px-[1.2mm] text-[#fff]' : seeds ? 'h-[4.3mm]' : 'h-[5mm] border-b-[0.8mm] border-[#000] pb-[0.5mm]'}`}>
        {choc ? <span className="shrink-0 text-[5.6pt] font-black tracking-[0.06em]">{WORD[kind]}</span>
          : <span className={`flex shrink-0 items-center gap-[0.7mm] bg-[#000] px-[1.1mm] font-black tracking-[0.04em] text-[#fff] ${seeds ? 'h-[3.6mm] rounded-full px-[1.6mm]' : 'h-[3.6mm]'} ${kind === 'mixed' ? 'text-[5pt]' : 'text-[6.4pt]'}`}>
            <span aria-hidden className={`inline-block h-[1.5mm] w-[1.5mm] bg-[#fff] ${seeds ? 'rotate-45' : ''}`} />{WORD[kind]}</span>}
        <div className="min-w-0 flex-1"><Fit text={`${run}${from ?? ''}`} max={10.5} min={5} className="font-black">{name}</Fit></div>
        {own && (choc ? <span className="shrink-0 rounded-full bg-[#fff] px-[1.4mm] py-[0.5mm] text-[7.6pt] font-black text-[#000]">{own}</span> : <span className="shrink-0 text-[9pt] font-black">{own}</span>)}
      </div>
      <div className="mt-[0.4mm] flex min-h-0 flex-1 gap-[1mm]">
        <div className="flex w-[15mm] shrink-0 flex-col items-center justify-between"><Qr value={qr} className="h-[14.6mm] w-[14.6mm]" /><Fit text={caption} max={4.8} min={3.4} className="text-center font-bold" /></div>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div className="flex h-[6.2mm] shrink-0 items-stretch border-b-[0.25mm] border-[#000] pb-[0.3mm]" aria-label="Pieces, average height, weight">{stats.map((s, i) => (
            <div key={i} className={`flex min-w-0 flex-col justify-between ${['w-[27%]', 'w-[34%]', 'w-[39%]'][i]} ${i ? 'border-l-[0.25mm] border-[#000] pl-[0.9mm]' : ''} ${i < 2 ? 'pr-[0.7mm]' : ''}`}>
              <div className="h-[1.6mm]"><Fit text={s.label} max={4.6} min={3.2} className="font-bold" /></div>
              <Fit text={`${s.value}${s.unit ?? ''}`} max={12} min={6} className="font-black">{s.value}{s.unit && <span style={{ fontSize: '0.5em' }}> {s.unit}</span>}</Fit></div>))}</div>
          <Fit text={spec} max={6.2} min={4.4} className="font-bold tabular-nums" />
          {plan ? <div className={`flex items-center justify-between ${plan.map((p) => p.word).join('').length > 16 ? 'text-[6.1pt]' : 'text-[7pt]'}`} aria-label="Laser plan">{plan.map((p) => <Tick key={p.word} {...p} />)}</div>
            : <div className="flex h-[3.4mm] shrink-0 items-stretch border-[0.35mm] border-[#000] text-[6.8pt] font-black">
              {tag && <span aria-label="Sorted as" className="flex items-center bg-[#000] px-[1mm] text-[#fff]">{tag}</span>}
              {line ? <span className="flex min-w-0 flex-1 items-center px-[1mm]"><Fit text={line} max={6.8} min={4.6} /></span>
                : <><span className="flex shrink-0 items-center border-r-[0.25mm] border-[#000] px-[1mm]">{box ?? 'No box'}</span><span className="flex items-center px-[1mm] text-[6pt] font-bold">Next:</span></>}</div>}
          <div className="flex h-[3.4mm] shrink-0 items-center gap-[1mm] text-[5.6pt]">{foot && <span className="shrink-0">{foot}</span>}{remark && <div className="min-w-0 flex-1"><Fit text={`Rmk: ${remark}`} max={5.8} min={4.8} lines={2} floor={4.4}><b>Rmk:</b> {remark}</Fit></div>}</div>
        </div>
      </div>
    </div>);
}

const Logo = () => <span className="flex shrink-0 items-center gap-[0.7mm]">
  {/* eslint-disable-next-line @next/next/no-img-element -- printed as is */}
  <img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[2.9mm] w-auto" style={{ filter: 'none' }} data-label-logo /><span className="whitespace-nowrap text-[4.8pt] font-bold tracking-[0.05em]">PEARL EXIM</span></span>;
export { Logo as LabelLogo };

/** the label on a storage box: its number as large as fits */
export function StoreBoxLabel({ qr, no, title, place }: { qr: string; no: string; title: string | null; place: string | null }) {
  return (
    <div className={`${PAPER} flex items-center gap-[1.6mm]`} data-lot="box">
      <Qr value={qr} className="h-[21mm] w-[21mm]" />
      <div className="flex h-full min-w-0 flex-1 flex-col justify-between">
        <Fit text={no} max={27} min={12} className="font-black" />
        {title && <Fit text={title} max={11} min={8} lines={2} floor={6} maxMm={6.4} className="font-bold" />}
        <div className="border-t-[0.5mm] border-[#000] pt-[0.7mm]"><Fit text={`Scan: what is inside${place ? ` · ${place}` : ''}`} max={6} min={4.4} className="font-bold" /></div>
        <Logo />
      </div>
    </div>);
}

/** the paper around the label on the screen: larger there to read it well, true size on paper */
export const LabelPaper = ({ children }: { children: ReactNode }) => <div className="label-paper overflow-x-auto rounded-2xl bg-slate-200 px-2 py-4"><div className="label-zoom">{children}</div></div>;
/** larger on the screen only; the iPhone PDF is drawn from the screen with the print rules, so they must undo it */
const ZOOM = '@media screen { .label-zoom { zoom: 1.35 } }\n@media print { .label-zoom { zoom: 1 !important } }\n';
export const LOT_PRINT_CSS = `${ZOOM}${LABEL_PRINT_CSS}`;
/** several labels in one go: one per page, none blank */
export const LOTS_PRINT_CSS = `${ZOOM}@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important } .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important; max-width: none !important }
  .label-paper { padding: 0 !important; margin: 0 !important; background: none !important; border-radius: 0 !important; overflow: visible !important } .label, .label * { print-color-adjust: exact; -webkit-print-color-adjust: exact }
  .label { margin: 0 !important; height: 28.7mm !important; break-inside: avoid } .label-paper:not(:first-child) { break-before: page } @page { size: 62mm 28.9mm; margin: 0 } }`;

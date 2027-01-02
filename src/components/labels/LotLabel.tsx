'use client';
// The label of a chocolate, a packet or a storage box (owner 26-12-2026): Brother QL-820NWB, die-cut 62 × 28.9 mm, black on white. What it is shows from
// arm's length: CHOCOLATE = black band, BLOCKS = white head with a thick rule and a square, SEEDS = hatched stripe and a round pill with a diamond.
// The printer cannot reach the edge of a die-cut label, so everything stays in the middle 58 × 22 mm and it prints whole at 100% scale.
// #fff / #000 on purpose (palette white / black turn over in dark mode, a label is paper); no greys, they print as dots.
import type { ReactNode } from 'react';
import { Fit, LABEL_PRINT_CSS } from '@/components/finalblocks/PacketLabel';
import Qr, { LABEL_QUIET_MM } from '@/components/Qr';
import type { LotKind, Stat } from '@/lib/lotLabel';
import { pairLines } from '@/lib/peCode';

export { LABEL_MM } from '@/components/finalblocks/PacketLabel';
const WORD: Record<LotKind, string> = { chocolate: 'CHOCOLATE', blocks: 'BLOCKS', seeds: 'SEEDS', mixed: 'BLOCKS + SEEDS' };

const Tick = ({ on, word }: { on: boolean; word: string }) => (
  <span className={`flex items-center gap-[0.6mm] whitespace-nowrap ${on ? 'font-black' : 'font-medium'}`} aria-label={`${word} ${on ? 'ticked' : 'not ticked'}`}>
    <svg viewBox="0 0 10 10" className="h-[2.8mm] w-[2.8mm] shrink-0" aria-hidden><rect x="0.6" y="0.6" width="8.8" height="8.8" fill={on ? '#000' : '#fff'} stroke="#000" strokeWidth="1.2" />{on && <path d="M2.2 5.2 4.2 7.3 7.9 2.9" fill="none" stroke="#fff" strokeWidth="1.5" />}</svg>{word}</span>);
/** solid slanted lines, no grey: 0.45 mm wide so the thermal head draws them clean */
const Hatch = () => <svg viewBox="0 0 58 1.5" className="block h-[1.5mm] w-[58mm] shrink-0" aria-hidden data-hatch>{Array.from({ length: 48 }, (_, i) => <path key={i} d={`M${i * 1.25 - 1} 1.9 L${i * 1.25 + 1} -0.2`} stroke="#000" strokeWidth="0.45" />)}</svg>;

const PAPER = 'label mx-auto box-border h-[28.9mm] w-[62mm] overflow-hidden bg-[#fff] px-[2mm] py-[3.4mm] font-sans leading-none text-[#000] [&_span]:whitespace-nowrap';

export interface LotLabelProps { kind: LotKind; qr: string; /** under the QR, one line */ caption: string; /** PE12 · TR01 · C1, or "3 batches" */ run: string; /** its own number: CH_1101, PKT-21, or the batch number until the packet exists */ own?: string | null;
  /** a held lot (0204): "Reason: crack, thin" on the bottom line, in place of the remark */ reason?: string | null; stats: Stat[]; /** one piece's own label (/labels): BLOCK / SEED, not the packet's plural */ one?: boolean; /** the second line; `lead` first and heavier (OK · OK Box) */ spec: string; lead?: string | null; /** the planned laser work, on a label printed at the end of a cycle */ plan?: { word: string; on: boolean }[]; /** the last line, before the remark */ foot?: ReactNode; remark?: string | null }

/** calm on purpose (owner 26-12-2026): one rule under the head, then rows with air between them; no boxes, no dividers, no small words over the numbers */
export function LotLabel({ kind, qr, caption, run, own, stats, spec, lead, plan, foot, remark, reason, one }: LotLabelProps) {
  const word = one && (kind === 'blocks' || kind === 'seeds') ? WORD[kind].slice(0, -1) : WORD[kind];
  const choc = kind === 'chocolate', seeds = kind === 'seeds'; const pair = pairLines(run);
  // a held packet ends on "REJECT · 31/12/26" (owner 31-12-2026), its reason above that
  const held = lead === 'OK' || lead === 'REJECT';
  const spec_ = <Fit text={`${lead ?? ''}${spec}`} max={plan ? 6.4 : 7} min={4.6} className="font-semibold">{lead && <b className="font-black">{lead}</b>}{lead && spec ? ' · ' : ''}{spec}</Fit>;   // moved (27-12-2026): the machines on line 1, its run and cycle on line 2
  return (
    <div className={`${PAPER} flex flex-col`} data-lot={kind}>
      {seeds && <Hatch />}
      <div className={`flex shrink-0 items-center gap-[1.4mm] ${choc ? 'h-[4.8mm] bg-[#000] px-[1.2mm] text-[#fff]' : seeds ? 'mt-[0.5mm] h-[3.8mm]' : 'h-[4.9mm] border-b-[0.7mm] border-[#000] pb-[0.6mm]'}`}>
        {choc ? <span className="shrink-0 text-[5.6pt] font-black tracking-[0.06em]">{word}</span>
          : <span className={`flex h-[3.5mm] shrink-0 items-center gap-[0.8mm] bg-[#000] font-black tracking-[0.04em] text-[#fff] ${seeds ? 'rounded-full px-[1.6mm]' : 'px-[1.1mm]'} ${kind === 'mixed' ? 'text-[5pt]' : 'text-[6.2pt]'}`}>
            <span aria-hidden className={`inline-block h-[1.5mm] w-[1.5mm] bg-[#fff] ${seeds ? 'mr-[0.4mm] rotate-45' : ''}`} />{word}</span>}
        <div className="min-w-0 flex-1"><Fit text={pair?.machines ?? run} max={10} min={5} className="font-black" /></div>
        {own && (choc ? <span className="shrink-0 rounded-full bg-[#fff] px-[1.4mm] py-[0.5mm] text-[7.4pt] font-black text-[#000]">{own}</span> : <span className="shrink-0 text-[8.6pt] font-black">{own}</span>)}
      </div>
      <div className="mt-[0.7mm] flex min-h-0 flex-1 gap-[2mm]">
        {/* the code's own white rim reaches into the paper's margin and the gap under the head, so the words keep every size they had */}
        <div className="flex w-[14.6mm] shrink-0 flex-col items-center"><Qr value={qr} mm={seeds ? 14.8 : 15.4} quiet={LABEL_QUIET_MM} className="-mt-[0.7mm]" /><Fit text={pair ? pair.run.replace(/ · /g, ' ') : caption} max={4.6} min={3.4} className="text-center font-bold" /></div>
        <div className={`flex min-w-0 flex-1 flex-col ${plan || remark || reason ? 'justify-between' : `justify-center ${pair ? 'gap-[1.3mm]' : 'gap-[2.2mm]'}`} ${plan ? 'pt-[0.2mm]' : 'py-[0.5mm]'}`}>
          {pair && <Fit text={pair.run} max={plan ? 8.6 : 10} min={6} className="font-black" />}
          <Fit text={stats.map((x) => `${x.value} ${x.unit}`).join('   ')} floor={3} max={plan ? (pair ? 9.6 : 12) : pair ? 11.5 : 13} min={7} className="font-black">{stats.map((x, i) => <span key={i} className={i ? 'ml-[0.85em]' : ''}>{x.value}<span style={{ fontSize: '0.55em' }} className="font-bold"> {x.unit}</span></span>)}</Fit>
          {!held && spec_}
          {plan && <div className={`flex items-center justify-between ${plan.map((p) => p.word).join('').length > 16 ? 'text-[6pt]' : 'text-[6.8pt]'}`} aria-label="Laser plan">{plan.map((p) => <Tick key={p.word} {...p} />)}</div>}
          {reason && <Fit text={reason} max={5.8} min={4.6} className="font-bold">{reason}</Fit>}
          {held && spec_}
          {!reason && (foot || remark) && <div className="flex shrink-0 items-start gap-[1.6mm] text-[5.6pt]">{foot && <span className="shrink-0 leading-[1.05]">{foot}</span>}{remark && <div className="min-w-0 flex-1"><Fit text={`Rmk: ${remark}`} max={5.6} min={4.8} lines={2} floor={4.6}><b>Rmk:</b> {remark}</Fit></div>}</div>}
        </div>
      </div>
    </div>);
}

const Logo = () => <span className="flex shrink-0 items-center gap-[0.7mm]">
  {/* eslint-disable-next-line @next/next/no-img-element -- printed as is */}
  <img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[2.9mm] w-auto" style={{ filter: 'none' }} data-label-logo /><span className="whitespace-nowrap text-[4.8pt] font-bold tracking-[0.05em]">PEARL EXIM</span></span>;

/** the label on a storage box: its name as large as fits, its number small (owner 27-12-2026) */
export function StoreBoxLabel({ no, title, place }: { no: string; title: string; place: string | null }) {
  return (
    <div className={`${PAPER} flex items-center gap-[1.6mm]`} data-lot="box">
      <Qr value={no} mm={22} quiet={LABEL_QUIET_MM} />
      <div className="flex h-full min-w-0 flex-1 flex-col justify-between">
        <Fit text={title} max={24} min={10} lines={2} floor={8} maxMm={13} className="font-black" />
        {title !== no && <Fit text={no} max={8} min={6} className="font-bold" />}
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

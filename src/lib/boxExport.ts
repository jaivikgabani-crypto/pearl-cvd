// Excel lists of the Vault Boxes and the physical check report (28-12-2026). Built on the phone / computer only (imported on the tap), with our
// own writeXlsx. Only what a box list shows goes in: never a recipe, a gas flow or money.
import { type Buckets, KIND_WORD, type Row } from './boxCheck';
import { type Box, type BoxLot, heightText, type Item, sizeText } from './boxView';
import { boxTitle } from './boxRole';
import { ACTION_WORD, KIND_NAME, type LedgerRow } from './boxLedger';
import { weigh } from './facts';
import type { PacketInfo } from './packets';
import { batchCode, type PeInfo } from './peCode';
import { writeXlsx } from './xlsx';

export interface Named { code: string; info: PeInfo | null }
export interface Ctx { /** the Pearl Exim code of a number (peShown) */ name: (no: string, i?: Item) => Named; codes: Record<string, PacketInfo>; /** lots not confirmed in their box (0177) */ notIn?: Set<string> }

export const LIST_HEAD = ['Box', 'Type', 'Code / Packet ID', 'Lot / Label', 'Machine', 'Batch', 'Cycle', 'Pieces', 'Total wt (ct)', 'Avg height (mm)', 'Dimensions', 'Colour', 'Sub-detail / Notes'];
const WIDTHS = [18, 11, 30, 24, 12, 24, 7, 8, 13, 15, 20, 12, 44];
type Cell = string | number | null;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const uniq = (v: (string | null | undefined)[]) => [...new Set(v.filter((x): x is string => !!x))].join(', ');
const TYPE = { CH: 'Chocolate', PK: 'Packet', B: 'Block', SR: 'Seed' } as const;

/** one chocolate, packet or loose piece as a row */
export function lotRow(box: string, l: BoxLot, ctx: Ctx): Cell[] {
  const own = ctx.name(l.no, l.item); const pi = l.packet ? ctx.codes[l.id] : null;
  const code = l.packet ? ctx.name(l.no).code : own.code;
  const first = pi?.machine ?? own.info?.machine ?? l.machine; const on = pi?.now_machine ?? own.info?.now_machine ?? null; const run = pi?.run ?? own.info?.run ?? l.run;
  const machine = on && first && on !== first ? `${on}/${first}` : first;
  const batch = run ? batchCode(on ?? first, on && first && on !== first ? `${first}/${run}` : run) : '';
  const w = weigh(l.parts);
  const notes = [l.packet?.name, l.packet ? l.chips[0] : null, l.item?.final && 'Final', l.item?.hold && `On hold: ${l.item.hold}`, l.item?.misfit && `Does not fit: ${l.item.misfit}`,
    ctx.notIn?.has(l.id) && 'Not confirmed in the box', w.about && 'ct is an estimate (about)', w.missing && `${w.missing} not weighed`, l.packet && heightText(l.parts)?.includes('–') && `heights ${heightText(l.parts)} mm`];
  return [box, TYPE[l.kind], code, l.no, machine ?? '', batch, pi?.cycle ?? own.info?.cycle ?? null, l.stats.pcs ?? null, w.ct == null ? null : r3(w.ct), l.stats.h ? Math.round(Number(l.stats.h) * 100) / 100 : null,
    uniq(l.parts.map((i) => sizeText(i.length, i.width))) || l.chips.filter((c) => c.endsWith(' mm')).join(', ').replace(/ mm/g, ''),
    uniq(l.parts.map((i) => i.color)), notes.filter(Boolean).join(' · ')];
}

export interface BoxList { box: Box | null; lots: BoxLot[] }
const title = (b: Box | null) => (b ? boxTitle(b) : 'No box');
const sum = (rows: Cell[][], col: number) => r3(rows.reduce((t, r) => t + Number(r[col] ?? 0), 0));
const totals = (rows: Cell[][]): Cell[] => ['TOTAL', `${rows.length} item${rows.length === 1 ? '' : 's'}`, '', '', '', '', '', sum(rows, 7), sum(rows, 8), '', '', '', ''];
const listSheet = (name: string, rows: Cell[][]) => ({ name, freeze: true, widths: WIDTHS, rows: [LIST_HEAD, ...rows, totals(rows)], styles: [1, ...rows.map(() => 0), 1] });

/** one open box */
export const boxWorkbook = (b: Box, lots: BoxLot[], ctx: Ctx) => writeXlsx([listSheet('Box', lots.map((l) => lotRow(title(b), l, ctx)))]);
/** every box: a Summary and one flat All Stock sheet to filter and pivot */
export function allWorkbook(lists: BoxList[], ctx: Ctx) {
  const per = lists.map(({ box, lots }) => ({ name: title(box), rows: lots.map((l) => lotRow(title(box), l, ctx)) }));
  const summary: Cell[][] = per.map((p) => [p.name, p.rows.length, sum(p.rows, 7), sum(p.rows, 8)]);
  const all = per.flatMap((p) => p.rows);
  return writeXlsx([
    { name: 'Summary', freeze: true, widths: [28, 12, 12, 14], rows: [['Box', 'Items', 'Total pcs', 'Total ct'], ...summary, ['TOTAL', all.length, sum(all, 7), sum(all, 8)]], styles: [1, ...summary.map(() => 0), 1] },
    listSheet('All Stock', all),
  ]);
}

const stamp = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const CHECK_HEAD = ['Result', 'Type', 'Code / Packet ID', 'Number', 'Where the app has it', 'Scanned at', 'Resolution'];
export function checkWorkbook(o: { box: string; by: string; started: string; now: string; buckets: Buckets; name: (no: string) => string }) {
  const { buckets: b } = o;
  const lines = (label: string, rows: Row[]): Cell[][] => rows.map((r) => [label, r.type === 'unknown' ? 'Unknown code' : KIND_WORD[r.type], r.type === 'unknown' ? r.no : o.name(r.no), r.type === 'unknown' ? '' : r.no,
    r.where ?? 'Not in any box', r.at ? stamp(r.at) : '', r.resolution ?? (label === 'Matched' ? '' : 'Open')]);
  const head: Cell[][] = [['Physical check'], ['Box', o.box], ['Checked by', o.by], ['Started', stamp(o.started)], ['Report made', stamp(o.now)],
    ['Matched', b.matched.length], ['Missing (open)', b.missing.filter((r) => !r.resolution).length], ['Unexpected / wrong box (open)', b.unexpected.filter((r) => !r.resolution).length], []];
  const items = [...lines('Matched', b.matched), ...lines('Missing', b.missing), ...lines('Unexpected', b.unexpected)];
  return writeXlsx([{ name: 'Check', widths: [28, 14, 30, 16, 34, 20, 40], rows: [...head, CHECK_HEAD, ...items], styles: [4, ...head.slice(1).map(() => 0), 1] }]);
}

export const LEDGER_HEAD = ['Date / time', 'IN / OUT', 'Action', 'Type', 'Code / Packet ID', 'Number', 'Pieces', 'Weight (ct)', 'Signed by', 'From', 'To', 'Reason'];
export function ledgerWorkbook(box: string, rows: LedgerRow[], name: (no: string) => string) {
  const lines: Cell[][] = rows.map((r) => [stamp(r.at), r.way, ACTION_WORD[r.action] ?? r.action, KIND_NAME[r.lot_kind], r.code ? name(r.code) : '', r.code ?? '', r.pcs, r.ct == null ? null : r3(Number(r.ct)),
    r.by_name ?? 'System', r.from_name ?? 'No box', r.to_name ?? 'No box', r.reason ?? '']);
  return writeXlsx([{ name: 'Ledger', freeze: true, widths: [20, 9, 18, 10, 30, 14, 8, 12, 18, 18, 18, 36], rows: [LEDGER_HEAD, ...lines], styles: [1, ...lines.map(() => 0)] }]);
}

/** "Hold-for-Laser_2026-12-28.xlsx", the factory's day */
export function fileName(name: string, now = new Date()) {
  const day = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'Box'}_${day}.xlsx`;
}
export function download(file: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

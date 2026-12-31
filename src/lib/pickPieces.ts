// Make a batch, one picker for every free piece (owner 25-12-2026): back from polish first, then packets, runs and purchase lots, each as one group that goes on the holder with one tap.
import type { Group, Pick, PolishReturn } from './batchSources';
import { fitsSeed, returnGroups, spread, type Spread } from './batchSources';
import type { Batch, PieceRow, Pieces } from './floor';
import { cellRows } from './nextCycle';
import { parseRunCode } from './peCode';
import { exactQuery, pieceFilter } from './pieceSearch';
import { unwrapScanUrl } from './shortcode';

/** no piece on the floor is this high: 450–500 is most likely µm, 66.54 a slip of the pen (8 of 2,985 free pieces, 25-12-2026). Left out of every height rule and shown as "height to check" */
export const ODD_MM = 20;
export const oddHeight = (h: number | null | undefined) => Number(h) > ODD_MM;
const height = (x: Pick) => { const h = Number(x.row[6]); return h > 0 && !oddHeight(h) ? h : null; };
/** the middle height: half are lower, half higher; one odd piece does not move it */
export function middle(hs: (number | null | undefined)[]): number | null {
  const v = hs.map(Number).filter((h) => h > 0 && !oddHeight(h)).sort((a, b) => a - b); if (!v.length) return null;
  const k = v.length >> 1; return v.length % 2 ? v[k] : Math.round((v[k - 1] + v[k]) * 500) / 1000;
}
export type Kind = 'polish' | 'box' | 'run' | 'lot' | 'other' | 'live';
export interface StockGroup { key: string; kind: Kind; list: Pick[]; ct: number; unweighed: number; heights: Spread | null; mid: number | null; odd: number; machine: string | null; run: string | null; /** packet no., or the lot code PS1002 */ no: string | null; name: string | null; ret?: Group; /** 'live': a waiting batch's own pieces (0205); polished = polish was the last thing done to it */ batch?: Batch; polished?: boolean }
/** the groups that are back from polish: a polish return, or a waiting batch whose last step was polish */
export const isPolished = (g: StockGroup) => g.kind === 'polish' || !!g.polished;
/** which packet a free piece lies in: piece id → packet */
export type Boxes = Record<string, { no: string; name: string | null }>;

const sum = (key: string, kind: Kind, list: Pick[], o: Partial<StockGroup> = {}): StockGroup => ({ key, kind, list: [...list].sort((a, b) => (height(a) ?? 99) - (height(b) ?? 99)), ct: list.reduce((n, x) => n + Number(x.row[3] ?? 0), 0), unweighed: list.filter((x) => !(Number(x.row[3]) > 0)).length,
  heights: spread(list.map(height)), mid: middle(list.map((x) => x.row[6])), odd: list.filter((x) => oddHeight(x.row[6])).length, machine: null, run: null, no: null, name: null, ...o });
const lotOf = (no: string) => /(?:^|\/)(PS\d+)(?:_|\/)/i.exec(no)?.[1].toUpperCase() ?? null;
const runKey = (r: PieceRow) => { if (!r[8] || !r[9]) return null; const p = parseRunCode(r[9]); return p.key ? `${r[8]} ${p.key}-${p.yy ?? ''}` : null; };
/** every free piece in exactly one group: the return it came back with, else its packet, else its purchase lot, else the run it grew in */
export function stockGroups(pieces: Pieces | null, returns: PolishReturn[], boxes: Boxes, used: Set<string>): StockGroup[] {
  const seen = new Set(used); const out: StockGroup[] = [];
  for (const g of [...returnGroups(returns, pieces, used, 0)].sort((a, b) => b.at.localeCompare(a.at))) { const list = g.list.filter((x) => !seen.has(x.row[0])); if (!list.length) continue; list.forEach((x) => seen.add(x.row[0]));
    // a job made from loose pieces has no batch: it is named by the run they grew in, when it is one
    const runs = [...new Set(list.map((x) => runKey(x.row)))]; const [mc, rn] = !g.batch_no && runs.length === 1 && runs[0] ? runs[0].split(' ') : [g.machine, g.run];
    out.push(sum(`j${g.job_id}`, 'polish', list, { machine: mc, run: rn, no: g.batch_no, name: g.box, ret: g })); }
  const by = new Map<string, { kind: Kind; list: Pick[]; o: Partial<StockGroup> }>();
  const put = (type: Pick['type'], row: PieceRow) => { if (seen.has(row[0])) return; const box = boxes[row[0]], lot = type === 'seed' || !row[8] ? lotOf(row[1]) : null, run = runKey(row);
    const [k, kind, o]: [string, Kind, Partial<StockGroup>] = box ? [`b${box.no}`, 'box', { no: box.no, name: box.name }] : lot ? [`l${lot}`, 'lot', { no: lot }] : run ? [`r${run}`, 'run', { machine: row[8], run: run.split(' ')[1] }] : [`o${type}`, 'other', { name: type === 'seed' ? 'Other seeds' : 'Other blocks' }];
    const g = by.get(k) ?? { kind, list: [], o }; g.list.push({ type, row }); by.set(k, g); };
  for (const r of pieces?.seeds ?? []) put('seed', r); for (const r of pieces?.blocks ?? []) put('block', r);
  return [...out, ...[...by].map(([k, g]) => sum(k, g.kind, g.list, g.o))];
}

/** every waiting batch as one group: its pieces go on the holder together, or one by one (0205) */
export function batchGroups(live: Batch[], polished: ReadonlySet<string>, used: ReadonlySet<string>): StockGroup[] {
  return live.flatMap((b) => { const list = cellRows(b).filter((x) => !used.has(x.row[0])); return list.length
    ? [sum(`w${b.id}`, 'live', list, { batch: b, polished: polished.has(b.id), no: b.batch_no, machine: list[0].row[8], run: list[0].row[9] })] : []; });
}

/** the free pieces of one packet, wherever they came from: what a scanned PKT-43 offers (owner 27-12-2026) */
export function packetGroup(pieces: Pieces | null, boxes: Boxes, used: ReadonlySet<string>, no: string): StockGroup | null {
  const of = (type: Pick['type'], rows: PieceRow[]) => rows.filter((r) => boxes[r[0]]?.no === no && !used.has(r[0])).map((row) => ({ type, row }));
  const list = [...of('block', pieces?.blocks ?? []), ...of('seed', pieces?.seeds ?? [])]; return list.length ? sum(`p${no}`, 'box', list, { no, name: boxes[list[0].row[0]].name }) : null;
}
/** the packet a typed or scanned text names: PKT-43, PEARLBOX|id|PKT-43, a label link with either; byId: packet id → number */
export function packetNo(raw: string, byId: ReadonlyMap<string, string> = new Map()): string | null {
  const t = unwrapScanUrl(raw).trim(); const id = t.match(/^PEARLBOX[^A-Za-z0-9]+([0-9a-f-]{36})/i)?.[1].toLowerCase(); const m = t.match(/(?:^|[^A-Za-z0-9])PKT[^A-Za-z0-9]?(\d{1,6}(?:-[A-Z]{1,2})?)$/i);
  return (id && byId.get(id)) || (m ? `PKT-${m[1].toUpperCase()}` : null);
}

export interface Want { q?: string; polish?: boolean; type?: 'seed' | 'block' | null; /** mm around the middle of the holder */ near?: number | null; /** middle height on the holder */ target?: number | null; yellow?: boolean; /** seed size in mm: only pieces that fit it (±1 mm) */ size?: number | null }
export const isYellow = (c: string | null | undefined) => /yel/i.test(c ?? '');
/** the groups with only the pieces that are wanted; back from polish first (newest first), then the ones closest to the height on the holder, else the biggest */
export function wanted(groups: StockGroup[], w: Want): StockGroup[] {
  const q = w.q?.trim() ?? ''; const t = w.target ?? null; const ok = pieceFilter({ hMin: '', hMax: '', size: null, q }); const word = q.toLowerCase();
  const out = groups.flatMap((g) => { if (w.polish && !isPolished(g)) return [];
    // the name of the group finds all of it: a packet, a job, a lot
    const whole = q.length > 1 && [g.name, g.no, g.ret?.job_no, g.batch?.ident_run && `${g.batch.ident_machine} ${g.batch.ident_run}`].some((x) => x && x.toLowerCase().includes(word));
    const list = g.list.filter((x) => (!w.type || x.type === w.type) && (!w.yellow || isYellow(x.row[10])) && (!w.size || exactQuery(q) || fitsSeed(x.row, w.size)) && (!w.near || t == null || (height(x) != null && Math.abs(height(x)! - t) <= w.near + 1e-6)) && (!q || whole || ok(x.row)));
    return !list.length ? [] : list.length === g.list.length ? [g] : [sum(g.key, g.kind, list, { machine: g.machine, run: g.run, no: g.no, name: g.name, ret: g.ret, batch: g.batch, polished: g.polished })]; });
  const far = (g: StockGroup) => (t == null || g.mid == null ? 99 : Math.abs(g.mid - t));
  return out.sort((a, b) => Number(isPolished(b)) - Number(isPolished(a)) || (isPolished(a) ? 0 : t == null ? b.list.length - a.list.length : far(a) - far(b) || b.list.length - a.list.length));
}
/** the pieces of a group that go on: all of them, or as many as there are places, closest to the middle height first (of the holder, or of the group when the holder is empty). Odd heights never go in with a group */
export function closest(list: Pick[], room: number, target: number | null): { take: Pick[]; left: Pick[] } {
  const ok = list.filter((x) => !oddHeight(x.row[6])); const t = target ?? middle(list.map((x) => x.row[6])); const far = (x: Pick) => { const h = height(x); return h == null || t == null ? 99 : Math.abs(h - t); };
  const take = new Set([...ok].sort((a, b) => far(a) - far(b)).slice(0, Math.max(0, room))); return { take: list.filter((x) => take.has(x)), left: list.filter((x) => !take.has(x)) };
}
/** the seed size most of these pieces have, in whole mm; null = no L × W known */
export function sizeOf(list: Pick[]): number | null {
  const n = new Map<number, number>(); for (const { row } of list) { const s = Math.round(Math.min(...[row[4], row[5]].map(Number).filter((v) => v > 0))); if (Number.isFinite(s) && s > 0) n.set(s, (n.get(s) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}
/** "2 left out: 0.93 and 0.95 mm"; the odd heights are named as such */
export function leftText(left: Pick[]): string {
  if (!left.length) return ''; const odd = left.filter((x) => oddHeight(x.row[6])).length; const hs = [...new Set(left.map(height).filter((h): h is number => h != null).map((h) => h.toFixed(2)))].sort();
  const say = hs.length > 4 ? `${hs[0]}–${hs.at(-1)} mm` : hs.length ? `${hs.length > 1 ? `${hs.slice(0, -1).join(', ')} and ` : ''}${hs.at(-1)} mm` : ''; return `${left.length} left out${say ? `: ${say}` : ''}${odd ? `${say ? '; ' : ': '}${odd} with a height to check` : ''}`;
}

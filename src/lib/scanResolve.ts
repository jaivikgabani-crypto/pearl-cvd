// What a scanned or typed label names, one set of rules for every screen that takes a scan (owner 23-12-2026): Laser and Polish issue, Dept
// transfer, Incoming and /scan. readScan() reads every label ever printed; findScan() matches it to what the screen has. A label that fits more
// than one thing, or whose cycle / half cannot be checked, is never picked by itself: `sure` is false and the person chooses. No screen code here.
import type { Handover } from './handover';
import { keptLetter, machineCode, originMachine, parseRunCode, type PeInfo } from './peCode';
import { fromShortCode, labelBatch, normalizeScan, parseChallan, parseLabel, splitLabel, unwrapScanUrl } from './shortcode';

/** a Pearl Exim code in its parts, the same reading as pe_parse (0158) plus the half of a split packet (-A issued, -B stays) */
export interface PeParts { kind: 'CH' | 'PK' | 'B' | 'FIN' | 'SR' | null; machine: string; /** the machine it started on, when the code says both: PE20/PE22-MAY03 (27-12-2026) */ first?: string; key: string; yy: string | null; cycle: number | null; cell: number | null; child: string | null; split: string | null }
export function readPe(text: string): PeParts | null {
  let q = splitLabel(text).name.toUpperCase(); let kind: PeParts['kind'] = null;
  const k = q.match(/^(CH|PK|B|FIN|SR(?:08|8|10|20)?)[\s·:.-]+(.+)$/); if (k) { kind = (k[1].startsWith('SR') ? 'SR' : k[1]) as PeParts['kind']; q = k[2]; }
  let first: string | undefined; const two = q.match(/^([A-Z]{2}\d{1,3})((?:\s*\/\s*PE\d{1,3})+)(.*)$/); if (two) { first = machineCode(two[2].split('/').pop()!.trim())!; q = `${two[1]}${two[3]}`; }
  const m = q.match(/^([A-Z]{1,3}\d{1,3})[\s·/-]+(.+)$/); if (!m) return null;
  const run = m[2].match(/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|TR)[A-Z]*[\s-]*(\d{1,2})(?:-(\d{2}))?(?!\d)(.*)$/); const old = !run && kind ? m[2].match(/^([^\s·]+)(.*)$/) : null;
  if (!run && !old) return null;
  const out: PeParts = { kind, machine: machineCode(m[1])!, ...(first ? { first } : {}), key: run ? `${run[1]}${run[2].padStart(2, '0')}` : old![1], yy: run?.[3] ?? null, cycle: null, cell: null, child: null, split: null };
  for (const t of (run ? run[4] : old![2]).split(/[\s·]+/).filter(Boolean)) {
    if (/^(TR|MIX|HOLD)$/.test(t)) continue;
    const c = t.match(/^C(\d{1,3})(?:-([A-Z-]+))?$/), n = t.match(/^(\d{1,4})(?:\/(\d+(?:[/-]\d+)*))?$/);
    if (c) { out.cycle = Number(c[1]); out.split = c[2]?.replace(/-?HOLD$/, '') || null; }
    else if (n && out.cell == null) { out.cell = Number(n[1]); out.child = n[2] ?? null; }
    else if (kind === 'PK' && /^[A-Z]{1,2}(-HOLD)?$/.test(t)) out.split = t.replace(/-HOLD$/, '');
    else return null;
  }
  return out;
}

export interface Scan { /** what to call it in a message */ said: string; raw: string; /** old numbers it may be, upper case: barcode, CH_1062, B22095, PKT-12 */ keys: string[]; pe: PeParts | null;
  /** the job it was printed for: a challan, or the issued half of a packet */ job: { kind: string | null; id: string | null; no: string } | null; /** the batch a start label names */ batch: string | null;
  /** a storage box or packet label */ box: { id: string | null; no: string } | null; /** PEARLPKT, printed before 23-12-2026 for the ISSUED half: its box is the half that STAYED, so it can open nothing by itself */ oldHalf: boolean }

/** 1000003684 → S3684, 3000003462 → B3462 */
const short = (barcode: string) => { const m = barcode.match(/^([13])0*(\d+)$/); return m && barcode.length === 10 ? `${m[1] === '1' ? 'S' : 'B'}${m[2]}` : null; };
export function readScan(scanned: string): Scan {
  const raw = unwrapScanUrl(scanned).trim(); const base: Scan = { said: raw, raw, keys: [], pe: null, job: null, batch: labelBatch(scanned), box: null, oldHalf: false };
  const half = raw.match(/^PEARLPKT[^A-Za-z0-9]+([0-9a-f-]{36})[^A-Za-z0-9]+(.+)$/i); if (half) return { ...base, said: half[2], pe: readPe(half[2]), oldHalf: true };
  const box = raw.match(/^PEARLBOX[^A-Za-z0-9]+([0-9a-f-]{36})(?:[^A-Za-z0-9]+(.+))?$/i); if (box) return { ...base, said: box[2] ?? 'this box', box: { id: box[1].toLowerCase(), no: (box[2] ?? '').toUpperCase() } };
  const job = parseChallan(raw); if (job) return { ...base, said: job.no || 'this challan', pe: readPe(job.no), job: { kind: job.kind ?? null, id: job.id ?? null, no: job.no } };
  const bn = raw.match(/^(BOX|PKT)[^A-Za-z0-9]?(\d{1,6})(?:-([A-Z]{1,2}))?$/i); if (bn) { const no = `${bn[1].toUpperCase()}-${bn[2]}${bn[3] ? `-${bn[3].toUpperCase()}` : ''}`; return { ...base, said: no, box: { id: null, no } }; }
  const slip = splitLabel(raw), code = normalizeScan(raw), label = parseLabel(raw), seed = code.match(/^SR?(?:08|8|10|20)[\s·-]+S?(\d{3,9})$/i); const pe = label ? null : readPe(code);
  if (pe) return { ...base, said: code, pe };
  // a slip of today: its number decides; the name stays for the screens where the lot travels under another number (its pieces, after "Separate")
  if (slip.no) return { ...base, said: slip.name, pe: readPe(slip.name), keys: [...new Set([slip.no, fromShortCode(slip.no), short(slip.no)].filter((x): x is string => !!x).map((x) => x.toUpperCase()))] };
  const one = seed ? `S${Number(seed[1])}` : code; const c = one.match(/^CH[-_ ]?(\d+)$/i);
  return { ...base, said: label?.no ?? code, keys: [...new Set([one, fromShortCode(one), short(one), label?.no, c ? `CH_${c[1]}` : null, base.batch].filter((x): x is string => !!x).map((x) => x.toUpperCase()))] };
}

type Info = (no: string) => PeInfo | null;
export interface ScanPiece { id: string; no: string; /** a chocolate: the number of its batch */ batch?: string | null; type: 'chocolate' | 'block' | 'seed'; barcode?: string | null; code?: string | null; machine?: string | null; run?: string | null }
export interface ScanPacket { id: string; no: string; machine?: string | null; now_machine?: string | null; run?: string | null; cycle?: number | null; split_seq?: number; letter?: string | null }
export interface ScanBatch { id: string; no: string | null; /** the first one */ machine?: string | null; /** where it is / was last */ now_machine?: string | null; run?: string | null; cycle?: number | null; chocolate?: string | null }
export type ScanHit = { t: 'piece' | 'packet' | 'batch'; id: string };
/** `sure`: exactly one, nothing left to check. `ask`: the server can tell more (cycle or cell not known on this phone) */
export interface Found { hits: ScanHit[]; sure: boolean; ask?: boolean; note?: string }

/** is it that machine and run? A batch that moved is meant by the machine it is on and by the one it started on (every label before 25-12-2026).
 *  "PE20/PE22-MAY03" says where it started, so that alone decides: it may have moved on since the label was printed. A year is compared only when both sides have it: the slips before 23-12-2026 carry none */
export function sameRun(pe: PeParts, machine: string | null | undefined, run: string | null | undefined, now?: string | null): boolean {
  const r = parseRunCode(run); return !!r.key && r.key === pe.key && (!pe.yy || !r.yy || pe.yy === r.yy) && (pe.first ? originMachine(machine, run) === pe.first : [originMachine(machine, run), machineCode(machine), machineCode(now)].includes(pe.machine));
}
/** blocks, harvested seeds and final blocks are named by the FIRST machine only: does the label name exactly that one? */
const bornOn = (pe: PeParts, machine: string | null | undefined, run: string | null | undefined) => originMachine(machine, run) === (pe.first ?? pe.machine);
/** PKT-59-A → PKT-59; null when the number has no letter */
export const halfOf = (no: string) => /^(PKT-\d+)-[A-Z]{1,2}$/i.exec(no)?.[1].toUpperCase() ?? null;
export const OLD_HALF = 'This is an old label of the ISSUED half of a split packet. It does not say which pieces, and the packet it names is the half that stayed. Pick the pieces by hand.';

export function findScan(s: Scan, on: { pieces: ScanPiece[]; packets?: ScanPacket[]; batches?: ScanBatch[]; info?: Info }): Found {
  const info = on.info ?? (() => null); const none = (note?: string): Found => ({ hits: [], sure: false, note });
  const packets = on.packets ?? [], batches = on.batches ?? [];
  if (s.oldHalf) return none(OLD_HALF);
  if (s.job) return none(`${s.said} is already issued. Scan it where it is received.`);
  if (s.box) {
    if (/^BOX/.test(s.box.no)) return none(`${s.box.no} is a storage box. Scan the label of the lot itself.`);
    const p = packets.find((x) => (s.box!.id ? x.id === s.box!.id : x.no.toUpperCase() === s.box!.no)); if (p) return { hits: [{ t: 'packet', id: p.id }], sure: true };
    // PKT-59-A with no packet of that number: the issued half of a split. The packet PKT-59 is what stayed, so it is never picked for it
    return none(halfOf(s.box.no) ? `${s.box.no} is the part that was issued from ${halfOf(s.box.no)}. Pick the pieces by hand.` : undefined);
  }
  const has = (...xs: (string | null | undefined)[]) => xs.some((x) => !!x && s.keys.includes(x.toUpperCase()));
  if (s.keys.length) {
    const hits: ScanHit[] = [...on.pieces.filter((p) => has(p.no, p.barcode, p.code)).map((p) => ({ t: 'piece' as const, id: p.id })), ...batches.filter((b) => has(b.no, b.chocolate)).map((b) => ({ t: 'batch' as const, id: b.id }))];
    if (hits.length || !s.pe) return { hits, sure: hits.length === 1 };
  }
  const pe = s.pe; if (!pe) return none();
  if (pe.kind === 'PK') {
    const mine = packets.filter((p) => sameRun(pe, p.machine, p.run, p.now_machine) && (pe.cycle == null || p.cycle == null || p.cycle === pe.cycle)); const letter = (p: ScanPacket) => p.letter ?? keptLetter(p.split_seq ?? 0);
    const same = mine.filter((p) => letter(p) === pe.split);
    if (same.length) return { hits: same.map((p) => ({ t: 'packet', id: p.id })), sure: same.length === 1 && same[0].split_seq != null && (pe.cycle == null || same[0].cycle != null) };
    // a half that no packet is now: -A left it, or the label is from before a later split. Never the other half by itself
    return { hits: mine.map((p) => ({ t: 'packet', id: p.id })), sure: false, note: mine.length ? `${s.said} is not what the packet is called now: it was split. Check the pieces in your hand before you pick.` : undefined };
  }
  const type = pe.kind === 'CH' ? 'chocolate' : pe.kind === 'SR' ? 'seed' : pe.kind ? 'block' : null;
  const rows = type ? on.pieces.filter((p) => p.type === type).map((p) => { const i = info(p.no); return { p, i, run: sameRun(pe, i?.machine ?? p.machine, i?.run ?? p.run, i?.now_machine ?? (type === 'chocolate' ? p.machine : null)), born: bornOn(pe, i?.machine ?? p.machine, i?.run ?? p.run) }; }).filter((x) => x.run) : [];
  if (type !== 'chocolate' && rows.some((x) => x.born)) rows.splice(0, rows.length, ...rows.filter((x) => x.born));
  // each part of the code: true = the same, false = another one, null = not known on this phone
  const part = (want: number | string | null, got: number | string | null | undefined, known: boolean) => (want == null ? true : got == null ? (known ? false : null) : String(got) === String(want));
  const fit = rows.map((x) => { const known = !!x.i?.id; const a = [part(pe.cycle, x.i?.cycle, known && pe.kind !== 'CH'), part(pe.cell, x.i?.cell, known), part(pe.child, x.i?.child, known), ...(pe.kind === 'SR' && known ? [!!x.i?.harvested] : []), ...(pe.kind === 'FIN' && known ? [!!x.i?.final] : [])];
    return { p: x.p, ok: a.includes(false) ? false : a.includes(null) ? null : true }; }).filter((x) => x.ok !== false);
  const full = fit.filter((x) => x.ok); const list = full.length ? full : fit;
  const lots = pe.cell == null && (pe.kind == null || pe.kind === 'CH') ? batches.filter((b) => sameRun(pe, b.machine, b.run, b.now_machine) && (pe.cycle == null || b.cycle == null || b.cycle === pe.cycle)) : [];
  const hits: ScanHit[] = [...list.map((x) => ({ t: 'piece' as const, id: x.p.id })), ...lots.map((b) => ({ t: 'batch' as const, id: b.id }))];
  const checked = full.length > 0 || !fit.length;
  return { hits, sure: hits.length === 1 && checked, ask: !checked || (full.length === 0 && pe.kind != null && pe.kind !== 'CH') };
}

/** Incoming: which hand-overs hold what was scanned. After "Separate" the chocolate's slip still travels with its pieces, so a slip also finds
 *  a lot whose pieces are of that run. */
export function findHandovers(s: Scan, list: Handover[], info: Info = () => null): { ids: string[]; sure: boolean; note?: string } {
  const job = (h: Handover) => [h.id, h.send?.job_id, h.polish_send?.job_id];
  const pick = (f: (h: Handover) => boolean) => list.filter(f).map((h) => h.id); const one = (ids: string[], sure = true, note?: string) => ({ ids, sure: sure && ids.length === 1, note });
  if (s.job) { const ids = pick((h) => (s.job!.id ? job(h).includes(s.job!.id) : (h.ref_no ?? '').toUpperCase() === s.job!.no)); if (ids.length || !s.pe) return one(ids); }
  const run = (h: Handover, all = false) => { const ps = h.pieces ?? []; const f = (p: (typeof ps)[number]) => { const i = info(p.no); return sameRun(s.pe!, i?.machine ?? p.machine, i?.run ?? p.run, i?.now_machine ?? p.machine); }; return all ? ps.length > 0 && ps.every(f) : ps.some(f); };
  if (s.oldHalf) return { ids: s.pe ? pick((h) => run(h)) : [], sure: false, note: 'Old label of an issued half: check the pieces and the count before you accept.' };
  if (s.job) return { ids: s.pe ? pick((h) => run(h)) : [], sure: false };
  if (s.box) {
    const at = (no: string) => pick((h) => (h.pieces ?? []).some((p) => info(p.no)?.pk?.no?.toUpperCase() === no));
    const ids = at(s.box.no), from = halfOf(s.box.no);
    return ids.length || !from ? one(ids) : one(at(from), false, `${s.box.no} is a part of ${from}: check the pieces and the count before you accept.`);
  }
  if (s.keys.length) { const ids = pick((h) => (h.pieces ?? []).some((p) => [p.no, p.code, p.batch_no].some((x) => !!x && s.keys.includes(x.toUpperCase())))); if (ids.length || !s.pe) return one(ids); }
  if (!s.pe) return one([]);
  const type = s.pe.kind === 'CH' ? 'chocolate' : s.pe.kind === 'SR' ? 'seed' : 'block';
  // the piece itself first (its cycle and cell when this phone knows them), then any lot of that run
  const exact = pick((h) => !!s.pe!.kind && findScan(s, { info, pieces: (h.pieces ?? []).filter((p) => p.type === type).map((p) => ({ id: p.no, no: p.no, type: p.type, machine: p.machine, run: p.run })) }).hits.length > 0);
  if (exact.length) return one(exact);
  const other = (h: Handover) => s.pe!.kind === 'CH' && s.pe!.cycle != null && (h.pieces ?? []).some((p) => { const c = p.type === 'chocolate' ? info(p.no)?.cycle : null; return c != null && c !== s.pe!.cycle; });
  return one(pick((h) => run(h) && !other(h)));
}

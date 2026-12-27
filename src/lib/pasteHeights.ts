// Heights-only paste / upload for Continue same batch (owner 21-12-2026): a column copied from Excel / WhatsApp,
// or a CSV / XLSX, fills the height of each piece. Two shapes are read:
//  · pairs "1 4.47", "#1, 4.47", "1\t4.47", "P1 = 4.47"  → by piece number (first number = piece, second = height)
//  · plain heights "4.47 4.50 …" (one per line, or comma / space separated) → in piece order of the pieces going in
// Heights outside 0.1–30 mm are skipped (a typo, a carat weight) and reported.

export interface PasteResult { heights: Record<string, string>; bad: string[]; unknown: number[]; extra: number; mode: 'pairs' | 'order' | 'none' }

const NUM = /\d+(?:\.\d+)?/g;
const inMm = (h: number) => Number.isFinite(h) && h >= 0.1 && h <= 30;

/** rows = lines (text) or table rows (CSV / XLSX); cellNos = the pieces going in, in order */
export function parseHeights(rows: string[][] | string, cellNos: number[], /** the box is in µm (0179): 4470 is a height too */ um = false): PasteResult {
  const okH = (h: number) => inMm(h) || (um && h >= 50 && h <= 25_000);
  const lines: string[][] = typeof rows === 'string'
    ? rows.split(/\r?\n/).map((l) => [l]) : rows;
  // numbers per row; a row's text joined so "#1, 4.47" in one cell or in two cells reads the same
  const nums = lines.map((r) => (r.map((c) => String(c ?? '')).join(' ').replace(/(\d),(\d+)(?![\d.])/g, '$1.$2').match(NUM) ?? []).map(Number))
    .filter((r) => r.length > 0);
  const heights: Record<string, string> = {}; const bad: string[] = []; const unknown: number[] = [];
  if (!nums.length) return { heights, bad, unknown, extra: 0, mode: 'none' };
  const set = new Set(cellNos);
  // pairs: most rows have two numbers and the first is a whole piece number
  const pairs = nums.filter((r) => r.length >= 2 && Number.isInteger(r[0]) && r[0] > 0).length >= Math.ceil(nums.length / 2) && nums.some((r) => r.length >= 2);
  if (pairs) {
    for (const r of nums) {
      if (r.length < 2 || !Number.isInteger(r[0])) continue;   // a header or a stray number
      const [n, h] = r;
      if (!set.has(n)) { unknown.push(n); continue; }
      if (!okH(h)) { bad.push(`#${n}: ${h}`); continue; }
      heights[String(n)] = String(h);
    }
    return { heights, bad, unknown, extra: 0, mode: 'pairs' };
  }
  const flat = nums.flat();
  flat.forEach((h, i) => {
    if (i >= cellNos.length) return;
    if (!okH(h)) { bad.push(`#${cellNos[i]}: ${h}`); return; }
    heights[String(cellNos[i])] = String(h);
  });
  return { heights, bad, unknown, extra: Math.max(0, flat.length - cellNos.length), mode: 'order' };
}

/** "212.35" / "4.6" / "200-250" / "4.6 mm" / "1.2ct": does any of the numbers (carat, length, width, height) match?
 *  Same rule as stock_num_match in the database (0086): a number matches at its own precision (4.6 → 4.60–4.69), "a-b" is a range. */
export function numMatch(q: string, ...vals: (number | string | null | undefined)[]): boolean {
  const t = q.toLowerCase().replace(/\s|cts|ct|mm/g, '');
  const nums = vals.map((v) => (v == null || v === '' ? NaN : Number(v))).filter((v) => Number.isFinite(v));
  const r = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(t);
  if (r) { const lo = Math.min(+r[1], +r[2]), hi = Math.max(+r[1], +r[2]); return nums.some((v) => v >= lo && v <= hi); }
  if (!/^\d+(\.\d+)?$/.test(t) || t.length > 12) return false;
  const d = (t.split('.')[1] ?? '').length, lo = Number(t), hi = lo + 10 ** -d;
  return nums.some((v) => v >= lo - 1e-9 && v < hi - 1e-9);
}

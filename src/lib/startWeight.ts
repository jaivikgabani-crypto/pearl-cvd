// Total Starting Weight (0160, owner 24-12-2026): the operator can always type the ct going in, at Make a batch and at Start cycle.
// Typed = sent and kept by the server; left empty = nothing sent, the server works it out as before. A difference is only warned about, never blocked.
export const WEIGHT_WARN_PCT = 5;

/** the typed weight in ct (3 decimals, as the server keeps it); null when empty or not a weight above 0 */
export function readWeight(text: string): number | null {
  const n = Math.round(Number(text.trim()) * 1000) / 1000;
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
}

/** how far typed is from calculated, in % (signed); null when there is nothing to compare */
export const weightOff = (typed: number | null, calc: number | null): number | null => (typed != null && calc != null && calc > 0 ? ((typed - calc) / calc) * 100 : null);

/** The warning under the box, or null. `unweighed` = pieces with no ct of their own: the calculated sum is then only a part of the total,
 *  so more is expected and only a total below it is odd. */
export function weightWarning(typed: number | null, calc: number | null, unweighed = 0): string | null {
  const off = weightOff(typed, calc); if (off == null) return null;
  if (unweighed > 0) return off < 0 ? `Less than the pieces already weighed (${calc!.toFixed(2)} ct). Check the scale and the pieces. You can still save.` : null;
  if (Math.abs(off) <= WEIGHT_WARN_PCT + 1e-9) return null;   // exactly 5 % is still fine (1.05 against 1 is 5.000000000000004 in floats)
  return `${Math.abs(off).toFixed(1)} % ${off > 0 ? 'more' : 'less'} than calculated (${calc!.toFixed(2)} ct). Check the scale and the pieces. You can still save.`;
}

/** the payload part of batch.load / cycle.start: the key only when a weight was typed, so the server falls back by itself */
export const weightPayload = <K extends 'total_weight' | 'start_weight'>(key: K, text: string): Partial<Record<K, number>> => {
  const w = readWeight(text); return (w != null ? { [key]: w } : {}) as Partial<Record<K, number>>;
};

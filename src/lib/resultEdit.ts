// Admin Edit result (0149, 22-12-2026): what the edit form sends. Only what really changed goes to the server (result_edit), so an untouched
// field can never be "corrected" to a rounded or older value; the server works out growth, MKB and ct/h again and keeps before / after.
export type Output = 'chocolate' | 'pieces';
export type EditLocks = { is_final?: string; output?: string; weight?: string };
/** one cycle of batch_result (0149) as the edit form needs it */
export interface EditableCycle { cycle_id: string; cycle_no: number; status?: string; output: Output | null; output_weight: number | null; /** ct that went in; net = out − in */ weight_entering?: number | null; is_final: boolean; end_reason_id: string | null; end_reason?: string | null;
  end_at: string | null; run_hours: number | null; machine?: string | null; chocolate_no?: string | null; separated_from?: string | null; locks?: EditLocks | null; heights: Record<string, [number | null, number | null]>;
  final_pending?: { at: string; by: string | null } | null; edits?: { id: string; at: string; by: string | null; field: string | null; reason: string }[] }
export interface EditCell { id: string; cell_no: number; row: number; col: number; x?: number | null; y?: number | null }
export interface EditForm { output: Output; weight: string; /** starting weight, ct */ inW: string; isFinal: boolean; reasonId: string; end: string; heights: Record<string, string> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
/** final heights in number order. The server keys them by cell id: shown as the number of the place (1, 2, 3 …), never the id (owner 23-12-2026).
 *  Any other key (a position or a piece code) is shown as it is. */
export function heightGrid(heights: Record<string, (number | string | null)[] | null> | null | undefined, cells: Pick<EditCell, 'id' | 'cell_no'>[] | null | undefined): { key: string; no: string; h: number | null }[] {
  const no = new Map((cells ?? []).map((c) => [c.id, String(c.cell_no)]));
  return Object.entries(heights ?? {}).map(([key, v]) => { const h = v?.[1]; return { key, no: no.get(key) ?? (UUID.test(key) ? '?' : key), h: h == null || h === '' || !Number.isFinite(Number(h)) ? null : Number(h) }; })
    .sort((a, b) => Number(a.no === '?') - Number(b.no === '?') || a.no.localeCompare(b.no, undefined, { numeric: true }));
}

const s = (v: number | null | undefined) => (v == null ? '' : String(Number(v)));
/** the cells measured in this cycle (a held piece was not in it) */
export const editCells = (c: EditableCycle, cells: EditCell[]) => cells.filter((x) => c.heights[x.id]);
export function editForm(c: EditableCycle, cells: EditCell[], local: (iso: string) => string): EditForm {
  return { output: c.output ?? 'chocolate', weight: s(c.output_weight), inW: s(c.weight_entering), isFinal: c.is_final, reasonId: c.end_reason_id ?? '', end: c.end_at ? local(c.end_at) : '',
    heights: Object.fromEntries(editCells(c, cells).map((x) => [String(x.cell_no), s(c.heights[x.id][1])])) };
}
export const avgOf = (h: Record<string, string>) => { const v = Object.values(h).map(Number).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

/** the difference between the saved result (`was`) and the form (`now`): the payload for result.edit and the plain words the Admin checks */
export function editDiff(was: EditForm, now: EditForm, iso: (local: string) => string): { patch: Record<string, unknown>; words: string[]; error: string | null } {
  const patch: Record<string, unknown> = {}; const words: string[] = [];
  const out = { chocolate: 'Chocolate', pieces: 'Separate pieces' };
  if (now.output !== was.output) { patch.output = now.output; words.push(`Ended as ${out[was.output]} → ${out[now.output]}`); }
  if (now.isFinal !== was.isFinal) { patch.is_final = now.isFinal; words.push(now.isFinal ? 'Marked Final' : 'Final taken off: the batch can run another cycle'); }
  if (now.inW !== was.inW) {   // 0162: only this cycle's net weight and ct/h follow
    if (!(Number(now.inW) > 0)) return { patch, words, error: 'Enter the starting weight.' };
    if (Number(now.inW) !== Number(was.inW || NaN)) { patch.weight_entering = Number(now.inW); words.push(`Starting weight ${was.inW || '—'} → ${now.inW} ct`); } }
  if (now.weight !== was.weight) {
    if (!(Number(now.weight) > 0)) return { patch, words, error: 'Enter the weight.' };
    if (Number(now.weight) !== Number(was.weight || NaN)) { patch.output_weight = Number(now.weight); words.push(`Weight ${was.weight || '—'} → ${now.weight} ct`); } }
  if (now.reasonId !== was.reasonId && now.reasonId) { patch.end_reason_id = now.reasonId; words.push('End reason'); }
  if (now.end !== was.end) { if (!now.end) return { patch, words, error: 'Enter the end time.' }; patch.end_at = iso(now.end); words.push('End time'); }
  const cells = Object.keys(now.heights).filter((n) => now.heights[n] !== was.heights[n] && Number(now.heights[n] || NaN) !== Number(was.heights[n] || NaN));
  const bad = cells.filter((n) => !(Number(now.heights[n]) > 0));
  if (bad.length) return { patch, words, error: `Enter the height of cell ${bad.join(', ')}.` };
  if (cells.length) { patch.heights = cells.map((n) => ({ cell_no: Number(n), final: Number(now.heights[n]) }));
    words.push(`Height of ${cells.length === 1 ? 'cell' : `${cells.length} cells:`} ${cells.slice(0, 4).map((n) => `#${n} ${was.heights[n] || '—'} → ${now.heights[n]}`).join(', ')}${cells.length > 4 ? ' …' : ''}`); }
  return { patch, words, error: null };
}

/** item 2: how the cycle came out, in words. null = an old cycle that never said */
export function endedAs(c: Pick<EditableCycle, 'output' | 'chocolate_no' | 'separated_from'>): string | null {
  if (c.output === 'chocolate') return `Chocolate${c.chocolate_no ? ` (${c.chocolate_no})` : ''}`;
  if (c.output === 'pieces') return `Separate pieces${c.separated_from ? ` (separated from ${c.separated_from})` : ''}`;
  return null;
}

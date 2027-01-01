// The run and cycle of any pieces, one way for every label and row (owner 31-12-2026): "PE17 · OCT 01 · C2", "Mixed · max C3", or for bought stock that
// never grew in a reactor "Loose stock · PKT-61-A". Never only the DB number.
import { lotRun, type Ran } from './holdCustody';
import { ranOf } from './lotStanding';
import { usePeNames } from './peNames';

export interface RunPiece { no: string; machine?: string | null; run?: string | null; batch_no?: string | null }
export const looseStock = (no: string) => `Loose stock · ${no}`;
/** the line of a lot: its run and cycle, "Mixed · max C3" for several, null when no piece of it ever ran */
export const runOfRans = (rans: (Ran | null)[]) => lotRun(rans.map((ran) => ({ ran })));
/** `ran(piece)`: a block or harvested seed carries no cycle of its own, so its batch's */
export function useRans(nos: (string | null | undefined)[]): (x: RunPiece) => Ran | null {
  const name = usePeNames(nos); const batches = usePeNames(nos.map((n) => (n ? name(n).info?.batch_no : null)));
  return (x) => { const i = name(x.no, { machine: x.machine, run: x.run }).info; const b = i?.batch_no ?? x.batch_no; return ranOf(i ?? x, b ? batches(b).info?.cycle : null); };
}

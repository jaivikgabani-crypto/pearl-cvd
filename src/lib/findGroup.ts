// A folding group under a Find box (Lab Stock Today, 01-01-2027): what its badge says and whether it stands open.
// With no search the person's own choice holds. While searching, a group with a match opens by itself and one tap still
// folds it; a group with none is not a button at all.
export type GroupView = { badge: string; open: boolean; /** searched and nothing in it matches */ none: boolean };
export function groupView({ searching, total, found, chosen, folded }: { searching: boolean; /** null = still loading */ total: number | null; found: number; /** open by the person's own choice */ chosen: boolean; /** folded during this search */ folded: boolean }): GroupView {
  if (total == null) return { badge: '…', open: !searching && chosen, none: false };
  if (!searching) return { badge: String(total), open: chosen, none: false };
  return found ? { badge: `${found} of ${total}`, open: !folded, none: false } : { badge: '0', open: false, none: true };
}

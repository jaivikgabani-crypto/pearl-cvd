// Number boxes open the phone's own 3 × 4 pad (owner 29-12-2026; until then iPhones had type="number" for its Next key, which gives the cramped
// numbers-and-symbols keyboard). The iPhone pad has no Enter: the row above it (∧ ∨ ✓) goes from box to box. Android's pad keeps its Enter / Next.

/** Props for a number box: spread on the <input>. 'numeric' = whole numbers (pieces, cylinders). */
export function useNumKeys(mode: 'decimal' | 'numeric' = 'decimal'): { inputMode: 'decimal' | 'numeric' } {
  return { inputMode: mode };
}

// Sr numbers as people type and read them: "1-7", "1-5, 12" (the piece picker of a part sent now, laser and polish).
/** null = not a list of numbers */
export function parseRange(text: string): number[] | null {
  const parts = text.replace(/[–—]/g, '-').replace(/\s*-\s*/g, '-').split(/[,;\s]+/).filter(Boolean); const out = new Set<number>();
  for (const p of parts) {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(p); if (!m) return null;
    const a = Number(m[1]), b = Number(m[2] ?? m[1]); if (!a || !b) return null;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) out.add(n);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}
/** [1,2,3,4,5,12] → "1–5, 12" */
export function rangeText(nos: number[]): string {
  const s = [...nos].sort((a, b) => a - b); const out: string[] = [];
  for (let i = 0, j = 0; i < s.length; i = j + 1) { for (j = i; s[j + 1] === s[j] + 1;) j++; out.push(j > i ? `${s[i]}–${s[j]}` : `${s[i]}`); }
  return out.join(', ');
}
/** drag over the number tiles (owner 29-12-2026): the tile is added (`on`) or taken off. The picks come back in the order of `all` */
export function paint(all: string[], picked: string[], key: string, on: boolean): string[] {
  const s = new Set(picked); if (on) s.add(key); else s.delete(key); return all.filter((k) => s.has(k));
}

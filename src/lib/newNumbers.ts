// The green tick says what was made (owner 27-12-2026, permanent: CLAUDE.md "Green tick"). Every save's result carries `created`: the rows
// that got a number during it (0181, sync_push). This turns that list into the lines of the card.

export type MadeGroup = { label: string; nos: string[]; /** has a Pearl Exim code (PeCode) */ pe: boolean };
type Row = { t?: string; col?: string; no?: string; purpose?: string | null };

const kind = (r: Row): { label: string; pe: boolean } | null => {
  switch (r.t) {
    case 'chocolates': return { label: 'Chocolate', pe: true };
    case 'batches': return { label: 'Batch', pe: true };
    case 'storage_boxes': return r.purpose === 'packet' ? { label: 'Packet', pe: true } : { label: 'Box', pe: false };
    case 'blocks': return { label: 'Block', pe: true };
    case 'seeds': return { label: 'Seed', pe: true };
    case 'laser_jobs': return { label: r.col === 'challan_no' ? 'Challan' : 'Laser job', pe: false };
    case 'polish_jobs': return { label: 'Polish job', pe: false };
    case 'owner_issues': return { label: 'Issue', pe: false };
    case 'dept_transfers': return { label: 'Transfer', pe: false };
    case 'repair_jobs': return { label: r.col === 'challan_no' ? 'Challan' : 'Repair', pe: false };
    case 'cylinder_refills': return { label: r.col === 'challan_no' ? 'Challan' : 'Refill', pe: false };
    case 'machine_maintenance': return { label: 'Maintenance', pe: false };
    default: return null;
  }
};
// what a person looks for first
const ORDER = ['Chocolate', 'Packet', 'Batch', 'Block', 'Seed', 'Laser job', 'Polish job', 'Challan', 'Issue', 'Transfer', 'Repair', 'Refill', 'Maintenance', 'Box'];

export function madeGroups(result: unknown): MadeGroup[] {
  const rows = (result as { created?: unknown } | null)?.created; if (!Array.isArray(rows)) return [];
  const by = new Map<string, MadeGroup>();
  for (const r of rows as Row[]) {
    const k = kind(r); if (!k || !r.no) continue;
    const g = by.get(k.label) ?? { ...k, nos: [] }; if (!g.nos.includes(r.no)) g.nos.push(r.no); by.set(k.label, g);
  }
  return [...by.values()].sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label));
}
export const madeTitle = (g: MadeGroup) => `${g.nos.length === 1 ? 'New' : `${g.nos.length} new`} ${g.label.toLowerCase()}${g.nos.length === 1 ? '' : g.label === 'Box' ? 'es' : 's'}`;

// Machine maintenance (owner 09-12-2026): reasons a machine goes into maintenance. Same codes and labels as
// maintenance_reason_label() in the database (0083).
export const REASONS = [
  ['vacuum', 'Vacuum issue / leak'], ['power', 'Power / electrical'], ['microwave', 'Microwave / magnetron'], ['cooling', 'Chiller / cooling water'],
  ['gas', 'Gas line / MFC'], ['plasma', 'Plasma unstable'], ['plc', 'PLC / software'], ['service', 'Planned service'], ['other', 'Other'],
] as const;
export type ReasonCode = (typeof REASONS)[number][0];
export const reasonLabel = (code: string | null | undefined) => REASONS.find(([c]) => c === code)?.[1] ?? 'Other';
/** what the machine tile shows as the down reason: "Vacuum issue / leak · note", or the note alone for Other */
export const downText = (code: string, note: string) => (code === 'other' ? note.trim() : `${reasonLabel(code)}${note.trim() ? ` · ${note.trim()}` : ''}`);
/** parts the maintenance person picks from (free text is fine too) */
export const COMMON_PARTS = ['Vacuum pump', 'Turbo pump', 'Gate valve', 'Pressure gauge', 'O-ring / seal', 'Magnetron', 'Microwave generator', 'Waveguide',
  'Quartz window', 'MFC (mass flow controller)', 'Gas line / fitting', 'Chiller pump', 'Water line / hose', 'Pyrometer', 'Thermocouple', 'PLC card', 'Power supply', 'Stage / holder'];

// ---- the workbench (owner 24-12-2026, 0168): down machines first, what each one waits for, when it is ready, and where every part came from ----
export type MEvent = { id: string; mt_no: string; machine_id: string; machine: string; reason_code: string; reason_label: string; reason: string | null; open: boolean;
  started_at: string; ended_at: string | null; end_note: string | null; hours: number; started_by: string | null; ended_by: string | null; blocker?: string | null; expected_at?: string | null };
export type Source = 'spare' | 'machine' | 'repair' | 'new';
export type PartLog = { id: string; machine_id: string | null; machine: string | null; maintenance_id: string | null; kind: 'replaced' | 'change' | 'taken'; part_name: string;
  old_serial: string | null; new_serial: string | null; note: string | null; at: string; by: string | null; source?: Source | null; other_machine?: string | null; old_to?: 'removed' | 'spare' | 'donor' | null;
  data?: { make?: string; model?: string; rating?: string; supplier?: string; cost?: number } | null };
export type WorkLog = { id: string; machine_id: string; machine?: string; maintenance_id: string | null; at: string; by: string | null; work: string | null; blocker: string | null; expected_at: string | null; photos: string[] };
export type RegPart = { id: string; machine_id: string | null; machine: string | null; slot: string; category: string | null; description: string | null; manufacturer: string | null;
  model: string | null; serial: string | null; made: string | null; calibrated_by: string | null; medium: string | null; rating: string | null; interface: string | null;
  status: 'fitted' | 'at_repair' | 'spare' | 'removed'; since: string; note: string | null; repaired?: boolean | null };
export type Missing = { machine_id: string; machine: string; slot: string; serial: string | null; at: string; to: string | null };

export const SOURCES: [Source, string, string][] = [['spare', 'Spare stock', 'A part from the shelf'], ['machine', 'Another machine', 'Taken off a machine, running or not'],
  ['repair', 'Back from repair', 'Repaired and received back'], ['new', 'New purchase', 'Bought new']];
/** what a down machine waits for: one tap, or typed */
export const BLOCKERS = ['Waiting for a part', 'Waiting for the vendor', 'Waiting for repair to come back', 'Leak test running', 'Needs a decision', 'Waiting for power / gas / water'];

const IST = { timeZone: 'Asia/Kolkata' } as const;
export const mday = (iso: string) => new Date(iso).toLocaleString('en-IN', { ...IST, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
/** "45 min" · "7:20 h" · "2 d 5 h" */
export function downFor(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - +new Date(iso)) / 60_000)); const h = Math.floor(min / 60);
  return h < 1 ? `${min} min` : h < 48 ? `${h}:${String(min % 60).padStart(2, '0')} h` : `${Math.floor(h / 24)} d ${h % 24} h`;
}
/** the ready time: "Ready 25 Dec, 20:00 · in 14 h", or late */
export function readyText(iso: string | null | undefined, now: number): { t: string; late: boolean } | null {
  if (!iso) return null;
  const d = +new Date(iso) - now; const h = Math.abs(d) / 3_600_000; const w = h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
  return { t: `Ready ${mday(iso)} · ${d < 0 ? `${w} late` : `in ${w}`}`, late: d < 0 };
}
const istDay = (now: number, add = 0) => new Date(now + 19_800_000 + add * 86_400_000).toISOString().slice(0, 10);
/** the ready times people say: the end of a shift. Factory time. */
export function readyChoices(now: number): [string, string][] {
  const at = (add: number, hm: string) => new Date(`${istDay(now, add)}T${hm}:00+05:30`).toISOString();
  const all: [string, string][] = [['Today 20:00', at(0, '20:00')], ['Tomorrow 08:00', at(1, '08:00')], ['Tomorrow 20:00', at(1, '20:00')], ['In 2 days', at(2, '20:00')], ['In 3 days', at(3, '20:00')], ['In a week', at(7, '20:00')]];
  return all.filter(([, iso]) => +new Date(iso) - now > 30 * 60_000);
}
export const istInput = (iso: string) => new Date(+new Date(iso) + 19_800_000).toISOString().slice(0, 16);
export const fromIstInput = (v: string) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? new Date(`${v}:00+05:30`).toISOString() : null);
export const todayIst = (now = Date.now()) => istDay(now);

/** where the fitted part came from, in words */
export const sourceText = (p: Pick<PartLog, 'source' | 'other_machine' | 'data'>) => (p.source === 'machine' ? `taken from ${p.other_machine ?? 'another machine'}` : p.source === 'spare' ? 'from spare stock'
  : p.source === 'repair' ? 'back from repair' : p.source === 'new' ? `new purchase${p.data?.supplier ? ` from ${p.data.supplier}` : ''}` : null);
export const oldText = (p: Pick<PartLog, 'old_to' | 'other_machine' | 'old_serial'>) => (p.old_to === 'spare' ? 'old one to spare stock' : p.old_to === 'donor' ? `old one fitted on ${p.other_machine ?? 'the other machine'}` : null);
/** one part line: title + the story under it */
export function partLine(p: PartLog): { title: string; sub: string } {
  if (p.kind === 'change') return { title: p.part_name, sub: p.note ?? '' };
  const serial = p.old_serial || p.new_serial ? `${p.old_serial ?? '—'} → ${p.new_serial ?? '—'}` : null;
  if (p.kind === 'taken') return { title: p.new_serial ? `${p.part_name} swapped with ${p.other_machine ?? ''}`.trim() : `${p.part_name} given to ${p.other_machine ?? ''}`.trim(), sub: serial ? `Serial ${p.new_serial ? serial : p.old_serial}` : '' };
  return { title: `${p.part_name} replaced`, sub: [sourceText(p), serial && `serial ${serial}`, oldText(p), p.data?.cost != null ? `₹${p.data.cost}` : null, p.note].filter(Boolean).join(' · ') };
}

/** the parts that can go in, for the chosen source: the same kind of part first, then the rest */
export function partChoices(parts: RegPart[], src: Source, slot: string, machineId: string, donorId?: string): RegPart[] {
  const word = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim(); const w = word(slot); const kind = (s: string) => word(s).split(' ').at(-1) ?? '';
  const pool = parts.filter((p) => (src === 'machine' ? p.status === 'fitted' && !!p.machine_id && p.machine_id !== machineId && (!donorId || p.machine_id === donorId)
    : src === 'spare' ? p.status === 'spare' && !p.repaired : src === 'repair' ? p.status === 'spare' && !!p.repaired : false));
  const rank = (p: RegPart) => (w && word(p.slot) === w ? 0 : w && kind(p.slot) === kind(slot) ? 1 : 2);
  return pool.map((p, i) => [rank(p), i, p] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}
/** what is still missing on the part form, or null */
export function partGap(f: { machine: string; name: string; kind: 'replaced' | 'change'; source: Source | ''; donor: string; partId: string; serial: string; oldPartId: string; oldTo: string }): string | null {
  if (!f.machine) return 'Choose the machine.';
  if (!f.name.trim()) return f.kind === 'replaced' ? 'Which part was replaced?' : 'What was changed?';
  if (f.kind === 'change') return null;
  if (!f.source) return 'Where did the new part come from?';
  if (f.source === 'machine' && !f.donor) return 'Which machine did it come from?';
  if (f.source === 'machine' && !f.partId && !f.serial.trim()) return 'Choose the part that was taken, or type its serial no.';
  if ((f.source === 'spare' || f.source === 'repair') && !f.partId && !f.serial.trim()) return 'Choose the part, or type its serial no.';
  if (f.source === 'new' && !f.serial.trim()) return 'Type the serial no of the new part.';
  return null;
}

export type DayReport = { day: string; site: { name: string; company: string | null } | null; out: number;
  machines: { code: string; mt_no: string; reason: string; note: string | null; started_at: string; started_by: string | null; ended_at: string | null; ended_by: string | null; end_note: string | null; hours_day: number; hours_all: number; blocker: string | null; expected_at: string | null; logs: WorkLog[] }[];
  parts: PartLog[]; repairs: { repair_no: string; what: 'sent' | 'back'; party: string | null; machine: string | null; at: string; cost: number | null; challan_no?: number | null; lines: RLine[] | null }[] };
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: false });
export const dayTitle = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** the same report as text, for WhatsApp */
export function reportText(r: DayReport): string {
  const L = [`*Maintenance · ${dayTitle(r.day)}*`]; const open = r.machines.filter((m) => !m.ended_at); const back = r.machines.filter((m) => m.ended_at);
  L.push(`${open.length} down · ${back.length} back in work · ${r.parts.filter((p) => p.kind === 'replaced').length} parts changed · ${r.out} challan${r.out === 1 ? '' : 's'} out`);
  for (const m of [...open, ...back]) {
    L.push('', `*${m.code}* · ${m.reason}${m.note ? ` (${m.note})` : ''} · ${m.hours_all} h${m.ended_at ? ` · back at ${clock(m.ended_at)}` : ''}`);
    for (const l of m.logs) if (l.work) L.push(`- ${clock(l.at)} ${l.work}${l.by ? ` (${l.by})` : ''}`);
    for (const p of r.parts.filter((x) => x.machine === m.code)) { const x = partLine(p); L.push(`- ${x.title}${x.sub ? `: ${x.sub}` : ''}`); }
    if (!m.ended_at) L.push(`Waiting for: ${m.blocker ?? 'nothing noted'} · Ready: ${m.expected_at ? mday(m.expected_at) : 'no time yet'}`); else if (m.end_note) L.push(m.end_note);
  }
  const loose = r.parts.filter((p) => !r.machines.some((m) => m.code === p.machine)); if (loose.length) { L.push('', '*Other machines*'); for (const p of loose) { const x = partLine(p); L.push(`- ${p.machine}: ${x.title}${x.sub ? `, ${x.sub}` : ''}`); } }
  if (r.repairs.length) { L.push('', '*Repairs*'); for (const x of r.repairs) L.push(`- ${challanName(x)} ${x.what === 'sent' ? 'sent to' : 'back from'} ${x.party ?? '—'}: ${(x.lines ?? []).map((l) => `${goodsLine(l).head}${l.back_ok === false && x.what === 'back' ? ' (not repaired)' : ''}`).join(', ')}`); }
  return L.join('\n');
}

// ---- repair challans (owner 24-12-2026, 0169): a machine and a part on every line, our own challan number, parts back one by one ----
export type RLine = { id: string; part_name: string; serial: string | null; qty: number; problem: string | null; back_serial: string | null; back_ok: boolean | null; machine_id?: string | null; machine?: string | null; part_id?: string | null;
  make?: string | null; model?: string | null; rating?: string | null; value?: number | null; returned_at?: string | null; returned_by?: string | null; back_to?: 'machine' | 'spare' | 'scrap' | null; back_machine?: string | null; cost?: number | null; back_note?: string | null };
export type Repair = { id: string; repair_no: string; challan_no?: number | null; status: 'out' | 'back'; sent_at: string; back_at: string | null; machine_id: string | null; machine: string | null;
  party: string | null; taken_by: string | null; vehicle_no: string | null; expected_back: string | null; notes: string | null; back_note: string | null; cost: number | null; lines: RLine[] };
/** "Challan 147", or the old RP number */
export const challanName = (r: { challan_no?: number | null; repair_no: string }) => (r.challan_no ? `Challan ${r.challan_no}` : r.repair_no === 'new' ? 'New challan' : r.repair_no);
/** PE08 → [PE-08], as on the paper challan */
export const machineTag = (code: string | null | undefined) => (code ? `[${code.replace(/^([A-Z]+)-?(\d)/, '$1-$2')}]` : '');
export const isBack = (l: RLine) => !!l.returned_at || (l.returned_at === undefined && l.back_ok != null);
/** days out, and how late it is against the date it was promised */
export function outFor(r: Pick<Repair, 'sent_at' | 'expected_back'>, now: number): { days: number; late: number; text: string } {
  const d = (iso: string) => Math.floor((+new Date(iso) + 19_800_000) / 86_400_000); const today = Math.floor((now + 19_800_000) / 86_400_000);
  const days = Math.max(0, today - d(r.sent_at)); const late = r.expected_back ? Math.max(0, today - Math.floor(+new Date(`${r.expected_back}T00:00:00Z`) / 86_400_000)) : 0;
  return { days, late, text: `${days === 0 ? 'Sent today' : `${days} day${days === 1 ? '' : 's'} out`}${late ? ` · ${late} day${late === 1 ? '' : 's'} overdue` : ''}` };
}
/** the address under a party's name on a challan, without the lines the name already says ("Alicat Service Surat" / "Surat"); null = nothing left to print */
export function addressUnder(name: string | null | undefined, address: string | null | undefined): string | null {
  const plain = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `; const has = plain(name ?? '');
  return (address ?? '').split('\n').map((l) => l.trim()).filter((l) => plain(l).trim() && !has.includes(plain(l))).join('\n') || null;
}
/** the line on paper: part, model, serial, range, machine */
export const goodsLine = (l: Pick<RLine, 'part_name' | 'make' | 'model' | 'serial' | 'rating' | 'machine'>) => ({ head: [l.part_name, machineTag(l.machine)].filter(Boolean).join(' '),
  sub: [[l.make, l.model].filter(Boolean).join(' '), l.serial ? `S/N ${l.serial}` : null, l.rating ? `Range ${l.rating.replace(/^Range:\s*/i, '')}` : null].filter(Boolean).join(' · ') });
export type SendLine = { key: string; part_id: string | null; machine_id: string | null; machine: string | null; part_name: string; serial: string; make: string; model: string; rating: string; qty: string; value: string; problem: string; loose: boolean };
export const lineFromPart = (p: RegPart, key: string): SendLine => ({ key, part_id: p.id, machine_id: p.machine_id, machine: p.machine, part_name: p.slot, serial: p.serial ?? '', make: p.manufacturer ?? '', model: p.model ?? '', rating: p.rating ?? '', qty: '1', value: '', problem: '', loose: false });
export const FAULTS = ['Not working', 'Reading wrong', 'Flow issue', 'Leaking', 'Calibration', 'Service'];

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

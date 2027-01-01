// One series for the parameter charts (0200): the machine's minutes (last 48 h) and hours (older), as telemetry_series sends them.
// Gas values are in it only for an unlocked Owner (SQL); `plcParams` also leaves them out once the phone is locked again.
export type Stats = Record<string, [number, number, number, number]>;
export type Series = { step: number; hours: { at: string; stats: Stats; recipe?: string | null }[]; points: { at: string; stats: Stats; recipe?: string | null }[] };
export type PlcPoint = { at: string; avg: number; min: number; max: number; /** an hourly point: drawn with its min-max band */ hour: boolean; /** what LabVIEW named then */ recipe?: string };
export type PlcParam = { key: string; label: string; unit: string; /** the reading form's key, for the hand-entered dots */ manual?: string; gas?: boolean };

const flow = (key: string, label: string): PlcParam => ({ key, label, unit: '' });
const degrees = (key: string, label: string): PlcParam => ({ key, label, unit: '°C' });
export const PLC_PARAMS: PlcParam[] = [
  { key: 'temperature_c', label: 'Temp', unit: '°C', manual: 'temp' }, { key: 'fp_w', label: 'Power (FP)', unit: 'W', manual: 'power' }, { key: 'rp_w', label: 'Reflected power', unit: 'W', manual: 'ref_power' },
  { key: 'pres_chamber_torr', label: 'Chamber pressure', unit: 'Torr', manual: 'chamber' }, { key: 'pres_plenum_torr', label: 'Plenum pressure', unit: 'Torr', manual: 'plenum' },
  { key: 'h2', label: 'H2', unit: 'sccm', manual: 'h2' }, { key: 'ch4', label: 'CH4', unit: 'sccm', manual: 'ch4', gas: true }, { key: 'n2', label: 'N2', unit: 'sccm', manual: 'n2', gas: true },
  { key: 'co2', label: 'CO2', unit: 'sccm', gas: true }, { key: 'ar', label: 'Ar', unit: 'sccm', manual: 'ar', gas: true },
  flow('chamber_flow', 'Chamber water flow'), flow('stage_flow', 'Stage water flow'), flow('mw_flow', 'MW water flow'),
  degrees('stage_out_c', 'Stage water out'), degrees('mw_head_c', 'MW head'), degrees('mw_head_in_c', 'MW head water in'), degrees('mw_head_out_c', 'MW head water out'),
  degrees('cpu_in_c', 'MW CPU water in'), degrees('cpu_out_c', 'MW CPU water out'), { key: 'cda_bar', label: 'CDA air', unit: 'bar' },
  ...['H2', 'CH4', 'N2', 'CO2', 'Ar'].map((g) => ({ key: `${g.toLowerCase()}_drift`, label: `${g} MFC drift`, unit: '%' })),
];

/** one parameter's points, oldest first */
export function pointsOf(s: Series | null | undefined, key: string): PlcPoint[] {
  if (!s) return [];
  const take = (rows: Series['hours'], hour: boolean) => rows.flatMap((r) => { const v = r.stats?.[key];
    // an hour stands at its middle
    return v ? [{ at: hour ? new Date(Date.parse(r.at) + 1_800_000).toISOString() : r.at, avg: Number(v[0]), min: Number(v[1]), max: Number(v[2]), hour, ...(r.recipe ? { recipe: r.recipe } : {}) }] : []; });
  return [...take(s.hours ?? [], true), ...take(s.points ?? [], false)].sort((a, b) => a.at.localeCompare(b.at));
}
/** the parameters the series holds anything for */
export const plcParams = (s: Series | null | undefined, hidden: boolean): PlcParam[] => PLC_PARAMS.filter((p) => !(hidden && p.gas) && pointsOf(s, p.key).length > 0);
/** unbroken stretches: a silence longer than `gapH` hours is not joined over */
export function stretches<T extends { at: string }>(pts: T[], gapH = 2): T[][] {
  const out: T[][] = [];
  for (const p of pts) { const g = out.at(-1); if (g && Date.parse(p.at) - Date.parse(g.at(-1)!.at) <= gapH * 3_600_000) g.push(p); else out.push([p]); }
  return out;
}

// Running data analysis (owner 14-12-2026): helpers and plain-language notes for one machine run. No imports, so it is unit-tested.
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
export const FIELDS: [key: string, label: string, unit?: string][] = [
  ['temp', 'Temp', '°C'], ['power', 'Power', 'W'], ['ref_power', 'RP'], ['chamber_set', 'Chamber set'], ['chamber', 'Chamber'],
  ['plenum_set', 'Plenum set'], ['plenum', 'Plenum'], ['h2', 'H2', 'sccm'], ['ch4', 'CH4'], ['o2', 'O2'], ['n2', 'N2'], ['ar', 'Ar'],
  ['m_torr', 'Pressure', 'mTorr'], ['moly_temp', 'Moly temp', '°C'], ['moly_h', 'Moly H', 'mm'], ['total_pcs', 'Pcs'], ['size', 'Size', 'mm']];
export const TRENDS = ['temp', 'power', 'chamber', 'plenum', 'h2', 'moly_temp'];
export const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const hrs = (a?: string | null, b?: string | null) => (a ? Math.max(0, ((b ? new Date(b) : new Date()).getTime() - new Date(a).getTime()) / 3_600_000) : null);
export const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

export type Note = { tone: 'good' | 'warn' | 'info'; text: string };
const pct = (a: number, b: number) => (b ? Math.abs(a - b) / Math.abs(b) * 100 : 0);
/** Plain-language reading of one run (owner 14-12-2026: "a deeper analysis and interpretation from machine run information"). */
export function analyse(readings: any[], cyc: any, cycles: any[]): Note[] {
  const out: Note[] = []; const r = readings.filter((x) => x.record_type !== 'pre_process');
  const done = cycles.filter((c) => c.id !== cyc.id && c.status === 'completed');
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  // growth and hours against this machine's own finished cycles
  const rates = done.map((c) => num(c.avg_growth_rate)).filter((v): v is number => v !== null); const typRate = avg(rates);
  const rate = num(cyc.avg_growth_rate);
  if (rate !== null && typRate !== null) {
    const d = ((rate - typRate) / typRate) * 100;
    out.push({ tone: d < -10 ? 'warn' : d > 10 ? 'good' : 'info', text: `Growth ${rate.toFixed(2)} µm/h is ${Math.abs(d) < 3 ? 'about the same as' : `${Math.abs(d).toFixed(0)}% ${d > 0 ? 'above' : 'below'}`} this machine's usual ${typRate.toFixed(2)} µm/h (last ${rates.length} cycles).` });
  } else if (cyc.status === 'running') out.push({ tone: 'info', text: 'Growth rate is known when the cycle ends (heights are measured then).' });
  const hrsNow = num(cyc.run_hours) ?? hrs(cyc.start_at, cyc.end_at); const typH = avg(done.map((c) => num(c.run_hours)).filter((v): v is number => v !== null));
  if (hrsNow !== null && typH) out.push({ tone: cyc.status === 'running' && hrsNow > typH * 1.15 ? 'warn' : 'info',
    text: `${cyc.status === 'running' ? 'Running' : 'Ran'} ${hrsNow.toFixed(1)} h; this machine's cycles usually run ${typH.toFixed(0)} h.` });
  if (r.length < 2) { out.push({ tone: 'info', text: r.length ? 'Only one reading so far: changes show from the second one.' : 'No hourly readings in this run yet.' }); return out; }
  // missed readings: gaps over 90 minutes between hourly readings
  const gaps = r.slice(1).map((x, i) => (new Date(x.taken_at).getTime() - new Date(r[i].taken_at).getTime()) / 3_600_000);
  const long = gaps.filter((g) => g > 1.5);
  out.push(long.length ? { tone: 'warn', text: `${long.length} gap${long.length > 1 ? 's' : ''} of more than 1½ h between readings (longest ${Math.max(...long).toFixed(1)} h).` }
    : { tone: 'good', text: `Readings came regularly: ${r.length} readings, none more than 1½ h apart.` });
  // stability of the main parameters over the run
  const steady: string[] = [], moving: string[] = [];
  for (const k of TRENDS) {
    const v = r.map((x) => num(x[k])).filter((x): x is number => x !== null); if (v.length < 2) continue;
    const mean = avg(v)!; const spread = mean ? ((Math.max(...v) - Math.min(...v)) / Math.abs(mean)) * 100 : 0;
    const label = FIELDS.find(([x]) => x === k)![1];
    if (spread <= 2) steady.push(label); else moving.push(`${label} ${Math.min(...v)}–${Math.max(...v)} (${spread.toFixed(0)}%)`);
  }
  if (steady.length) out.push({ tone: 'good', text: `Steady through the run: ${steady.join(', ')}.` });
  if (moving.length) out.push({ tone: moving.some((t) => Number(t.match(/\((\d+)%\)/)?.[1]) > 5) ? 'warn' : 'info', text: `Moved during the run: ${moving.join('; ')}.` });
  // the biggest single changes between two readings
  const jumps: { k: string; at: string; from: number; to: number; p: number }[] = [];
  for (const [k] of FIELDS) for (let i = 1; i < r.length; i++) {
    const a = num(r[i - 1][k]), b = num(r[i][k]); if (a === null || b === null || a === b) continue;
    jumps.push({ k, at: r[i].taken_at, from: a, to: b, p: pct(b, a) });
  }
  jumps.sort((a, b) => b.p - a.p);
  if (jumps.length) out.push({ tone: jumps[0].p > 5 ? 'warn' : 'info', text: `Biggest changes: ${jumps.slice(0, 3).map((j) => `${FIELDS.find(([x]) => x === j.k)![1]} ${j.from} → ${j.to} at ${when(j.at)}`).join('; ')}.` });
  else out.push({ tone: 'good', text: 'No parameter was changed during the run.' });
  // which way temperature and power are heading in the last readings
  const last = r.slice(-4);
  for (const k of ['temp', 'power']) {
    const v = last.map((x) => num(x[k])).filter((x): x is number => x !== null); if (v.length < 3) continue;
    const d = v.at(-1)! - v[0]; const label = FIELDS.find(([x]) => x === k)![1];
    if (pct(v.at(-1)!, v[0]) >= 1) out.push({ tone: 'info', text: `${label} is ${d > 0 ? 'rising' : 'falling'} lately: ${v[0]} → ${v.at(-1)} over the last ${v.length} readings.` });
  }
  return out;
}


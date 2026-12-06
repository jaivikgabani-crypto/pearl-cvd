// Calculation diff: every replayed cycle as the app stored it vs the sheet / answer key. Writes test-data/replay/out/calc.md
import fs from 'node:fs';
import { sql, ist } from './lib.mjs';
const at = ([d, t]) => ist(d, String(t).replace('(?)', '').trim()).getTime();
const files = { PE17: 'pe17_may-01-26.json', PE02: 'pe02_jun-04-26.json', PE28: 'pe28_sep01-26.json' };
const hm = (s) => { if (s == null) return null; const m = String(s).match(/(\d+)[:.](\d+)/); return m ? Number(m[1]) + Number(m[2]) / 60 : Number(s); };
const num = (x) => (x == null || /\?/.test(String(x)) ? null : Number(x));
const pct = (a, b) => (a == null || b == null || !b ? '' : `${(((a - b) / b) * 100).toFixed(1)}%`);
const rows = []; const flags = [];
for (const [code, f] of Object.entries(files)) {
  const D = JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url)));
  const sheet = D.cycles.filter((c) => c.cycle);
  const db = sql(`select c.cycle_no, c.start_at, c.end_at, c.run_hours, c.avg_batch_height, c.net_height, c.avg_growth_rate, c.weight_entering, c.output_weight, (select weight from chocolates ch where ch.id = c.output_chocolate_id) choc_weight, c.net_weight, r.code reason,
      (select count(*) from readings x where x.cycle_id = c.id) nread, (select count(*) from batch_cells bc where bc.batch_id = c.batch_id and (bc.held_at_cycle is null or bc.held_at_cycle > c.cycle_no)) pcs
    from cycles c join machines m on m.id = c.machine_id left join closure_reasons r on r.id = c.end_reason_id where m.code = '${code}' and c.status = 'completed' order by c.start_at`);
  sheet.forEach((s, i) => {
    const want = at(s.start);   // closest app cycle by full start time (date + time)
    const d = db.map((x) => ({ x, dt: Math.abs(new Date(x.start_at).getTime() - want) })).filter((o) => o.dt < 6 * 3600e3).sort((a, b) => a.dt - b.dt)[0]?.x ?? null;
    const gr = num(s.gr_key ?? s.gr_sheet), hrs = hm(s.hrs);
    const appGr = d ? Number(d.avg_growth_rate) : null;
    const diff = gr && appGr ? Math.abs(appGr - gr) / gr : null;
    if (diff != null && diff > 0.02) flags.push(`${code} ${s.cycle}: app ${appGr} vs sheet ${gr} (${pct(appGr, gr)})`);
    rows.push(`| ${code} | ${s.cycle} | ${s.hrs ?? ''} | ${d?.run_hours ?? '—'} | ${s.gh ?? ''} | ${d?.net_height ?? '—'} | ${s.gr_sheet ?? ''}${s.gr_key ? ` (key ${s.gr_key})` : ''} | ${appGr ?? '—'} | ${pct(appGr, gr)} | ${s.iw ?? ''} | ${d?.weight_entering ?? '—'} | ${s.fw ?? ''} | ${d?.choc_weight ?? '—'}${d && d.output_weight != null && Number(d.output_weight) !== Number(d.choc_weight) ? ` (after laser ${d.output_weight})` : ''} | ${s.reason ?? ''} / ${d?.reason ?? '—'} | ${(s.readings ?? []).length} / ${d?.nread ?? '—'} |`);
    void hrs;
  });
}
const md = `| M/c | Cycle | Hrs sheet | Hrs app | GH sheet | GH app | GR sheet | GR app | GR diff | IW sheet | IW app | FW sheet | FW app | Reason sheet/app | Readings sheet/app |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

GR differences over 2 %: ${flags.length ? flags.join('; ') : 'none'}
`;
fs.mkdirSync('test-data/replay/out', { recursive: true }); fs.writeFileSync('test-data/replay/out/calc.md', md); console.log(md);

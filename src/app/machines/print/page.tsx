'use client';
// Daily running sheet, A4 (owner 21-12-2026, Admin + Owner): all 30 machines PE01–PE30 on ONE portrait page, black on white with crisp
// borders. Power (W) and Remarks / Defects are blank (22-12-2026) so the round writes them by pen; both can be typed on screen, or filled
// from the last reading with one tap. The rest comes from the floor copy on the phone: status (+ recipe), exact run hours at the print moment (H:MM), pcs, start ct, start
// height, moly, and the current cycle's latest defects / remark. Each row keeps room to write by pen.
import { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Loading } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { batchTag, nowOn } from '@/lib/batchName';
import { originMachine, runCode } from '@/lib/peCode';
import { depositionHours, hhmm, type Machine, useFloor } from '@/lib/floor';
import { molyLine } from '@/lib/labels';
import { printDoc } from '@/lib/print';
import { ISSUES, num } from '@/lib/runInsight';
import { useSession } from '@/lib/session';

type St = 'Running' | 'Startup' | 'Idle' | 'Down';
const CODES = Array.from({ length: 30 }, (_, i) => `PE${String(i + 1).padStart(2, '0')}`);
const sheetStatus = (m: Machine | undefined): St => (!m ? 'Idle' : m.state === 'down' ? 'Down' : m.state === 'operational' ? 'Running'
  : m.state === 'available' ? 'Idle' : 'Startup');   // prep needed, cleaning, loaded = startup / prep
const nowText = (d: Date) => { const t = d.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return t.replace(',', ' ·'); };

/** "3 pc crack, 1 pc DLC line" from the cycle's latest defect report, else the last reading's remark; "ok" when nothing is written */
function defectText(m: Machine | undefined): string {
  if (!m || m.state !== 'operational') return '';
  const ld = m.cycle?.latest_defect;
  const parts = ld ? ISSUES.filter((i) => (ld.defects?.[i.key] ?? 0) > 0).map((i) => `${ld.defects[i.key]} pc ${i.label.toLowerCase()}`) : [];
  if (ld?.note?.trim()) parts.push(ld.note.trim());
  if (!parts.length) { const r = typeof m.last_reading?.remark === 'string' ? m.last_reading.remark.trim() : ''; parts.push(r || 'ok'); }
  return parts.join(', ');
}

export default function DailySheet() {
  const { floor } = useFloor(); const { person, boot } = useSession();
  // by role, not desk (owner 21-12-2026): an admin signed in on a shared Lab device gets the 'lab' desk but may still print
  const allowed = !!person && (person.role === 'admin' || isOwner(person, boot));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const by = useMemo(() => new Map((floor?.machines ?? []).map((m) => [m.code.toUpperCase(), m])), [floor]);
  const [fill, setFill] = useState(false);   // off each time the sheet opens: a stale value on paper reads as a fresh one
  const [power, setPower] = useState<Record<string, string>>({}); const [remark, setRemark] = useState<Record<string, string>>({});
  if (!floor) return <Loading text="Loading machines…" hint="First time needs internet" />;
  if (!allowed) return <main className="mx-auto max-w-3xl p-4"><Empty>The daily sheet is for Admin and Owner.</Empty></main>;
  const rows = CODES.map((code) => {
    const m = by.get(code); const st = sheetStatus(m); const c = m?.state === 'operational' ? m.cycle : null; const b = m && m.state !== 'down' ? m.batch : null;
    const hs = c && b ? (b.cells ?? []).map((x) => Number(c.start_heights?.[String(x.cell_no)] ?? x.start_height)).filter((h) => h > 0) : [];
    const pw = num(m?.last_reading?.power);
    const full = batchTag(b, code)?.run ?? c?.run_no ?? null; const run = full && [nowOn(code, full) && originMachine(code, full), runCode(full)].filter(Boolean).join('-');   // the row is the machine; one that started elsewhere says so: PE26-OCT01 (owner 27-12-2026)
    return { code, m, st, shut: !!c?.shutdown_at, recipe: b?.recipe ?? null, run, cycleNo: c?.cycle_no ?? null,
      hours: c ? depositionHours(c, now.getTime()) : null, pcs: b?.total_pieces ?? null, ct: c ? num(c.weight_entering) ?? num(b?.total_weight) : null,
      ht: hs.length ? hs.reduce((a, h) => a + h, 0) / hs.length : null, moly: b ? molyLine(b.molies, b.moly_stacking_text) : null,
      power: power[code] ?? (fill && c && pw != null ? String(Math.round(pw)) : ''), remark: remark[code] ?? (fill ? defectText(m) : '') };
  });
  // a shut-down run is not running, as on the board (machineStatus, audit P1-6): counted on its own
  const shut = rows.filter((r) => r.shut).length;
  const count = (s: St) => rows.filter((r) => r.st === s && !r.shut).length;
  const cell = 'border border-[#000] px-[1.2mm] align-middle';
  const field = 'w-full bg-transparent outline-none focus:bg-slate-500/10 print:p-0';
  return (
    <main className="mx-auto w-full max-w-[210mm] px-2 pb-6 pt-3">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important; max-width: none !important }
        @page { size: A4 portrait; margin: 8mm } .sheet, .sheet * { color: #000 !important; background: #fff !important; print-color-adjust: exact; -webkit-print-color-adjust: exact }
        .sheet input { border: 0 !important } .sheet { break-inside: avoid } .sheet tr { break-inside: avoid; page-break-inside: avoid } }`}</style>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold text-slate-900">Daily running sheet</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        <button type="button" aria-pressed={fill} onClick={() => setFill(!fill)} className="press h-12 rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">{fill ? 'Clear last-reading values' : 'Fill from last reading'}</button>
        <button onClick={() => { setNow(new Date()); setTimeout(() => void printDoc({ name: `Daily sheet ${now.toISOString().slice(0, 10)}`, w: 210, h: 297, margin: 8, pages: '.sheet' }), 50); }}
          className="h-12 rounded-xl btn-liquid px-5 font-semibold">Print A4</button>
      </div>
      <p className="no-print mb-2 text-sm text-slate-600">Power (W) and Remarks print blank to write by pen, or type them here first. Run hours are counted to the print moment.</p>
      <div className="sheet bg-[#fff] p-1 text-[#000]">
        <div className="mb-[1.5mm] flex items-end justify-between gap-2 border-b-[0.5mm] border-[#000] pb-[1mm]">
          <div><div className="text-[14pt] font-black leading-tight">Pearl CVD · Daily Running Sheet</div>
            <div className="text-[9pt]">{nowText(now)}</div></div>
          <div className="text-right text-[9pt] font-bold">Running {count('Running')} · {shut ? `Shut down ${shut} · ` : ''}Startup/Prep {count('Startup')} · Idle {count('Idle')} · Down {count('Down')}</div>
        </div>
        <table className="w-full table-fixed border-collapse text-[7.6pt] leading-tight">
          <colgroup><col className="w-[9mm]" /><col className="w-[16mm]" /><col className="w-[17mm]" /><col className="w-[7mm]" /><col className="w-[12mm]" /><col className="w-[7mm]" />
            <col className="w-[12mm]" /><col className="w-[10mm]" /><col className="w-[12mm]" /><col className="w-[22mm]" /><col /></colgroup>
          <thead><tr className="text-left text-[7pt] font-bold">{['M/C', 'Status', 'Run Name', 'Cyc #', 'Run Hrs', 'Pcs', 'Start Ct', 'Start Ht', 'Power (W)', 'Moly', 'Remarks / Defects'].map((h) => <th key={h} className={`${cell} py-[0.8mm]`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.code} className="h-[8.1mm]">
              <td className={`${cell} font-black`}>{r.code}</td>
              <td className={cell}><b>{r.shut ? 'Shut down' : r.st}</b>{r.st === 'Running' && r.recipe ? <span className="block truncate text-[6.4pt]">{r.recipe}</span> : null}
                {r.st === 'Down' && r.m?.down_reason ? <span className="block truncate text-[6.4pt]">{r.m.down_reason}</span> : null}</td>
              {/* Run Name and Cycle # in their own columns (owner 21-12-2026), not small text under Status */}
              <td className={`${cell} font-bold`}><span className="line-clamp-2 break-all">{r.st !== 'Down' && r.st !== 'Idle' ? r.run ?? '' : ''}</span></td>
              <td className={`${cell} text-center font-bold tabular-nums`}>{r.st === 'Running' && r.cycleNo ? r.cycleNo : ''}</td>
              <td className={`${cell} font-bold tabular-nums`}>{r.hours != null ? hhmm(r.hours) : ''}</td>
              <td className={`${cell} tabular-nums`}>{r.st === 'Running' && r.pcs ? r.pcs : ''}</td>
              <td className={`${cell} tabular-nums`}>{r.st === 'Running' && r.ct ? r.ct.toFixed(2) : ''}</td>
              <td className={`${cell} tabular-nums`}>{r.st === 'Running' && r.ht != null ? r.ht.toFixed(2) : ''}</td>
              <td className={cell}>{r.st === 'Running' ? <input className={`${field} font-bold tabular-nums`} inputMode="numeric" aria-label={`${r.code} power W`} value={r.power}
                onChange={(e) => setPower((p) => ({ ...p, [r.code]: e.target.value.replace(/[^0-9.]/g, '') }))} /> : ''}</td>
              <td className={`${cell} text-[6.6pt]`}><span className="line-clamp-2">{r.st === 'Running' ? r.moly ?? '' : ''}</span></td>
              <td className={cell}><input className={field} aria-label={`${r.code} remarks`} value={r.remark} onChange={(e) => setRemark((p) => ({ ...p, [r.code]: e.target.value }))} /></td>
            </tr>))}</tbody>
        </table>
        <div className="mt-[1mm] flex justify-between text-[6.5pt]"><span>Run Hrs = active methane at {nowText(now).split(' · ')[1]} {fill ? ' · Power and remarks from the last reading' : ''}</span><span>Checked by: ____________________</span></div>
      </div>
    </main>);
}

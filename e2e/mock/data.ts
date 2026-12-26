// Made-up answers for the whole app, so its screens can be opened without any server (screens.spec.ts). Nothing here is a real batch, piece or person.
/* eslint-disable @typescript-eslint/no-explicit-any -- rows as the server would send them */
import type { Page } from '@playwright/test';

export type MockRole = 'operator' | 'supervisor' | 'admin' | 'owner' | 'laser';
const T0 = Date.now(), H = 3_600_000; const ago = (h: number) => new Date(T0 - h * H).toISOString();
const PERMS = ['floor.checklist', 'floor.end_cycle', 'floor.load_batch', 'floor.machine_status', 'floor.photos', 'floor.reading', 'floor.start_cycle', 'laser.issue', 'laser.receive', 'laser.supervise', 'laser.view', 'machines.view', 'machine.maintenance', 'polish.work', 'stock.boxes', 'stock.view'];
const PEOPLE = ([['operator', 'Test Operator'], ['supervisor', 'Test Incharge'], ['admin', 'Test Admin'], ['owner', 'Test Owner'], ['laser', 'Test Laser']] as const).map(([k, name]) => ({
  id: `p-${k}`, name, role: k === 'owner' ? 'admin' : k, owner: k === 'owner', pin_hash: null, has_pin: true, locked_until: null, shift: null, perms: k === 'laser' ? ['laser.issue', 'laser.receive', 'laser.view'] : PERMS }));
const BOOT = { device: { id: 'dev', label: 'Mock', site_id: 's', mode: 'personal', area: null, person_id: null, roles: [] }, site: { id: 's', code: 'T', name: 'Test' }, people: PEOPLE, server_time: ago(0) };

// ── floor ──
const code = (n: number) => `PE${String(n).padStart(2, '0')}`; const MON = ['DEC', 'NOV', 'OCT'];
const run = (n: number) => `${MON[n % 3]}${String(1 + (n % 4)).padStart(2, '0')}-26`;
const cells = (n: number, h = 1.1) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, cell_no: i + 1, row: 1 + Math.floor(i / 6), col: 1 + (i % 6), piece_type: i % 5 === 4 ? 'seed' : 'block', piece_no: i % 5 === 4 ? `S${20100 + i}` : `B${22000 + i}`, start_weight: 1.2, start_width: 10, start_height: h }));
const batch = (k: number, o: any = {}) => ({ id: `b${k}`, batch_no: `P${1000 + k}`, ident_machine: code(1 + (k % 30)), ident_run: run(k), seed_size: 10, holder_size: 80, recipe: 'R3', status: 'waiting', total_pieces: 24 + (k % 12), total_weight: 210.4 + k, weight_now: 210.4 + k,
  cells: cells(24 + (k % 12)), cycles_done: 2, moly_stacking_text: null, now_heights: null, loaded_at: ago(400), route: null, held_by: null, machine: code(1 + (k % 30)),
  last_cycle: { cycle_no: 2, run_no: run(k), is_final: false, end_at: ago(6 + k), output: 'chocolate', output_weight: 210.4 + k, machine: code(1 + (k % 30)), final_heights: { 1: 3.2, 2: 3.4 }, chocolate: { id: `ch${k}`, chocolate_no: `CH_${1000 + k}`, status: 'available', weight: 210.4 + k, length: 62, width: 60, height: 3.4 } }, ...o });
const st = (stage: string, h: number, batch_id: string | null, o: any = {}) => ({ id: `${stage}${h}`, stage, result: 'done', data: {}, at: ago(h), by: 'Test Operator', batch_id, ...o });
const lt = (phase: string, result: string, h: number, batch_id: string | null) => ({ id: `lt${h}`, phase, result, start_torr: 0.0021, laps: [62, 64, 65], at: ago(h), by: 'Test Incharge', batch_id });
const machine = (n: number, o: any = {}): any => ({ id: `m${n}`, code: code(n), site_id: 's', capacity_kw: 12, area: null, area_sort: null, state: 'operational', since: ago(50 + n), down_reason: null, checklist_run_id: null, checklist_done: [], checklist_complete: null, checklist_signed: [],
  batch: batch(100 + n, { ident_machine: code(n) }), runs_this_month: 1, prep: null, handover: null, maintenance: null, cycle: { id: `cy${n}`, cycle_no: 3, run_no: run(100 + n), start_at: ago(50 + n), input_type: 'chocolate', start_heights: null, weight_entering: 230.5, segments: [], stages: [], leak_tests: [] },
  last_reading: { id: `r${n}`, taken_at: ago(n % 7), record_type: 'hourly', temp: 905, power: 3400, ref_power: 40 }, ...o });
const free = { batch: null, cycle: null, last_reading: null };
const SPECIAL: Record<number, any> = {
  3: { ...free, state: 'available', since: ago(3), checklist_signed: [{ step_no: 2, at: ago(3), by: 'Test Operator' }] },
  5: { ...free, state: 'cleaning', since: ago(1), checklist_done: [1, 2], checklist_signed: [{ step_no: 2, at: ago(0.4), by: 'Test Operator' }] },
  7: { cycle: { id: 'cy7', cycle_no: 3, run_no: run(107), start_at: ago(260), input_type: 'chocolate', start_heights: null, weight_entering: 230.5, segments: [], shutdown_at: ago(5), shutdown_reason_id: 'rs1', shutdown_note: null, stages: [st('chamber_open', 1, 'b107')], leak_tests: [lt('post', 'pass', 3, 'b107')] } },
  12: { ...free, state: 'available', since: ago(5), checklist_signed: [{ step_no: 2, at: ago(5), by: 'Test Operator' }], prep: { stages: [st('chamber_load', 4, 'b12'), st('condition_check', 3, 'b12', { result: 'pass' })], leak_tests: [lt('pre', 'pass', 0.6, 'b12')] } },
  14: { batch: null, cycle: null, state: 'down', since: ago(30), down_reason: 'Vacuum issue', maintenance: { id: 'mt1', mt_no: 'MT-9', started_at: ago(30), reason: 'Vacuum issue', note: null, blocker: 'Waiting for a pump', expected_at: ago(-20), last: null } },
  20: { ...free, state: 'prep_needed', since: ago(8) } };
const lasered = { after_cycle: 2, at: 'lab', steps: [{ dept: 'laser', what: 'Separate', out_at: ago(40), back_at: ago(9), mode: 'separate' }], polish_job: null };
const FLOOR = { server_time: ago(0), machines: Array.from({ length: 30 }, (_, i) => machine(i + 1, SPECIAL[i + 1])),
  batches: [batch(12, { ident_machine: 'PE12', ident_run: 'DEC04-26' }), ...[1, 2, 3, 4, 5].map((k) => batch(k)), batch(6, { cycles_done: 0, last_cycle: null }), batch(7, { cycles_done: 0, last_cycle: null }), batch(8, { route: lasered, last_cycle: { ...batch(8).last_cycle, output: 'pieces', chocolate: null } }), batch(14, { route: lasered, last_cycle: { ...batch(14).last_cycle, output: 'pieces', chocolate: null } }), batch(9, { route: lasered }),
    batch(10, { route: { ...lasered, at: 'laser', steps: [{ dept: 'laser', what: 'Facing', out_at: ago(30), back_at: null }] } }), batch(11, { route: { ...lasered, at: 'polish', steps: [{ dept: 'polish', what: 'Growth side', out_at: ago(12), back_at: null }] } }),
    batch(13, { last_cycle: { ...batch(13).last_cycle, end_at: ago(24 * 60) } })],
  final_requests: [], recipes: [{ id: 'rc', name: 'R3' }], reasons: [{ id: 'rs1', name: 'Height reached', code: null, uses: 5 }], colors: [], stress: [], molies: [],
  checklist_steps: ['Vent and open', 'Wipe the chamber', 'Clean the window', 'O-ring check', 'Close and pump down', 'Condition check'].map((title, i) => ({ step_no: i + 1, title })) };

// ── boxes and packets ──
const choc = (k: number, m: number, o: any = {}) => ({ id: `ch${k}`, no: `CH_${1000 + k}`, code: null, weight: 180.25 + k, pcs: 24 + (k % 9), height: 3.1 + (k % 7) / 10, color: null, run: run(m), machine: code(m), ended: ago(20 + k), ...o });
const block = (k: number, m: number, o: any = {}) => ({ id: `bl${k}`, type: 'block', cell: 1 + (k % 30), no: `B${22400 + k}`, code: null, weight: 1.35 + (k % 5) / 10, pcs: 1, height: 1.2 + (k % 6) / 10, length: 10.1, width: 9.8, color: k % 3 ? 'WHITE' : 'BROWN', status: 'available', run: run(m), machine: code(m), ended: ago(90), hold: null, ...o });
const seed = (k: number) => ({ id: `sd${k}`, type: 'seed', no: `S${20100 + k}`, code: null, weight: 0.21, pcs: 1, height: 0.5, length: 10, width: 10, color: null, run: null, machine: null, ended: null, hold: null });
const box = (box_no: string, o: any = {}) => ({ id: box_no, box_no, name: null, location: 'Lab Office', note: null, purpose: 'any', auto_fill: false, in_box_id: null, in_box_no: null, created_at: ago(500), items: [], seeds: [], ...o });
const pkt = (n: number, inBox: string | null, items: any[], o: any = {}) => box(`PKT-${n}`, { purpose: 'packet', in_box_id: inBox, in_box_no: inBox, items, ...o });
const many = (from: number, n: number, m: number, o: any = {}) => Array.from({ length: n }, (_, i) => block(from + i, m, o));
const BOXES = [box('BOX-1', { name: 'Hold for laser', purpose: 'laser', auto_fill: true, items: [choc(62, 24), choc(4, 4, { final: true }), choc(90, 3), choc(33, 17), choc(71, 9)] }), box('BOX-2', { name: 'Laser box', purpose: 'laser', items: [choc(15, 11), choc(18, 6)] }),
  box('BOX-3', { name: 'Rejection' }), box('BOX-4', { name: 'OK' }), pkt(2, 'BOX-1', many(1, 6, 4)), pkt(7, 'BOX-1', many(10, 9, 21)), pkt(9, 'BOX-2', many(20, 4, 8)),
  pkt(21, 'BOX-3', many(30, 7, 27, { hold: 'REJECT' }), { name: 'REJECT · PE27', seeds: [seed(17), seed(18)] }), pkt(22, 'BOX-3', many(40, 3, 5, { hold: 'REJECT' }), { name: 'REJECT · PE05' }), pkt(25, 'BOX-3', many(50, 12, 12, { hold: 'REJECT', length: 20.1, width: 19.9 }), { name: 'REJECT · PE12' }),
  pkt(30, 'BOX-4', many(70, 8, 2, { hold: 'OK' }), { name: 'OK · PE02' }), pkt(31, 'BOX-4', many(80, 5, 29, { hold: 'OK' }), { name: 'OK · PE29' }), pkt(43, 'BOX-4', [], { name: 'OK seeds', seeds: Array.from({ length: 28 }, (_, i) => ({ ...seed(300 + i), hold: 'OK', run: run(12), machine: code(12) })), note: 'Harvested, two with a small chip on one corner' }), pkt(40, null, many(90, 4, 13)), pkt(41, null, []), pkt(42, null, [])];

// "To put in box" (0177): two new chocolates, a separate-pieces Result, a REJECT packet, held OK pieces without a packet, held seeds nobody has marked
const wait = (kind: string, id: string, no: string, m: number, pcs: number, ct: number, o: any = {}) => ({ key: `${kind}:${id}`, kind, id, no, batch_id: null, batch_no: null, cycle_id: null, machine: code(m), run: run(m), pcs, ct, hold: null, at: ago(2), box_id: null, packet_id: null, packet_no: null, to_box: 'BOX-1', cells: null, blocks: null, seeds: null, ...o });
const WAITING = { boxes: BOXES.filter((b) => b.purpose !== 'packet').map((b) => ({ id: b.id, box_no: b.box_no, name: b.name, purpose: b.purpose })),
  lots: [wait('chocolate', 'ch62', 'CH_1062', 24, 30, 242.25, { box_id: 'BOX-1', cycle_id: 'cy62' }), wait('chocolate', 'ch101', 'CH_1101', 16, 25, 281.25, { cycle_id: 'cy101' }), wait('pieces', 'cy8', 'P1008', 9, 28, 118.4, { cycle_id: 'cy8' }),
    wait('packet', 'PKT-22', 'PKT-22', 5, 3, 4.35, { hold: 'REJECT', packet_id: 'PKT-22', packet_no: 'PKT-22', to_box: 'BOX-3' }), wait('held', 'b8', 'P1008', 9, 2, 8.1, { hold: 'OK', to_box: 'BOX-4', cells: ['c1', 'c2'], blocks: ['bl1', 'bl2'] }), wait('held', 'b9', 'P1009', 10, 6, 1.2, { hold: '?', to_box: null, cells: ['c3'], seeds: ['sd3'] })] };
const SLIP = { cycle_id: 'cy62', cycle: 2, kind: 'chocolate', no: 'CH_1062', machine: 'PE24', first_machine: null, run: run(24), trial: false, sd: ago(3), start: ago(200), hours: 197, rate: 9.8, height: 3.2, pcs: 30, ct: 242.25, plan: [], remark: null, sr_target_um: null, issued: false, seed: null };
/** separate pieces at the end of a cycle, and the longest values a slip can have */
const SLIPS: Record<string, any> = { cy62: { ...SLIP, plan: ['Separate', 'Side DLC', 'Seed Remove'], sr_target_um: 500, seed: { mm: 0.7, um: 700 }, remark: 'Handle the corner piece with care' }, cy8: { ...SLIP, cycle_id: 'cy8', kind: 'packet', no: 'P1008', machine: 'PE09', run: run(8), pcs: 28, ct: 118.4, height: 1.42, plan: ['Side DLC', 'Same Ht Facing'] },
  long: { ...SLIP, cycle_id: 'long', no: 'CH_11012', machine: 'PE25', first_machine: 'PE26', run: 'TR01-26', cycle: 12, trial: true, hours: 1197.75, rate: 12.4, height: 13.62, pcs: 144, ct: 1242.25, plan: ['Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove'], sr_target_um: 1125, seed: { mm: 1.125, um: 1125 }, remark: 'Two pieces with a crack near the edge, do not face below 3.20 mm, keep the seed of piece 14 and call the shift incharge before the last pass of this chocolate' } };
SLIPS.longpieces = { ...SLIPS.long, cycle_id: 'longpieces', kind: 'packet', no: 'P10812' };
const FIND = { blocks: [], seeds: [{ id: 'sd40', no: 'S20140', code: null, weight: 0.21, height: 0.5, length: 10, width: 10, status: 'available', in_lab: true, hold: null, box_no: null, run: null }], missing: [] };

// ── laser and polish ──
const chocRow = (k: number, m: number, box_no: string | null, h = 20 + k) => [`ch${k}`, `CH_${1000 + k}`, null, 180.25 + k, 62, 60, 3.1 + (k % 7) / 10, false, `P${1000 + k}`, null, ago(h), code(m), box_no, false, run(m)];
const job = (k: number, m: number, h: number, o: any = {}) => ({ id: `lj${k}`, job_no: `LJ/26-${k}`, operation: 'pkt', status: 'issued', issued_at: ago(h), to: 'Test Laser', outside: false, challan_no: null, input_weight: 190 + k, processes: ['Separate', 'Facing'],
  inputs: [{ id: `li${k}`, piece_type: 'chocolate', piece_id: `lch${k}`, piece_no: `CH_${1200 + k}`, code: null, status: 'pending', weight: 190 + k, length: 62, width: 60, height: 3.6, has_seed: true, seed: null, batch_no: `P${1200 + k}`, cells: cells(26).map((c) => ({ ...c, width: 10, height: 3.2 + c.cell_no / 100 })), machine: code(m), run: run(m) }], ...o });
const LASER = { server_time: ago(0), pending: [job(1, 9, 5), job(2, 14, 30, { processes: ['Separate', 'Seed Remove'], sr_target_um: 500, notes: 'H.T. OK, keep the corner piece aside' }), job(3, 27, 2), job(4, 2, 1), job(5, 18, 9, { inputs: many(200, 5, 18).map((b) => ({ ...b, id: `i${b.id}`, piece_type: 'block', piece_id: b.id, piece_no: b.no, status: 'pending', has_seed: false, seed: null, batch_no: 'P1218', cells: null })) })],
  operators: [{ id: 'p-laser', name: 'Test Laser' }], parties: [], locations: [], alert_hours: 24, bands: [], colors: [], stress: [], machines: [{ id: 'L3', code: 'L03', name: 'Gravitas', status: 'active' }], vault: {}, vault_admins: [], accepted: { lj1: { by: 'Test Laser', at: ago(4) }, lj2: { by: 'Test Laser Night', at: ago(28) }, lj5: { by: 'Test Laser', at: ago(8) } }, job_machines: { lj1: [{ id: 'L3', code: 'L03', name: 'Gravitas' }] },
  chocolates: [chocRow(15, 11, 'BOX-2'), chocRow(18, 6, 'BOX-2'), chocRow(62, 24, 'BOX-1'), chocRow(4, 4, 'BOX-1'), chocRow(90, 3, 'BOX-1'), chocRow(33, 17, 'BOX-1'), chocRow(71, 9, 'BOX-1'), chocRow(101, 16, null, 7), chocRow(102, 22, null, 30)] };
const pj = (k: number, m: number, h: number, o: any = {}) => ({ id: `pj${k}`, job_no: `PJ/26-${k}`, batch_id: null, batch_no: `P${1300 + k}`, after_cycle: 2, side: 'growth', sides_text: 'Growth side', status: 'issued', issued_at: ago(h), received_at: null, to: 'Test Polish', by: 'Test Incharge', notes: null, weight_in: 88.4, weight_out: null, names: [{ machine: code(m), run: run(m) }],
  pieces: Array.from({ length: 18 }, (_, i) => ({ cell_no: i + 1, type: 'block', piece_id: `pp${k}-${i}`, no: `B${23000 + k * 30 + i}`, code: null, side: 'growth', before: 3.1 + i / 50, after: null, weight: 4.9, held: false, reason: null })), ...o });
const loosePj = (k: number, type: string, n: number) => Array.from({ length: n }, (_, i) => ({ cell_no: i + 1, type, piece_id: `lp${k}-${type}${i}`, no: `${type === 'seed' ? 'S' : 'B'}${40000 + k * 30 + i}`, code: null, side: 'growth', before: type === 'seed' ? 0.5 : 3.1, after: null, weight: 0.3, held: false, reason: null }));
const POLISH = { server_time: ago(0), open: [pj(1, 9, 6), pj(2, 21, 40), pj(3, 4, 1), pj(6, 12, 3, { batch_no: null, pieces: loosePj(6, 'seed', 12) }), pj(7, 27, 4, { batch_no: null, pieces: [...loosePj(7, 'block', 7), ...loosePj(7, 'seed', 2)] })], recent: [pj(4, 13, 90, { status: 'received', received_at: ago(20), weight_out: 86.2 }), pj(5, 28, 100, { status: 'received', received_at: ago(30), weight_out: 84.1 })],
  ghantis: [], acid_pending: [{ id: 'pj4', job_no: 'PJ/26-4', batch_id: null, received_at: ago(20), notes: null, pieces: 18 }, { id: 'pj5', job_no: 'PJ/26-5', batch_id: null, received_at: ago(30), notes: null, pieces: 18 }], extra: { pj1: { ghanti: 'G4', acid: null, laser_output: false }, pj4: { ghanti: 'G2', acid: 'pending', laser_output: false }, pj5: { ghanti: 'G1', acid: 'pending', laser_output: false } } };
// the first polish job is a packet that went whole (0177: PACKET at polish too)
const PACKED = Object.fromEntries(POLISH.open[0].pieces.map((x: any, i: number) => [x.no, { kind: 'block', no: x.no, machine: code(9), run: run(9), cell: i + 1, status: 'at_polish', pk: { no: 'PKT-51', in: false, n: 18 } }]));
// seeds of a packet, and blocks + seeds of two packets
POLISH.open.filter((j) => !j.batch_no).forEach((j) => j.pieces.forEach((x: any, i: number) => { const two = j.id === 'pj7'; const pk = !two ? { no: 'PKT-43', in: false, n: 12 } : x.type === 'block' ? { no: 'PKT-21', in: false, n: 7 } : { no: 'PKT-22', in: false, n: 2 }; PACKED[x.no] = { kind: x.type, no: x.no, machine: j.names[0].machine, run: j.names[0].run, cell: i + 1, status: 'at_polish', pk } as any; }));
for (const [no, m] of [['PKT-51', 9], ['PKT-43', 12], ['PKT-21', 27], ['PKT-22', 27]] as const) PACKED[no] = { kind: 'packet', no, machine: code(m), run: run(m), cycle: 2 } as any;
const hand = (id: string, kind: string, ref_no: string) => ({ id, kind, ref_no, sent_at: ago(1), from: 'Test Incharge', to: kind === 'laser' ? 'Test Laser' : 'Test Polish', to_id: 'x', mine: false, what: 'Separate', pieces: null, count: 1, total_ct: 190, status: 'pending_receipt' });
const HANDS = { me: null, people: [], pending: [hand('lj3', 'laser', 'LJ/26-3'), hand('lj4', 'laser', 'LJ/26-4'), hand('pj3', 'polish', 'PJ/26-3'), { ...hand('hp6', 'polish', 'PJ/26-9'), to_me: true, mine: true, what: 'Growth side', count: 12, total_ct: 3.6, pieces: POLISH.open[3].pieces.map((x: any) => ({ no: x.no, type: 'seed', weight: 0.3, height: 0.5, length: 10, width: 10 })) }]   /* its id is the job's */ };

// ── the run on PE09 and the finished runs ──
const reading = (i: number, o: any) => ({ id: `rd${i}`, cycle_id: 'cy9', taken_at: ago(56 - i * 4), record_type: 'hourly', temp: 903 + (i % 4), power: 3400, ref_power: 40, chamber_set: 145, plenum_set: 140, h2: 400, ch4: 30, n2: 0, o2: 1, ar: 0, moly_temp: 610, m_torr: 145, remark: null, observation: null, plan: null, created_by: 'p-operator', ...o });
const READINGS = [{}, {}, { power: 3450 }, { power: 3450 }, { power: 3450, ch4: 36 }, { power: 3450, ch4: 36, remark: '2 pcs dots' }, { power: 3500, ch4: 36 }, { power: 3500, ch4: 36, n2: 2 }, { power: 3520, ch4: 36, n2: 2 }, { power: 3520, ch4: 36, n2: 2 }, { power: 3520, ch4: 37, n2: 2 }, { power: 3520, ch4: 37, n2: 2, remark: '1 pcs crack' }, { power: 3520, ch4: 37, n2: 2 }].map((o, i) => reading(i, o));
const past = (n: number, k: number, rate: number, h = 160) => ({ id: `old${n}-${k}`, machine_id: `m${n}`, batch_id: `b${k}`, cycle_no: 2, run_no: run(k), status: 'completed', start_at: ago(200 * k + h), end_at: ago(200 * k), run_hours: h, avg_growth_rate: rate, net_weight: 40 + k, weight_entering: 180, output_weight: 220 + k, net_height: 1.2, started_by_name: 'Test Operator', deleted_at: null });
const RUNNING = { id: 'cy9', machine_id: 'm9', batch_id: 'b109', cycle_no: 3, run_no: run(109), kodllin_job_no: null, status: 'running', start_at: ago(59), end_at: null, run_hours: null, avg_growth_rate: null, started_by_name: 'Test Operator', weight_entering: 230.5 };
const FINISHED = [9, 12, 7, 4].flatMap((n) => [past(n, 1, 9 + n / 10), past(n, 2, 10 + n / 10), past(n, 3, 26)]);

// ── maintenance: one machine down, one back in work, a repair out; a day's report longer than one page ──
const LOG = (i: number, machine: string, work: string, o: any = {}) => ({ id: `wl${machine}${i}`, machine_id: `m${Number(machine.slice(2))}`, machine, maintenance_id: machine === 'PE14' ? 'mt1' : `mt-${machine}`, at: ago(1 + i), by: 'Test Incharge', work, blocker: null, expected_at: null, photos: [], ...o });
const MPARTS = [{ id: 'mp1', machine_id: 'm14', machine: 'PE14', maintenance_id: 'mt1', kind: 'replaced', part_name: 'Vacuum pump', old_serial: 'VP-1180', new_serial: 'VP-2214', note: null, at: ago(2), by: 'Test Incharge', source: 'spare', other_machine: null, old_to: 'removed' }];
const MBOARD = { days: 30, machines: Array.from({ length: 30 }, (_, i) => ({ id: `m${i + 1}`, code: code(i + 1), state: i === 13 || i === 6 ? 'down' : 'operational', since: ago(30), down_reason: null, hours: i === 13 ? 30 : i === 2 ? 6 : 0, times: i === 13 || i === 2 ? 1 : 0 })),
  events: [{ id: 'mt1', mt_no: 'MT-9', machine_id: 'm14', machine: 'PE14', reason_code: 'vacuum', reason_label: 'Vacuum issue', reason: 'Base pressure not coming down', open: true, started_at: ago(30), ended_at: null, end_note: null, hours: 30, started_by: 'Test Operator', ended_by: null, blocker: 'Waiting for a pump', expected_at: ago(-20) },
    { id: 'mt2', mt_no: 'MT-10', machine_id: 'm7', machine: 'PE07', reason_code: 'magnetron', reason_label: 'Magnetron', reason: null, open: true, started_at: ago(9), ended_at: null, end_note: null, hours: 9, started_by: 'Test Operator', ended_by: null, blocker: null, expected_at: null }],
  parts: MPARTS, repairs: [], logs: [LOG(0, 'PE14', 'Pump opened, seal changed, leak test started')], missing: [], next_challan: 148, parties: [{ id: 'pt1', name: 'Test Repairs', kind: 'repair' }] };
const MREPORT = { day: '2026-12-24', site: { name: 'Test floor', company: 'Test Company' }, out: 2, parts: MPARTS,
  machines: ['PE14', 'PE07', 'PE03', 'PE19', 'PE22', 'PE28'].map((c, k) => ({ code: c, mt_no: `MT-${9 + k}`, reason: ['Vacuum issue', 'Magnetron', 'Cooling water', 'Power supply', 'Leak', 'Service'][k], note: k % 2 ? null : 'Found in the morning round, base pressure not coming down below 0.02 Torr', started_at: ago(40 + k), started_by: 'Test Operator', ended_at: k > 2 ? ago(3) : null, ended_by: k > 2 ? 'Test Incharge' : null, end_note: k > 2 ? 'Leak test ok, back to prep' : null, hours_day: 24 - k, hours_all: 40 + k, blocker: k ? null : 'Waiting for a pump', expected_at: k ? null : ago(-20),
    logs: Array.from({ length: k === 1 ? 5 : 3 + (k % 2) }, (_, i) => LOG(i, c, ['Opened the chamber, cleaned the flange and changed the O-ring; checked every joint with helium and wrote the numbers down', 'Leak test started', 'Pump oil changed', 'Water flow measured at the magnetron and at the stage: both in range', 'Closed, pumped down'][i])) })),
  repairs: [{ repair_no: 'RP/0021', what: 'sent', party: 'Test Repairs', machine: 'PE14', at: ago(4), cost: null, challan_no: 147, lines: [{ id: 'rl1', part_name: 'Vacuum pump', serial: 'VP-1180', qty: 1, problem: 'seal leaking', back_serial: null, back_ok: null }] }] };

const RESULT = { batch_no: 'P1062', machine: 'PE24', ident_run: run(24), total_pieces: 26, moly_stacking_text: '4MM Flat 80Ø', moly_dia: 80, moly_height: 4, seed_size: 10, seed_make: 'Test make', recipe: 'R3', layout_version: 1, cells: cells(26),
  cycles: [1, 2].map((k) => ({ cycle_id: `rc${k}`, cycle_no: k, status: 'completed', start_at: ago(400 - k * 150), end_at: ago(240 - k * 110), started_by: 'Test Operator', ended_by: 'Test Incharge', initial_wt: 90 * k, final_wt: 90 * k + 62.4, avg_initial_hg: k === 1 ? 0.5 : 1.84, avg_final_hg: k === 1 ? 1.84 : 3.6, avg_growth_hg: k === 1 ? 1.34 : 1.76, run_hours: 160.5, growth_rate: 10.97, chocolate_no: 'CH_1062', end_reason: 'Height reached', run_pcs: 26,
    heights: Object.fromEntries(cells(26).map((c, i) => [c.id, [1.84, (k === 1 ? 1.7 : 3.42) + (i % 9) * 0.045]])) })) };
const RPC: Record<string, any> = { device_bootstrap: BOOT, floor_snapshot: FLOOR, floor_pieces: { seeds: [], blocks: [], finished: [] }, box_board: BOXES, box_waiting: WAITING, packet_slip: (a: any) => SLIPS[a.p_cycle] ?? SLIP, packet_find: FIND, pe_lookup: [], laser_snapshot: LASER, polish_board: POLISH, my_handovers: HANDS, trial_batch_ids: [], piece_codes: PACKED, packet_codes: Object.fromEntries(BOXES.filter((b) => b.purpose === 'packet' && b.items.length).map((b) => [b.id, { box_no: b.box_no, split_seq: 0, name: b.name, machine: b.items[0].machine, run: b.items[0].run, cycle: 2, trial: false, chocolate: null }])), piece_thumbs: {}, result_thumbs: {}, plot_photos: [],
  leak_history: [], heat_status: { rounds: [] }, cycle_feed: { stages: [], leaks: [], segments: [], overrides: [] }, run_pages: { who: {}, reasons: {}, machines: [] }, batch_result: RESULT, seed_starts: (a: any) => ((a.p_ids ?? []).includes('b10') ? { b10: { mm: 0.7, um: 700 } } : {}), open_job: (a: any) => (a.p_id === 'b10' ? { dept: 'laser', id: 'lj1', job_no: 'LJ/0123', issued_at: ago(30), by: 'Test Incharge', to: 'Test Laser', processes: ['Separate', 'Seed Remove'], sr_target_um: 500, notes: 'H.T. OK, keep the corner piece aside', machines: [{ code: 'L03', name: 'Gravitas' }, { code: 'L07', name: 'L07' }], pcs: 1, ct: 220.4, accepted: { by: 'Test Laser', at: ago(29) } } : null), maintenance_board: MBOARD, maintenance_report: MREPORT, machine_parts_list: [] };
function table(name: string, q: URLSearchParams): any[] {
  const eq = (k: string) => q.get(k)?.replace(/^eq\./, '');
  if (name === 'cycles') { const all = [...(eq('status') === 'completed' ? [] : [RUNNING]), ...FINISHED]; const m = eq('machine_id'); return all.filter((c) => !m || c.machine_id === m); }
  if (name === 'readings') return eq('cycle_id') === 'cy9' ? READINGS : [];
  if (name === 'batches') { const id = eq('id'); return [...FLOOR.batches, ...FLOOR.machines.map((m) => m.batch).filter(Boolean)].filter((b: any) => !id || b.id === id); }
  return [];
}
/** every request to a database, sign-in or photo server gets a made-up answer; anything else outside the app is refused, so nothing real is ever reached */
export async function mockServer(page: Page, base: string) {
  const own = new URL(base).origin;
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url()); const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    const rest = u.pathname.split('/rest/v1/')[1];
    if (rest?.startsWith('rpc/')) { const r = RPC[rest.slice(4)]; return json((typeof r === 'function' ? r(route.request().postDataJSON() ?? {}) : r) ?? null); }
    if (rest) return json(table(rest, u.searchParams));
    if (u.pathname.includes('/auth/v1/')) return json({});
    if (u.origin === own && u.pathname.startsWith('/api/') && u.pathname !== '/api/version') return json({});
    return u.origin === own || u.protocol === 'data:' || u.protocol === 'blob:' ? route.continue() : route.abort();
  });
}
/** opens the app as this person, in this theme */
export async function openAs(page: Page, role: MockRole, theme: 'light' | 'dark', path: string) {
  const p = PEOPLE.find((x) => x.id === `p-${role}`)!;
  await page.addInitScript(([t, exp]) => { localStorage.setItem('pearl-theme', t); localStorage.setItem('pearl-device-auth', JSON.stringify({ access_token: 'mock', refresh_token: 'mock', token_type: 'bearer', expires_in: 360000, expires_at: Number(exp), user: { id: 'u', aud: 'authenticated' } })); }, [theme, String(Math.round(T0 / 1000) + 360_000)] as const);
  await page.goto('/setup');
  await page.evaluate(([boot, person]) => new Promise<void>((res, rej) => {
    const go = (left: number) => { const r = indexedDB.open('pearl-cvd'); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('kv')) { db.close(); if (!left) return rej(new Error('no store')); setTimeout(() => go(left - 1), 100); return; }
        const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put({ key: 'boot', value: boot }); t.objectStore('kv').put({ key: 'person_session', value: person }); t.oncomplete = () => { db.close(); res(); }; }; };
    setTimeout(() => go(40), 300);
  }), [BOOT, { id: 'ps', personId: p.id, name: p.name, role: p.role, offline: false, deviceId: 'dev', expiresAt: new Date(T0 + 12 * H).toISOString() }] as const);
  await page.goto(path);
}

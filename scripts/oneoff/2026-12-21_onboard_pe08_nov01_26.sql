-- 21-12-2026 one-off (owner): onboard PE08/P00344 · NOV01-26 (Kodllin batch 353, growing job 1620 = PMI/1604) on PE08.
--   C3 = completed Kodllin cycle PMI/1604 (69 pcs, 106.470 ct, avg H 1.30).
--   C4 = 21-12 run, started 04:45 IST, shut down 08:20 IST (03:35 h < 40 h) → left in the app's own shut-down state
--        (cycle running + shutdown_at; methane segment closed as 'shutdown') so operators tap "Resume same cycle (no Result)".
--   54 active pcs + 15 held at C4 (held_at_cycle 4, blocks stay in_batch: not boxed yet, as the app does at Start).
-- Mirrors floor_cycle_start_core + cycle_shutdown writes. Does NOT call cycle_reopen, does NOT touch P1065 / C1081 / LJ/0025 /
-- PE08/P00313 / P1121 / P1114 or any other batch. Block codes follow the Kodllin lot convention (PE08/P00344/B1..B69) with a
-- self-decoding barcode/short code from next_number('barcode_block') (3xxxxxxxxx → Bxxxxx).
-- Per-piece weights are unknown: blocks.weight / batch_cells.start_weight stay NULL (nullable); 95.965 ct is on cycle + batch.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  m_id   uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02';                         -- PE08
  site   uuid := (select site_id from machines where id = 'a332d33f-c21c-47f4-ae21-905769d6db02');
  gopal  uuid := (select id from people where name = 'Gopal' and active and deleted_at is null);
  deena  uuid := (select id from people where name = 'Deenanath (Admin)' and active and deleted_at is null);
  reason uuid := (select id from closure_reasons where name = 'Check Lot Condition' and active and deleted_at is null);
  white  uuid := (select id from colors where code = 'WHITE');
  t2     uuid := (select id from stress_types where code = 'T2');
  b_id   uuid := gen_random_uuid();
  c3_id  uuid := gen_random_uuid();
  c4_id  uuid := gen_random_uuid();
  c4_start timestamptz := '2026-12-21 04:45:00+05:30';
  c4_shut  timestamptz := '2026-12-21 08:20:00+05:30';
  h numeric[] := array[
    1.64,1.64,1.64,1.64,                           -- row 1 (L) cols 3..6
    1.64,1.57,1.56,1.56,1.57,1.64,                 -- row 2 cols 2..7
    1.64,1.56,1.56,1.51,1.51,1.51,1.64,            -- row 3 cols 2..8
    1.64,1.56,1.51,1.47,1.47,1.47,1.51,1.64,       -- row 4 cols 1..8
    1.64,1.56,1.56,1.47,1.47,1.47,1.51,1.64,       -- row 5 cols 1..8
    1.64,1.56,1.56,1.47,1.51,1.51,1.57,1.64,       -- row 6 cols 1..8
    1.64,1.57,1.56,1.56,1.56,1.57,1.64,            -- row 7 cols 2..8
    1.64,1.64,1.57,1.57,1.64,1.64];                -- row 8 (F) cols 2..7
  r0 int[] := array[1,2,3,4,5,6,7,8];  c0 int[] := array[3,2,2,1,1,1,2,2];  ln int[] := array[4,6,7,8,8,8,7,6];
  i int; k int; n int := 0; bn bigint; blk uuid;
begin
  -- guards
  if exists (select 1 from batches where batch_no = 'PE08/P00344' or kodllin_id = 353) then raise exception 'PE08/P00344 already exists'; end if;
  if exists (select 1 from cycles where machine_id = m_id and status = 'running' and deleted_at is null) then raise exception 'PE08 has a running cycle'; end if;
  if (select state from machine_state where machine_id = m_id) <> 'prep_needed' then raise exception 'PE08 is not idle (prep_needed)'; end if;
  if gopal is null or deena is null or reason is null or white is null or t2 is null then raise exception 'lookup missing'; end if;
  if array_length(h, 1) <> 54 or (select sum(x) from unnest(h) x) <> 84.88 then raise exception 'C4 heights: need 54 summing to 84.88'; end if;

  -- 1. batch
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, no_of_moly, moly_stacking_text, notes,
                      total_pieces, total_weight, loaded_at, status, kodllin_id, kodllin_batch_code, seed_make, ident_machine_id, ident_run)
  values (b_id, 'PE08/P00344', m_id, site, 'batch', 10, 90, 2, '4mm Flat 90Ø / 4.0*0.5(52) 70Ø',
          'Double slicing (1/2) of 41 blocks from PE08/P00313 (Kodllin 317; C1 PMI/1439 + C2 PMI/1483, CH_496) -> 82 pcs -> 13 Pc Hold -> 69 pcs loaded in C3 (PE08/P00344, Kodllin 353, PMI/1604) -> 15 Pc Hold -> 54 pcs loaded in C4. '
          || 'Seed make MSU (max 8.42 mm / min 7.22 mm). Recipe P-1. C3 moly: 4mm Flat 90Ø / 4.0*0.5(58) 70Ø · C4 moly: 4mm Flat 90Ø / 4.0*0.5(52) 70Ø. '
          || 'CUTOVER_BACKLOG 21-12-2026: C3 end weight/total hours, post-C3 laser/polish history, and per-piece weights for C4 missing from Kodllin import; 15 pcs held before C4 (unweighed, not yet boxed).',
          54, 95.965, '2026-12-07 07:53:00+05:30', 'growing', 353, 'PE08/P00344', 'MSU', m_id, 'NOV01-26');

  -- 2. blocks + cells: 54 active on the C4 grid (cells 1..54), 15 held at C4 (cells 55..69, parked at rows 9-10 outside the grid)
  perform set_config('app.importing', 'on', true);
  perform set_config('app.event_note', 'CUTOVER_BACKLOG 21-12-2026: PE08/P00344 NOV01-26 onboarded (Kodllin 353)', true);
  perform app_event('loaded');
  for i in 1..8 loop
    for k in 1..ln[i] loop
      n := n + 1; bn := next_number('barcode_block'); blk := gen_random_uuid();
      insert into blocks(id, block_no, barcode, site_id, color_id, stress_id, size_band_id, height, grow_count, status)
      values (blk, 'PE08/P00344/B' || n, '3' || lpad(bn::text, 9, '0'), site, white, t2, band_for_height(h[n]), h[n], 3, 'in_batch');
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, added_at_cycle)
      values (b_id, n, r0[i], c0[i] + k - 1, 'block', blk, h[n], 3);
    end loop;
  end loop;
  for n in 55..69 loop
    bn := next_number('barcode_block'); blk := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, color_id, stress_id, grow_count, status)
    values (blk, 'PE08/P00344/B' || n, '3' || lpad(bn::text, 9, '0'), site, white, t2, 3, 'in_batch');
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, added_at_cycle, held_at_cycle, hold_reason)
    values (b_id, n, case when n <= 62 then 9 else 10 end, case when n <= 62 then n - 54 else n - 62 end, 'block', blk, 3, 4,
            '15 Pc Hold (21-12 C4 Main Sheet) - CUTOVER_BACKLOG');
  end loop;
  perform app_event(null);
  perform set_config('app.event_note', '', true);
  perform set_config('app.importing', 'off', true);

  -- 3. C3: completed Kodllin cycle PMI/1604 (output separate pieces → C4 input is the batch)
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at,
                     status, output_type, weight_entering, avg_batch_height, kodllin_job_no, start_remark, end_remark, started_by_name)
  values (c3_id, b_id, m_id, site, 3, 'NOV01-26', 'batch', '2026-12-07 07:53:00+05:30', '2026-12-08 14:06:25+05:30',
          '2026-12-12 11:05:10+05:30', '2026-12-12 11:05:10+05:30', 'completed', 'pieces', 106.470, 1.30, 'PMI/1604',
          'Kodllin PMI/1604 (job 1620, Create Date 08-12-26) · 69 pcs · 106.470 ct · avg H 1.30 · recipe P-1 · moly 4mm Flat 90Ø / 4.0*0.5(58) 70Ø · Seed make MSU (8.42 max / 7.22 min) · H2 500 sccm · Down time: 02 time vacuum issue · 13 Pc Hold from 82 double-sliced pcs · Approvals: Window/Chamber/Moly Raj, Layout/Check/Leak/Start Sd., Put Layout Raj/Sd.',
          'CUTOVER_BACKLOG: C3 final end weight & total hours missing (sheet page 1 logged up to 39:33 hrs on 08-12 11:34 PM); end time = Kodllin job last update 12-12 11:05',
          'Sd.');

  -- 4. C4: running, as floor_cycle_start_core writes it (the cycles trigger opens methane segment 1 at start_at)
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, start_remark,
                     started_by, started_by_name, microscope_by_name, status, output_type, weight_entering, avg_batch_height)
  values (c4_id, b_id, m_id, site, 4, 'NOV01-26', 'batch', c4_start, now(),
          '54 pcs (15 Pc Hold) · 95.965 ct · avg H 1.57 (1.5719) · recipe P-1 · moly 4mm Flat 90Ø / 4.0*0.5(52) 70Ø · H2 500 sccm · Pre leak: initial 0.0034, final 0.0095, 21 min, rate 0.29 · Approvals: Microscope Sd, Moly Centering SP, Layout Sd., Put Layout SP, Condition Checked GP, Pre Leak Rate & Final Start Gopal · CUTOVER_BACKLOG 21-12-2026 (from Main Sheet)',
          gopal, 'Gopal', 'Sd', 'running', 'chocolate', 95.965, 1.57);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select c4_id, bc.id, bc.start_height from batch_cells bc where bc.batch_id = b_id and bc.held_at_cycle is null;
  insert into cycle_leak_tests(id, site_id, machine_id, cycle_id, batch_id, phase, start_torr, end_torr, total_s, result, started_at, at, note, person_id)
  values (gen_random_uuid(), site, m_id, c4_id, b_id, 'pre', 0.0034, 0.0095, 1260, 'pass', c4_start - interval '21 minutes', c4_start,
          'From C4 Main Sheet 21-12: initial 0.0034, final 0.0095, 21 min, leak rate 0.29 · Pre Leak Rate & Final Start Gopal', gopal);
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, power, ref_power, chamber, chamber_set, plenum, plenum_set, h2, temp, remark, source, observation)
  values (gen_random_uuid(), m_id, site, c4_id, 'hourly', c4_start, 7500, 0, 90, 90, 7.09, 5, 500, 1003, 'Recipe P-1 · Sign Gopal · Sd.', 'from_sheet', 'Ok'),
         (gen_random_uuid(), m_id, site, c4_id, 'hourly', '2026-12-21 07:59:00+05:30', 7500, 0, 90, 90, 7.37, 5, 500, 1075, 'Recipe P-1 · Sign SP', 'from_sheet', 'Ok');
  perform floor_set_state(m_id, 'operational', c4_start, b_id, c4_id, null);

  -- 4b. early shut-down, as cycle_shutdown writes it (the cycles trigger closes segment 1 at shutdown_at with end_reason 'shutdown')
  update cycles set shutdown_at = c4_shut, shutdown_reason_id = reason, shutdown_by = deena,
         shutdown_note = 'M/C Closed After 03:35 Hrs At 08:20 AM (early shutdown <40h; ready for Resume same cycle). Approvals on sheet: Microscope Sd, Moly Centering SP, Layout Sd., Put Layout SP, Condition Checked GP, Pre Leak Rate & Final Start Gopal.'
   where id = c4_id;

  -- checks
  if (select count(*) from cycle_segments where cycle_id = c4_id and end_reason = 'shutdown' and end_at = c4_shut) <> 1 then raise exception 'segment not closed as shutdown'; end if;
  if cycle_deposition_hours(c4_id) >= 40 or abs(cycle_deposition_hours(c4_id) - 3.583) > 0.01 then raise exception 'deposition hours %', cycle_deposition_hours(c4_id); end if;
  if (select count(*) from batch_cells where batch_id = b_id and held_at_cycle is null) <> 54
     or (select count(*) from batch_cells where batch_id = b_id and held_at_cycle = 4) <> 15 then raise exception 'cell counts wrong'; end if;
end $$;
commit;

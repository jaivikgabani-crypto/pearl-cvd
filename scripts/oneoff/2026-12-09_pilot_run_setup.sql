-- Pilot run setup (owner 09-12-2026): running status of the Masma machines + current laser / laser box / polish.
-- One transaction. pg_temp.pilot(true) = dry run (raises with the report, nothing kept).
create or replace function pg_temp.msite() returns uuid language sql as $$ select site_id from machines where code = 'PE01' and deleted_at is null limit 1 $$;

-- a new running batch on a machine: N block pieces, cycle 1 running from p_at
create or replace function pg_temp.fresh(p_m text, p_lot text, p_n int, p_ct numeric, p_ht numeric, p_seed int, p_note text, p_at timestamptz) returns text
language plpgsql as $$
declare m machines; bid uuid := gen_random_uuid(); cid uuid := gen_random_uuid(); bno text; blk record; kid uuid; i int; cell uuid;
begin
  select * into m from machines where code = p_m and deleted_at is null;
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, notes, total_pieces, total_weight, loaded_at, status, former_nos, device_id)
  values (bid, bno, m.id, m.site_id, 'batch', p_seed, concat_ws(' · ', 'Pilot run: running on 09-12-2026 (start date to be updated)', p_note), p_n, p_ct, p_at, 'growing', '[]', (current_device()).id);
  for i in 1..p_n loop
    blk := next_block_no(); kid := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, weight, device_id)
    values (kid, blk.p_no, blk.p_barcode, m.site_id, 0, false, 'in_batch', p_ht, round(p_ct / p_n, 3), (current_device()).id);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, start_weight)
    values (bid, i, (i - 1) / 10 + 1, (i - 1) % 10 + 1, 'block', kid, p_ht, round(p_ct / p_n, 3));
  end loop;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, start_remark, started_by, status, weight_entering, avg_batch_height, device_id)
  values (cid, bid, m.id, m.site_id, 1, p_lot, 'batch', p_at, now(), 'Pilot run: running on 09-12-2026, real start date to be updated', current_person_id(), 'running', p_ct, p_ht, (current_device()).id);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height) select cid, bc.id, p_ht from batch_cells bc where bc.batch_id = bid;
  perform floor_set_state(m.id, 'operational', p_at, bid, cid, null, null);
  return p_m || ' ' || p_lot || ' → new ' || bno || ' (' || p_n || ' pcs, ' || p_ct || ' ct, ' || p_ht || ' mm) running';
end $$;

-- close a cycle that is no longer running (no output: nothing goes to stock)
create or replace function pg_temp.close_cycle(p_batch text, p_at timestamptz, p_why text) returns text
language plpgsql as $$
declare c cycles; m text;
begin
  select cy.* into c from cycles cy join batches b on b.id = cy.batch_id where b.batch_no = p_batch and cy.status = 'running';
  if c.id is null then raise exception 'NO_RUNNING_CYCLE %', p_batch; end if;
  update cycles set end_at = p_at, end_entered_at = now(), status = 'completed', end_remark = p_why, ended_by = current_person_id() where id = c.id;
  select code into m from machines where id = c.machine_id;
  perform floor_set_state(c.machine_id, 'prep_needed', p_at, null, null, null, null);
  return m || ' ' || p_batch || ' cycle ' || c.cycle_no || ' (' || coalesce(c.run_no, '—') || ') closed';
end $$;

-- a chocolate as it is now (old_chocolate_add), returns its id
create or replace function pg_temp.choc(p_m text, p_lot text, p_n int, p_ct numeric, p_ht numeric, p_ended date, p_seed int, p_final boolean, p_note text) returns uuid
language plpgsql as $$
declare cid uuid := gen_random_uuid();
begin
  perform old_chocolate_add(jsonb_build_object('chocolate_id', cid, 'machine_code', p_m, 'old_batch', p_lot, 'pieces', p_n, 'weight', p_ct, 'height', p_ht,
    'ended_on', p_ended, 'seed_size', p_seed, 'is_final', p_final, 'note', p_note), now());
  return cid;
end $$;

-- separated pieces of a batch after a cycle, issued to polish
create or replace function pg_temp.polish(p_m text, p_lot text, p_n int, p_ct numeric, p_ht numeric, p_ended date, p_seed int, p_final boolean, p_to uuid, p_at timestamptz) returns text
language plpgsql as $$
declare m machines; bid uuid := gen_random_uuid(); cyid uuid := gen_random_uuid(); bno text; blk record; kid uuid; i int; ended timestamptz := (p_ended + time '12:00') at time zone 'Asia/Kolkata'; r jsonb;
begin
  select * into m from machines where code = p_m and deleted_at is null;
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, notes, total_pieces, total_weight, loaded_at, status, former_nos, device_id)
  values (bid, bno, m.id, m.site_id, 'batch', p_seed, 'Pilot run: at polish on 09-12-2026 (separated pieces)', p_n, p_ct, ended, case when p_final then 'completed' else 'growing' end, '[]', (current_device()).id);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, end_remark, is_final, status, output_type, output_weight, avg_batch_height, device_id)
  values (cyid, bid, m.id, m.site_id, 1, p_lot, 'batch', ended, now(), ended, now(), 'Pilot run: entered as at polish (no growth data)', p_final, 'completed', 'pieces', p_ct, p_ht, (current_device()).id);
  for i in 1..p_n loop
    blk := next_block_no(); kid := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, weight, device_id)
    values (kid, blk.p_no, blk.p_barcode, m.site_id, 1, true, case when p_final then 'finished' else 'in_batch' end, p_ht, round(p_ct / p_n, 3), (current_device()).id);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, start_weight)
    values (bid, i, (i - 1) / 10 + 1, (i - 1) % 10 + 1, 'block', kid, null, null);
  end loop;
  insert into cycle_cell_heights(cycle_id, cell_id, start_height, final_height, final_weight)
  select cyid, bc.id, null, p_ht, round(p_ct / p_n, 3) from batch_cells bc where bc.batch_id = bid;
  r := sync_apply_core('polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', bid, 'issued_to', p_to, 'side', 'growth', 'notes', 'Pilot run: at polish on 09-12-2026'), p_at);
  return p_m || ' ' || p_lot || ' → ' || bno || ' (' || p_n || ' pcs) at polish ' || (r->>'job_no') || case when p_final then ' · FINAL' else '' end;
end $$;

create or replace function pg_temp.pilot(dry boolean) returns jsonb
language plpgsql as $$
declare t0 timestamptz := now(); tclose timestamptz := now() - interval '2 minutes'; rep jsonb := '[]'; admin uuid; nihar uuid; satya uuid; dev uuid;
        j record; c uuid; boxid uuid := gen_random_uuid(); r jsonb; bx text; ids uuid[] := '{}'; b batches; cy uuid; i int; blk record; kid uuid; nextno int; oldno text; newno text;
begin
  if exists (select 1 from batches where notes like 'Pilot run:%') then raise exception 'ALREADY_LOADED'; end if;
  select id into admin from people where name = 'Admin' and role = 'admin' and deleted_at is null;
  select id into nihar from people where name = 'Nihar' and role = 'laser' and deleted_at is null;
  select auth_user_id into dev from devices where label = 'Office PC 1' and active and deleted_at is null;
  if admin is null or nihar is null or dev is null then raise exception 'MISSING admin % nihar % device %', admin, nihar, dev; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', dev, 'role', 'authenticated')::text, true);
  perform set_config('app.sync_person_id', admin::text, true);
  -- Satyaban (polish)
  select id into satya from people where name = 'Satyaban' and deleted_at is null;
  if satya is null then
    insert into people(name, role, home_site_id, department_id) select 'Satyaban', 'polish', home_site_id, null from people where id = nihar returning id into satya;
    rep := rep || to_jsonb('Added person Satyaban (polish), no PIN yet'::text);
  end if;

  -- 1. machines that are not running what the app shows
  rep := rep || to_jsonb(pg_temp.close_cycle('PE16/P00332', tclose, 'Pilot run 09-12-2026: machine now runs Nov01-26 (owner)'));
  rep := rep || to_jsonb(pg_temp.close_cycle('PE17/P00251', tclose, 'Pilot run 09-12-2026: old open cycle closed (owner)'));
  rep := rep || to_jsonb(pg_temp.close_cycle('PE12/P00316', tclose, 'Pilot run 09-12-2026: not running per current status (owner)'));
  -- PE09: next cycle of the same batch, Nov01-26, 33 pcs (5 added → new batch number, as the app does when pieces change)
  rep := rep || to_jsonb(pg_temp.close_cycle('PE09/P00331', tclose, 'Pilot run 09-12-2026: next cycle of the same batch (owner)'));
  select * into b from batches where batch_no = 'PE09/P00331';
  select coalesce(max(row), 0) + 1 into nextno from batch_cells where batch_id = b.id;
  for i in 29..33 loop
    blk := next_block_no(); kid := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, device_id)
    values (kid, blk.p_no, blk.p_barcode, b.site_id, 0, false, 'in_batch', 2.2, (current_device()).id);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, added_at_cycle)
    values (b.id, i, nextno + (i - 29) / 10, (i - 29) % 10 + 1, 'block', kid, 2.2, 2);
  end loop;
  cy := gen_random_uuid(); oldno := b.batch_no; newno := 'P' || next_number('batch_no');
  update batches set total_pieces = 33, total_weight = 98.79, status = 'growing', batch_no = newno,
         former_nos = coalesce(former_nos, '[]'::jsonb) || jsonb_build_object('no', oldno, 'from_cycle', 1, 'to_cycle', 1, 'at_cycle', 2, 'at', t0) where id = b.id;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, start_remark, started_by, status, weight_entering, avg_batch_height, device_id)
  values (cy, b.id, (select id from machines where code = 'PE09'), b.site_id, 2, 'Nov01-26', 'batch', t0, now(), 'Pilot run: running on 09-12-2026, real start date to be updated', admin, 'running', 98.79, 2.2, (current_device()).id);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height) select cy, bc.id, 2.2 from batch_cells bc where bc.batch_id = b.id and bc.held_at_cycle is null;
  perform floor_set_state((select id from machines where code = 'PE09'), 'operational', t0, b.id, cy, null, null);
  rep := rep || to_jsonb('PE09 Nov01-26 → cycle 2 of ' || oldno || ' (now ' || newno || ', 28 + 5 pcs = 33, 98.79 ct, 2.2 mm) running');
  -- PE18: already running this lot; today's values
  update cycles set weight_entering = 55.5, avg_batch_height = 1.36 where batch_id = (select id from batches where batch_no = 'PE18/P00335') and status = 'running';
  update batches set total_weight = 55.5 where batch_no = 'PE18/P00335';
  rep := rep || to_jsonb('PE18 PE18/NOV/01-26 (PE18/P00335, 33 pcs) already running: 55.5 ct, 1.36 mm set'::text);
  -- fresh running batches
  rep := rep || to_jsonb(pg_temp.fresh('PE25', 'SEP01-26', 31, 145.99, 2.74, 15, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE17', 'PE14/Nov01-26', 36, 139.71, 3.42, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE07', 'JUN02-26', 34, 150.98, 3.46, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE08', 'NOV01-26', 69, 106.47, 1.3, 10, 'BELT · 69 pcs from 82 sliced pcs of 41 blocks (lot NOV01-26, earlier batch PE08/P00313)', t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE01', 'AUG01-26', 27, 168.51, 4.69, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE20', 'JUN02-26', 26, 93.765, 2.93, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE28', 'NOV01-26', 28, 66.315, 2.01, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE27', 'PE30/AUG02-26', 16, 134.66, 3.48, 15, 'size 15*5 · lot PE30/AUG02-26 (earlier batch PE30/P00249 had 30 pcs)', t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE16', 'Nov01-26', 26, 22.965, 0.51, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE26', 'DEC01-26', 31, 41.92, 0.94, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE24', 'NOV02-26', 36, 37.115, 0.62, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE19', 'DEC01-26', 28, 35.7, 0.73, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE11', 'SEP01-26', 18, 159.87, 3.49, 15, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE03', 'Nov01-26', 34, 36.9, 0.77, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE13', 'AUG02-26', 26, 119.36, 3.43, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE05', 'DEC01-26', 10, 31.785, 0.56, 20, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE23', 'DEC01-26', 36, 43.59, 0.84, 10, null, t0));
  rep := rep || to_jsonb(pg_temp.fresh('PE06', 'DEC01-26', 36, 77, 0.77, 10, null, t0));

  -- 2. old laser / polish jobs not on the sheet: cancelled (pieces back to stock / their box)
  for j in select id, job_no from laser_jobs where status not in ('received', 'cancelled') and exists (select 1 from laser_job_inputs i where i.job_id = laser_jobs.id and i.status = 'pending') order by job_no loop
    perform sync_apply_core('laser.cancel', jsonb_build_object('job_id', j.id, 'reason', 'Pilot run 09-12-2026: not at the laser per current status (owner)'), t0);
    rep := rep || to_jsonb('Laser job ' || j.job_no || ' cancelled');
  end loop;
  for j in select id, job_no from polish_jobs where status = 'issued' order by job_no loop
    perform sync_apply_core('polish.cancel', jsonb_build_object('job_id', j.id, 'reason', 'Pilot run 09-12-2026: not at polish per current status (owner)'), t0);
    rep := rep || to_jsonb('Polish job ' || j.job_no || ' cancelled');
  end loop;

  -- 3. at the laser now (Nihar)
  for j in select * from (values
      ('PE24', 'PE27/JUL01-26', 37, 218.55, 5.09, date '2026-10-09', 10, ''),
      ('PE06', 'PE10/NOV01-26', 36, 104.97, 2.32, date '2026-11-20', 10, ''),
      ('PE11', 'NOV01-26', 36, 197.525, 4.18, date '2026-11-26', 10, ''),
      ('PE25', 'PE26/OCT01-26', 32, 207.82, 4.08, date '2026-12-02', 10, ''),
      ('PE23', 'MAY02-26', 22, 173.96, 4.77, date '2026-11-29', 10, ''),
      ('PE26', 'NOV02-26', 26, 176.42, 3.83, date '2026-11-30', 10, 'slicing'),
      ('PE08', 'NOV02-26', 12, 151.18, 2.35, date '2026-12-06', 20, '')) v(m, lot, n, ct, ht, ended, seed, note) loop
    c := pg_temp.choc(j.m, j.lot, j.n, j.ct, j.ht, j.ended, j.seed, false, nullif(j.note, ''));
    r := sync_apply_core('laser.issue', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'facing', 'person_id', nihar,
           'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', c)),
           'notes', concat_ws(' · ', 'Pilot run: at the laser on 09-12-2026', nullif(j.note, ''))), t0);
    rep := rep || to_jsonb(j.m || ' ' || j.lot || ' → ' || (select coalesce(short_code, chocolate_no) from chocolates where id = c) || ' (' || j.n || ' pcs, ' || j.ct || ' ct) at the laser ' || (r->>'job_no') || ' · Nihar');
  end loop;

  -- 4. laser box in the lab (given to the laser, sent back for priority): a separate box
  r := sync_apply_core('box.create', jsonb_build_object('box_id', boxid, 'name', 'Laser box (lab)', 'purpose', 'laser', 'auto_fill', false,
         'note', 'Given to the laser but kept back in the lab (priority)'), t0);
  bx := r->>'box_no';
  for j in select * from (values
      ('PE22', 'MAY01-26', 9, 299.93, 6.97, date '2026-10-18', 20),
      ('PE19', 'JUN01-26', 26, 261.02, 5.68, date '2026-11-04', 10),
      ('PE02', 'AUG01-26', 35, 231.72, 5.17, date '2026-10-30', 10),
      ('PE08', 'OCT01-26', 41, 355.83, 5.25, date '2026-11-24', 10),
      ('PE04', 'MAY01-26', 8, 212.75, 4.77, date '2026-07-14', 20)) v(m, lot, n, ct, ht, ended, seed) loop
    c := pg_temp.choc(j.m, j.lot, j.n, j.ct, j.ht, j.ended, j.seed, false, null);
    ids := ids || c;
  end loop;
  ids := ids || (select id from chocolates where short_code = 'C527');   -- PE24 Nov01-26, 36 pcs, 212.23 ct (was in LJ/0001)
  r := sync_apply_core('box.put', jsonb_build_object('box_id', boxid, 'chocolate_ids', to_jsonb(ids)), t0);
  rep := rep || to_jsonb(bx || ' Laser box (lab): ' || (r->>'in_box') || ' chocolates · ' ||
         (select string_agg(coalesce(short_code, chocolate_no) || ' ' || coalesce(current_weight, weight) || ' ct', ', ' order by created_at) from chocolates where box_id = boxid));

  -- 5. at polish now (Satyaban): separated pieces
  rep := rep || to_jsonb(pg_temp.polish('PE03', 'PE04/AUG01-26', 30, 191.17, 3.92, date '2026-10-22', 10, false, satya, t0));
  rep := rep || to_jsonb(pg_temp.polish('PE06', 'JAN01-26', 24, 242.11, 6.43, date '2026-11-30', 10, true, satya, t0));
  rep := rep || to_jsonb(pg_temp.polish('PE18', 'PE02/SEP01-26', 18, 290.68, 5.63, date '2026-11-14', 15, false, satya, t0));

  rep := rep || to_jsonb('Now: ' || (select count(*) from cycles where status = 'running') || ' running cycles · ' ||
         (select count(*) from laser_jobs where status = 'issued') || ' laser jobs open · ' || (select count(*) from polish_jobs where status = 'issued') || ' polish jobs open');
  if dry then raise exception 'DRYRUN %', jsonb_path_query_array(rep, '$[34 to last]')::text; end if;
  return rep;
end $$;

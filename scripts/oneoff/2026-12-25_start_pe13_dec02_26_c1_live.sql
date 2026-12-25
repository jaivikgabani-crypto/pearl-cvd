-- 25-12-2026: new batch PE13 DEC02-26 (21 pcs from PE25 SEP01-26) + Cycle 1 backfill-started on PE13 from the paper Main Sheet (25-12-26 06:50 IST) + its 2 hourly readings.
-- Same steps as P1152 on PE12 (2026-12-24_start_p1152_pe12_c1_live.sql). The sheet wrote DEC-01-26; P1150 has that name, so DEC02-26.
-- Rows 5-6-6-4 saved as the app does (layout rows + size, mm from the holder centre). lot_no carries the source; the 21 pieces are not linked to CH_1099 (still open on LJ/0045).
-- P1150, P1144, P1062, LJ/0045, every other batch, cycle, chocolate, machine and laser / polish job untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; pe13 uuid := '24e503f7-b09f-4724-861b-79ce1fa39e26'; main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  v_start timestamptz := '2026-12-25 06:50:00+05:30'; moly text := '5mm flat 80Ø & 4.0/0.5 (48) 60Ø';
  ln numeric[] := array[10.20,9.90,9.84,9.74,9.01, 9.44,9.44,10.02,10.44,10.25,10.01, 9.75,9.75,9.29,9.65,9.79,10.33, 10.28,9.99,9.59,10.62];
  wd numeric[] := array[9.79,9.88,9.67,9.72,8.65, 9.46,9.33,9.83,10.03,9.97,9.72, 9.56,9.41,8.60,9.61,9.76,10.09, 10.23,9.66,9.56,9.98];
  ht numeric[] := array[0.59,0.58,0.58,0.58,0.61, 0.58,0.57,0.54,0.54,0.55,0.59, 0.58,0.57,0.56,0.53,0.55,0.56, 0.60,0.57,0.58,0.59];
  ct numeric[] := array[1.210,1.175,1.150,1.170,0.955, 1.065,1.055,1.105,1.195,1.205,1.170, 1.150,1.090,0.930,1.045,1.120,1.175, 1.265,1.160,1.115,1.275];
  rws int[] := array[5,6,6,4]; bid uuid := gen_random_uuid(); cid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; i int := 0; r int; k int; st machine_state; rd jsonb;
  bat text; cel text; cyc text; sds text; cho text; las text; lin text; pol text; mst text;
begin
  -- guards
  if cardinality(ln) <> 21 or cardinality(wd) <> 21 or (select sum(x) from unnest(ht) x) <> 12.00 or (select sum(x) from unnest(ct) x) <> 23.780 then raise exception 'sheet sums differ'; end if;
  if (run_name_taken('DEC02-26', pe13, site, null)).id is not null then raise exception 'PE13 DEC02-26 already exists'; end if;
  select * into st from machine_state where machine_id = pe13 for update;
  if st.state <> 'available' or st.batch_id is not null or exists (select 1 from cycles where machine_id = pe13 and status = 'running' and deleted_at is null) then raise exception 'PE13 is % (batch %)', st.state, st.batch_id; end if;
  if st.checklist_run_id is distinct from '610edd05-85b5-437d-9f25-d9f19499b3c2'::uuid or (select status from checklist_runs where id = st.checklist_run_id) <> 'completed' then raise exception 'not the 08:35 checklist'; end if;
  if v_start < (select max(end_at) from cycles where machine_id = pe13 and deleted_at is null) then raise exception 'start before the last PE13 cycle ended'; end if;
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  sds := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x);
  cho := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x);
  las := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x);
  lin := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_job_inputs x);
  pol := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x where x.machine_id <> pe13);

  -- the batch
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, no_of_moly, moly_stacking_text, seed_size, holder_size, layout, notes,
                      total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, former_nos)
  values (bid, bno, pe13, site, main_run, 'batch', 2, moly, 10, 80, jsonb_build_object('rows', to_jsonb(rws), 'size', 10),
          'CUTOVER_BACKFILL: started 25-12-26 06:50 AM IST on paper (sheet wrote DEC-01-26; renamed DEC02-26 because P1150 uses DEC01-26) | Source: PE25 SEP01-26 = 21 pcs (LJ/0045 left untouched pending Laser return) | Recipe P-1 | Moly 5mm flat 80Ø + 4.0/0.5/48/60Ø | Bulk Sw 23.845 ct (row sum 23.780 ct) | Avg H 0.5714 mm | Window/Chamber/Moly: S.P; Layout/Condition/Pre-leak/Final Approved: Gopal.',
          21, 23.845, v_start, 'growing', pe13, 'DEC02-26', '[]'::jsonb);

  -- 21 new seeds + cells: left to right, top to bottom, rows centred (10 mm piece + 0.5 mm gap, as rowSlots in src/lib/layout.ts)
  for r in 1..4 loop for k in 1..rws[r] loop
    i := i + 1; sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER_BACKFILL 25-12-2026: PE25 SEP01-26 piece into ' || bno || ' (PE13 DEC02-26) cell ' || i, true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, weight, length, width, height, status, origin)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE25 SEP01-26', site, ct[i], ln[i], wd[i], ht[i], 'in_batch', 'lab');
    insert into batch_cells(batch_id, cell_no, row, col, x_mm, y_mm, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, r, (6 - rws[r]) / 2 + k, (k - 1 - (rws[r] - 1) / 2.0) * 10.5, (r - 1 - 1.5) * 10.5, 'seed', sid, ct[i], ln[i], wd[i], ht[i], 1);
  end loop; end loop;
  perform set_config('app.event_note', '', true);

  -- cycle 1, live from 06:50
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, late_start_reason, start_remark, started_by, weight_entering, is_final)
  values (cid, bid, pe13, site, 1, 'DEC02-26', 'batch', v_start, now(), 'CUTOVER_BACKFILL: entered from the paper Main Sheet',
          'CUTOVER_BACKFILL: started 25-12-26 06:50 AM IST on paper (sheet wrote DEC-01-26) · Source PE25 SEP01-26 = 21 pcs · Start 23.845 ct (row sum 23.780 ct), avg 0.5714 mm · Recipe P-1 (Main Run) · Moly ' || moly || ' · Window/Chamber/Moly: S.P; Layout/Condition/Pre-leak/Final Approved: Gopal.',
          current_person_id(), 23.845, false);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height) select cid, bc.id, bc.start_height from batch_cells bc where bc.batch_id = bid;
  perform floor_set_state(pe13, 'operational', v_start, bid, cid, st.checklist_run_id);

  -- 2 hourly readings (as the app saves them)
  for rd in select value from jsonb_array_elements('[
      {"taken_at":"2026-12-25T06:50:00+05:30","temp":856,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":15,"plenum":15,"remark":"H2 500 sccm (Gopal)"},
      {"taken_at":"2026-12-25T08:24:00+05:30","temp":897,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":15,"plenum":15,"remark":"Rcp-Chaking (sd.)"}]'::jsonb) loop
    perform floor_reading_add(rd || jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', pe13, 'record_type', 'hourly'), now());
  end loop;

  -- checks before commit
  if not exists (select 1 from machine_state where machine_id = pe13 and state = 'operational' and batch_id = bid and cycle_id = cid and since = v_start and checklist_run_id = st.checklist_run_id) then raise exception 'PE13 state not set'; end if;
  if (select count(*) from cycles where id = cid and status = 'running' and started_by = '125e995b-e3e8-4f56-877c-fc230383d452') <> 1 then raise exception 'cycle 1 is not running'; end if;
  if (select count(*) from cycle_segments where cycle_id = cid and seq = 1 and start_at = v_start and end_at is null) <> 1 then raise exception 'no open segment'; end if;
  if (select count(*) from readings where cycle_id = cid and record_type = 'hourly') <> 2 then raise exception 'readings not on the cycle'; end if;
  if (select count(*) from cycle_cell_heights where cycle_id = cid) <> 21 or (select sum(start_height) from cycle_cell_heights where cycle_id = cid) <> 12.00 then raise exception 'start heights off'; end if;
  if (select count(*) from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = bid and s.status = 'in_batch' and s.short_code is not null) <> 21 or (select sum(start_weight) from batch_cells where batch_id = bid) <> 23.780 then raise exception 'cells differ'; end if;
  if (select array_agg(n order by q.row) from (select c.row, count(*)::int n from batch_cells c where c.batch_id = bid group by c.row) q) <> rws then raise exception 'rows are not 5-6-6-4'; end if;
  if exists (select 1 from batch_cells c where c.batch_id = bid and sqrt(power(abs(c.x_mm) + c.start_length / 2, 2) + power(abs(c.y_mm) + c.start_width / 2, 2)) > 40) then raise exception 'a piece is over the 80 Ø edge'; end if;
  if exists (select 1 from batch_cells a join batch_cells b on b.batch_id = a.batch_id and b.cell_no > a.cell_no where a.batch_id = bid
             and abs(a.x_mm - b.x_mm) < (a.start_length + b.start_length) / 2 and abs(a.y_mm - b.y_mm) < (a.start_width + b.start_width) / 2) then raise exception 'pieces overlap'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x where x.id <> bid) is distinct from bat then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x where x.batch_id <> bid) is distinct from cel then raise exception 'another batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x where x.id <> cid) is distinct from cyc then raise exception 'another cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x where x.id not in (select seed_id from batch_cells where batch_id = bid)) is distinct from sds then raise exception 'another seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x) is distinct from cho then raise exception 'a chocolate changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_job_inputs x) is distinct from lin then raise exception 'a laser job piece changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x where x.machine_id <> pe13) is distinct from mst then raise exception 'another machine changed'; end if;
end $$;
commit;

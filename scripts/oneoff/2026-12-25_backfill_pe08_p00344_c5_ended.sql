-- 25-12-2026: PE08/P00344 (NOV01-26) Cycle 5 backfilled: 25-12 02:00 -> shut down 08:43 IST ("Center Red"), result still due (no weight / heights out).
-- cycles.status allows only running / completed / cancelled. The app's "Shut down · result due" is a RUNNING cycle that holds the machine (state operational):
-- not possible with PE08 available for P1156. So: status 'completed' + shutdown_at, NO result (as C3 of this batch); an admin adds it with Correct result (result_edit).
-- Start heights = the C4 final heights in the app (the app's own start rule), so final heights can be entered later; the sheet's average 1.76 is on the cycle.
-- "Center Red" is not in closure_reasons: kept as the shut-down note, no reason id. Recipe P-1 is not in recipes: in the remark, as C3 / C4. The batch row (moly of C4) is not changed.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe08 uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02';
  p344 uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561';
  c4   uuid := 'b9136c43-4a94-48cd-9876-de556f2ae803';
  load_id uuid := 'b42363f3-f5fd-48cd-8d30-f2d177c5de69';
  v_start timestamptz := '2026-12-25 02:00:00+05:30'; v_end timestamptz := '2026-12-25 08:43:00+05:30';
  cid uuid := gen_random_uuid();
  bat text; cel text; cyc text; hts text; sds text; blk text; box text; mst text; mac text; stg text; lek text; rdg text; seg text; las text; pol text;
begin
  -- guards
  if exists (select 1 from cycles where batch_id = p344 and cycle_no >= 5) then raise exception 'C5 already exists'; end if;
  if (select state::text from machine_state where machine_id = pe08) <> 'available' then raise exception 'PE08 is not available'; end if;
  if exists (select 1 from cycles where machine_id = pe08 and deleted_at is null and (status = 'running' or (status <> 'cancelled' and coalesce(end_at, start_at) > v_start))) then raise exception 'another PE08 cycle overlaps'; end if;
  if (select count(*) from cycle_stages where machine_id = pe08 and cycle_id is null and deleted_at is null and at > '2026-12-24 05:59:00+05:30') <> 1
     or not exists (select 1 from cycle_stages where id = load_id and stage = 'chamber_load' and batch_id = p344 and cycle_id is null and at < v_start) then raise exception 'chamber load is not the only open PE08 step'; end if;
  if (select count(*) from batch_cells c join cycle_cell_heights h on h.cell_id = c.id and h.cycle_id = c4 where c.batch_id = p344 and c.held_at_cycle is null and c.deleted_at is null and h.final_height > 0) <> 52 then raise exception 'not 52 C4 final heights'; end if;
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  hts := (select md5(string_agg(to_jsonb(x)::text, '' order by x.cycle_id, x.cell_id)) from cycle_cell_heights x);
  sds := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x);
  blk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x);
  box := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x);
  mac := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x);
  stg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x where x.id <> load_id);
  lek := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_leak_tests x);
  rdg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from readings x where x.machine_id = pe08);
  seg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_segments x);
  las := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x);
  pol := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x);

  -- started: the trigger opens the methane segment and attaches the 24-12 chamber load
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, output_type, start_at, start_entered_at, late_start_reason, start_remark, weight_entering, avg_batch_height, is_final)
  values (cid, p344, pe08, site, 5, 'NOV01-26', 'batch', 'pieces', v_start, now(), 'CUTOVER_BACKLOG: entered from the paper Main Sheet',
          '52 pcs · 104.30 ct · avg H 1.76 · recipe P-1 · moly 5mm flat 93Ø + 4.0/0.5(52) 70Ø · Seed make MSU · Final Approved Gopal · CUTOVER_BACKLOG 25-12-2026 (from Main Sheet)', 104.30, 1.76, false);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, c.id, h.final_height from batch_cells c join cycle_cell_heights h on h.cell_id = c.id and h.cycle_id = c4 where c.batch_id = p344 and c.held_at_cycle is null and c.deleted_at is null;
  -- shut down (closes the segment), then ended with no result
  update cycles set shutdown_at = v_end, shutdown_note = 'Center Red' where id = cid;
  update cycles set status = 'completed', end_at = v_end, end_entered_at = now(), run_hours = 6.72,
         end_remark = 'CUTOVER_BACKLOG · C5 ended/shut down 25-12-2026 08:43 AM IST, reason: Center Red. Sheet run hrs 06:41 vs elapsed 06:43. Sheet remark: ''02 Pc Hold without L-B-H-Ct. Restate Regrowth Then This Run closed. 02 Pc Add Then Final Approval.'' · RESULT DUE: end weight and heights not entered yet.'
   where id = cid;
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, temp, power, ref_power, chamber, chamber_set, plenum, plenum_set, remark, source) values
    (gen_random_uuid(), pe08, site, cid, 'hourly', '2026-12-25 02:00:00+05:30',  938, 7600,    0,   80,   80, 5.56, 5, 'H2 500 sccm', 'from_sheet'),
    (gen_random_uuid(), pe08, site, cid, 'hourly', '2026-12-25 05:53:00+05:30', 1160, 8000, null, null, null, 8.19, 5, null, 'from_sheet'),
    (gen_random_uuid(), pe08, site, cid, 'hourly', '2026-12-25 07:50:00+05:30', 1148, 8000,   20, null, null, 8.17, 5, null, 'from_sheet');

  -- checks before commit
  if (select count(*) from cycles where batch_id = p344 and cycle_no = 5 and status = 'completed' and shutdown_at = v_end and end_at = v_end and output_weight is null) <> 1 then raise exception 'not exactly 1 ended C5'; end if;
  if (select count(*) from readings where cycle_id = cid) <> 3 then raise exception 'not 3 readings'; end if;
  if (select count(*) from cycle_cell_heights where cycle_id = cid and start_height > 0 and final_height is null) <> 52 then raise exception 'not 52 start heights'; end if;
  if (select count(*) from cycle_segments where cycle_id = cid and start_at = v_start and end_at = v_end and end_reason = 'shutdown') <> 1 then raise exception 'segment is wrong'; end if;
  if (select cycle_id from cycle_stages where id = load_id) is distinct from cid then raise exception 'chamber load not attached'; end if;
  if (select count(*) filter (where held_at_cycle is null) || '/' || count(*) filter (where held_at_cycle is not null) from batch_cells where batch_id = p344 and deleted_at is null) <> '52/17' then raise exception 'P00344 is not 52 / 17'; end if;
  if (select status from batches where batch_no = 'P1156') <> 'loaded' then raise exception 'P1156 is not loaded'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x where x.id <> cid) is distinct from cyc then raise exception 'another cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.cycle_id, x.cell_id)) from cycle_cell_heights x where x.cycle_id <> cid) is distinct from hts then raise exception 'other heights changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x) is distinct from sds then raise exception 'a seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x) is distinct from box then raise exception 'a box changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x) is distinct from mst then raise exception 'a machine state changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x) is distinct from mac then raise exception 'a machine changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x where x.id <> load_id) is distinct from stg then raise exception 'another prep step changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_leak_tests x) is distinct from lek then raise exception 'a leak test changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from readings x where x.machine_id = pe08 and x.cycle_id is distinct from cid) is distinct from rdg then raise exception 'another PE08 reading changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_segments x where x.cycle_id <> cid) is distinct from seg then raise exception 'another segment changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
end $$;
commit;

-- 24-12-2026: backfill-start P1152 (PE12 TR01-26) Cycle 1 on PE12 from the paper Main Sheet (started 24-12-26 04:14 IST) + its 5 hourly readings.
-- Same steps as floor_cycle_start_core (which this cannot call: it needs a plotting photo, and P1152 has none):
--   batch -> growing on PE12 · cycle 1 (run TR01-26, input batch, weight in 10.685) · start heights from the cells ·
--   open segment 1 from 04:14 (made by trigger cycle_segments_sync) · PE12 -> operational via floor_set_state, keeping
--   Sharad's completed 13:09 checklist run (the native start does the same) · readings via floor_reading_add (source from_sheet).
-- cycles has no start-height / pre-leak column and cycle_leak_tests needs start/end Torr (not on the sheet): avg 1.2125 and pre-leak 0.0012 are in start_remark.
-- P1127 (PE17 TEST), every other batch and open laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p1152 uuid := '49b8f877-8c35-4b07-a7f2-4a6bb69f0d42';
  pe12  uuid := '8911cb85-ecb9-487b-ab4c-b0625c7a0715';
  p1127 uuid := '56029451-2a46-4547-9d19-9d660c0e7226';
  v_start timestamptz := '2026-12-24 04:14:00+05:30';
  cid uuid := gen_random_uuid(); st machine_state; b batches; rd jsonb; i int := 0;
  p1127_before text; others text; laser_before text; polish_before text;
begin
  -- ── guards ──
  select * into b from batches where id = p1152 and deleted_at is null for update;
  select * into st from machine_state where machine_id = pe12 for update;
  if b.status <> 'loaded' or exists (select 1 from cycles where batch_id = p1152) then raise exception 'P1152 not loaded with 0 cycles'; end if;
  if (select string_agg(s.seed_no || '/' || s.status, ',' order by bc.cell_no) from batch_cells bc join seeds s on s.id = bc.seed_id where bc.batch_id = p1152 and bc.held_at_cycle is null)
     <> 'S20343/in_batch,S20344/in_batch,S20345/in_batch,S20346/in_batch' then raise exception 'P1152 seeds changed'; end if;
  if exists (select 1 from cycles where machine_id = pe12 and status = 'running' and deleted_at is null) then raise exception 'PE12 has a running cycle'; end if;
  if st.state <> 'available' or st.batch_id is not null then raise exception 'PE12 is % (batch %)', st.state, st.batch_id; end if;
  if st.checklist_run_id is null or (select status from checklist_runs where id = st.checklist_run_id) <> 'completed' then raise exception 'PE12 checklist not completed'; end if;
  if v_start < (select max(end_at) from cycles where machine_id = pe12 and deleted_at is null) then raise exception 'start before the last PE12 cycle ended'; end if;
  select to_jsonb(x)::text || coalesce((select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = x.id), '')
         || coalesce((select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = x.id), '')
         || coalesce((select string_agg(to_jsonb(r)::text, '' order by r.id) from readings r where r.cycle_id in (select id from cycles where batch_id = x.id)), '')
    into p1127_before from batches x where x.id = p1127;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into others from batches x where x.id <> p1152;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ── start cycle 1 (as floor_cycle_start_core) ──
  update batches set machine_id = pe12, status = 'growing', treatment_time = coalesce(treatment_time, '11:04 + 11:04 min') where id = p1152;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, late_start_reason, start_remark, started_by, weight_entering, is_final)
  values (cid, p1152, pe12, b.site_id, 1, 'TR01-26', 'batch', v_start, now(), 'CUTOVER_BACKFILL: entered from the paper Main Sheet',
          'CUTOVER_BACKFILL: started 24-12-26 04:14 AM IST on paper; Layout/Condition: Satyendra, Pre-leak/Final Approved: Gopal. · Start 10.685 ct, avg 1.2125 mm · Recipe Main Run (M-1) · Moly 4mm Flat 80Ø & 4.0/0.5 (35) 64Ø · Pre-leak 0.0012 (Gopal) · O2 plasma / treatment 11:04 + 11:04 min',
          current_person_id(), 10.685, false);
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id, bc.start_height from batch_cells bc where bc.batch_id = p1152;
  perform floor_set_state(pe12, 'operational', v_start, p1152, cid, st.checklist_run_id);

  -- ── 5 hourly readings (as the app saves them) ──
  for rd in select value from jsonb_array_elements('[
      {"taken_at":"2026-12-24T04:14:00+05:30","temp":896,"power":6500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":35,"plenum":35,  "remark":"H2-500 sccm (Gopal)"},
      {"taken_at":"2026-12-24T05:39:00+05:30","temp":904,"power":6500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":35,"plenum":7.5, "remark":"Plenum Not Work (SP)"},
      {"taken_at":"2026-12-24T07:28:00+05:30","temp":841,"power":6500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":35,"plenum":7.12,"remark":"Plenum stop (SP)"},
      {"taken_at":"2026-12-24T09:59:00+05:30","temp":809,"power":6500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":35,"plenum":7.0, "remark":"(SP)"},
      {"taken_at":"2026-12-24T13:11:00+05:30","temp":820,"power":6500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":35,"plenum":6.94,"remark":"(SP)"}]'::jsonb) loop
    i := i + 1;
    perform floor_reading_add(rd || jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', pe12, 'record_type', 'hourly'), now());
  end loop;

  -- ── checks before commit ──
  if (select state::text || ':' || batch_id || ':' || cycle_id || ':' || since from machine_state where machine_id = pe12) <> 'operational:' || p1152 || ':' || cid || ':' || v_start then raise exception 'PE12 state not set'; end if;
  if (select count(*) from cycle_segments where cycle_id = cid and seq = 1 and start_at = v_start and end_at is null) <> 1 then raise exception 'no open segment'; end if;
  if (select count(*) from readings where cycle_id = cid and record_type = 'hourly') <> 5 then raise exception 'readings not on the cycle'; end if;
  if (select count(*) from cycle_cell_heights where cycle_id = cid and start_height is not null) <> 4 or (select sum(start_height) from cycle_cell_heights where cycle_id = cid) <> 4.85 then raise exception 'start heights off'; end if;
  if (select to_jsonb(x)::text || coalesce((select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = x.id), '')
         || coalesce((select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = x.id), '')
         || coalesce((select string_agg(to_jsonb(r)::text, '' order by r.id) from readings r where r.cycle_id in (select id from cycles where batch_id = x.id)), '')
      from batches x where x.id = p1127) is distinct from p1127_before then raise exception 'P1127 changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x where x.id <> p1152) is distinct from others then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;

-- One-off, 01-01-2027 (owner, 10:13 IST): PE02 AUG01-26 (P1089) ready for Cycle 4: all 35 pcs back from LJ/0063 and PJ/0031, 33 active, B22364 + B22365 held.
-- C4 is NOT started and the batch is on no machine. P1157, PE02/P00301 and P1116 are not touched. No post-work weight per job (the lot was weighed together).
-- Rows 1-33 are stored exactly as transcribed (136.78 ct); the sheet header 137.045 ct is the lot weight (batch_continuations.total_weight).
-- H of rows 5 (2.74) and 26 (2.49) look like 3.74 and 3.49: with those the average is the sheet's 3.60 (as transcribed it is 3.54). To be confirmed.
-- C3: the start is from the sheet; the end time is unknown, so end_at keeps the old-stock placeholder (30-10-2026 12:00 IST) and there are no run hours.
-- batch_continuations has no note or status column: the C4 note is on batches.notes; "ready" = a continuation after C3, no running cycle, pieces in_batch.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := 'b39f8167-1323-41d7-8424-aad5e45c4b52'; c3 uuid := 'c492fd06-baef-49cc-a93e-58e68d8c268a'; lj uuid := 'bb6a7ec5-331e-4343-8060-cc0c5e0e1f4c'; pj uuid := '659a9a29-bf26-4155-be7b-7b1c4ebc6b35';
  pkt uuid := '97b4ccf5-0f99-42e1-abf4-40ef64de7600'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; t timestamptz := now(); ids uuid[]; q text; snap text; snap2 text; n int; rb text;
  nj text := 'CUTOVER_BACKLOG: Physically returned and received 01-01-2027; post-work lot weighed together at 137.045 ct across 33 active pcs.';
  nc text := 'CUTOVER_BACKLOG: Sheet C3 M-1, H2 500 sccm, moly 4mm Flat 80Ø / 4.0/0.5(40) 64Ø, Polish mark / Dust type / Crack Already; last reading 21-10 16:45 (34:55h, 961C, 6400W).';
  nh text := 'CUTOVER_BACKLOG: 2 Pcs Hold per C4 sheet remark (user confirmed 01-01-2027).';
  n4 text := 'CUTOVER_BACKLOG: C4 ready (moly 4mm Flat 80Ø / 4mm 0.5(40) 64Ø, 2 Pcs Hold, awaiting PE02 shutdown of P1157).';
begin
  set local lock_timeout = '10s';
  select array_agg(block_id) into ids from batch_cells where batch_id=b;
  -- everything that must not move (P1157, P00301, P1116 and the machines included)
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%5$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where job_id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where id<>%4$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L))$q$, b, c3, lj, pj, ids);
  execute q into snap;

  -- guards
  if (select batch_no||status||total_pieces||coalesce(machine_id::text,'-') from batches where id=b and deleted_at is null) is distinct from 'P1089growing35-' or exists (select 1 from batch_continuations where batch_id=b) then raise exception 'P1089 changed'; end if;
  if (select string_agg(id::text||cycle_no||status,',') from cycles where batch_id=b) is distinct from c3::text||'1completed' or (select output_weight from cycles where id=c3)<>231.720 then raise exception 'cycle changed'; end if;
  if (select j.status||count(*) from laser_jobs j join laser_job_inputs i on i.job_id=j.id and i.status='pending' where j.id=lj group by j.status) is distinct from 'issued15' or (select j.status||count(*) from polish_jobs j join polish_job_pieces p on p.job_id=j.id where j.id=pj group by j.status) is distinct from 'issued20' then raise exception 'jobs changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.deleted_at is null and c.held_at_cycle is null and k.block_no='B'||(22330+c.cell_no) and k.box_id=pkt and k.deleted_at is null
        and k.status=case when c.cell_no<=20 then 'finished' else 'at_laser' end)<>35 then raise exception 'pieces changed'; end if;

  -- 1. both jobs back, no weights after the work
  update laser_job_inputs set status='received', received_at=t, received_by=deena, returned_by=(select issued_to_person from laser_jobs where id=lj), mode='facing' where job_id=lj;
  update laser_jobs set status='received', received_at=t, notes=concat_ws(' · ',notes,nj) where id=lj;
  update polish_jobs set status='received', received_at=t, received_by=deena, returned_by=issued_to, after_cycle=3, notes=concat_ws(' · ',notes,nj) where id=pj;
  -- 2. the old-stock cycle is C3 (avg_batch_height = start height, avg_growth = end height)
  update cycles set cycle_no=3, start_at='2026-10-20 05:44+05:30', weight_entering=116.575, net_weight=115.145, avg_batch_height=2.86, avg_growth=5.17, net_height=2.31, start_remark=nc||' Sheet: 35 pcs (4-5-6-8-6-6). C1-C2 are on PE02/P00301.' where id=c3;
  -- 3. two held, 33 measured
  update batch_cells set held_at_cycle=4, hold_reason=nh where batch_id=b and cell_no in (34,35);
  perform app_event('held'), set_config('app.event_note',nh,true);
  update blocks set status='in_batch', weight=null, height=null where block_no in ('B22364','B22365') and id=any(ids);
  get diagnostics n = row_count; if n<>2 then raise exception 'held %', n; end if;
  perform app_event('measured'), set_config('app.event_note','CUTOVER_BACKLOG: measured per C4 sheet, back from LJ/0063 / PJ/0031',true);
  update blocks k set status='in_batch', length=v.l, width=v.w, height=v.h, weight=v.ct, size_band_id=coalesce(band_for_height(v.h),k.size_band_id)
    from (values (1,7.44,7.19,3.84,3.04),(2,7.93,7.55,3.72,3.4),(3,7.88,7.19,3.69,3.63),(4,7.31,7.26,3.63,3.32),(5,7.54,7.41,2.74,3.42),(6,9.99,9.84,3.65,6.15),(7,9.62,9.51,3.56,5.64),(8,7.56,7.36,3.49,3.34),(9,7.74,6.87,3.56,3.25),(10,7.74,6.92,3.63,3.15),(11,7.39,6.97,3.63,2.94),(12,7.66,7.07,3.66,3.34),(13,8.89,7.71,3.56,4.12),(14,8.65,8.59,3.47,4.42),(15,8.77,8.69,3.41,4.48),(16,9.24,7.56,3.54,4.32),(17,9.06,8.72,3.64,5.07),(18,7.81,7.5,3.6,3.65),(19,8.56,8.25,3.51,2.97),(20,8.16,8.08,3.58,3.23),(21,9.14,8.62,3.44,4.63),(22,9.52,9.26,3.44,5.25),(23,8.39,8.34,3.64,4.14),(24,10.06,9.99,3.67,5.87),(25,10.08,9.9,3.52,6.14),(26,7.68,7.23,2.49,3.32),(27,8.16,7.67,3.5,3.8),(28,10.13,9.53,3.6,5.93),(29,8.73,8.61,3.67,4.77),(30,8.46,8.05,3.72,4.36),(31,8.55,8.34,3.67,4.53),(32,7.62,7.43,3.6,2.76),(33,8.93,7.64,3.74,4.4)) v(no,l,w,h,ct) where k.block_no='B'||(22330+v.no) and k.id=any(ids);
  get diagnostics n = row_count; if n<>33 then raise exception 'measured %', n; end if;
  perform app_event(null), set_config('app.event_note','',true);
  -- 4. C4 ready
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  select gen_random_uuid(),b,3,137.045,(select jsonb_object_agg(c.cell_no::text,k.height) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.held_at_cycle is null),
         jsonb_build_array(jsonb_build_object('cell_no',34,'reason',nh),jsonb_build_object('cell_no',35,'reason',nh)),'[]',t,deena,deena,deena;
  update batches set total_pieces=33, notes=concat_ws(' | ',notes,n4||' Sheet header: 33 pcs, 137.045 ct, avg 3.60 mm (rows add up to 136.78 ct). Held: B22364, B22365.') where id=b;

  -- checks before commit
  if (select status from laser_jobs where id=lj)<>'received' or (select status from polish_jobs where id=pj)<>'received' or exists (select 1 from laser_job_inputs where job_id=lj and status<>'received') or exists (select 1 from laser_job_outputs where job_id=lj) then raise exception 'CHECK jobs'; end if;
  if (select count(*) filter (where c.held_at_cycle is null)<>33 or sum(k.weight) filter (where c.held_at_cycle is null)<>136.78 or string_agg(k.block_no,',' order by k.block_no) filter (where c.held_at_cycle=4 and k.weight is null and k.height is null) is distinct from 'B22364,B22365'
        or bool_or(k.status<>'in_batch' or k.box_id is distinct from pkt or piece_at_work(k.id)) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b) then raise exception 'CHECK pieces'; end if;
  if batch_weight_now(b) is distinct from 137.045 or (floor_batch_json(b)->>'weight_now')::numeric is distinct from 137.045 or (floor_batch_json(b)->>'total_pieces')::int<>33 or jsonb_array_length(floor_batch_json(b)->'cells')<>33
     or (batch_route(b)->>'at') is distinct from 'lab' or (batch_route(b)->>'after_cycle')::int<>3 or (select count(*) from jsonb_each_text(batch_now_heights(b)))<>33 then raise exception 'CHECK app view %', floor_batch_json(b)->'route'; end if;
  if not jsonb_path_exists(floor_snapshot(), '$.** ? (@.id == "b39f8167-1323-41d7-8424-aad5e45c4b52" && @.weight_now == 137.045)') then raise exception 'CHECK floor_snapshot'; end if;
  if exists (select 1 from cycles where batch_id=b and (status='running' or cycle_no>3)) or exists (select 1 from machine_state where batch_id=b) then raise exception 'CHECK C4 started'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

-- One-off, 02-01-2027 (owner, 09:18 IST): PE27 NOV01-26 (P1032) ready for Cycle 2: all 36 pcs back from PJ/0039 (PJ/0043 + PJ/0045 had joined it).
-- C2 is NOT started and the batch is on no machine. polish_jobs has no output weight column, so 92.855 ct is in the note and in batch_continuations.
-- B20732 reads 2.15 mm after polish and 2.11 before: stored as on the sheet, to be re-measured.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := '5257d7de-7b3f-4d08-961e-099c4152da4d'; c1 uuid := 'f0bbe28b-2396-411f-a54b-ecccba397c7d'; p39 uuid := '86ba75c1-27da-d961-92ea-1fe3d338c6bf'; p43 uuid := 'fa7cd2d0-ce5e-93dc-50c1-26d8d6713ca3'; p45 uuid := 'd73d7b59-4989-d970-f21a-c6d2eb54383c';
  mainrun uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; t timestamptz := now(); ids uuid[]; q text; snap text; snap2 text; n int; r record;
  hs numeric[] := array[2.03,2.10,2.06,2.15,2.03, 1.98,1.88,1.88,1.80,1.92,1.91, 1.87,1.89,1.82,1.93,1.87,1.89,2.03, 2.06,1.90,1.83,1.81,1.92,1.97,2.05, 1.94,1.96,1.87,1.99,1.98,1.95, 2.08,1.98,2.06,2.04,2.08];
  n39 text := 'CUTOVER_BACKLOG: Physically returned from Satyaban 02-01-2027; all 36 pcs going into P1032 C2. Output weight 92.855 ct (loss 2.490 ct from 95.345 ct), after-polish avg height 1.96 mm.';
  n43 text := 'CUTOVER_BACKLOG: Joined into PJ/0039; closed 02-01-2027.';
  n45 text := 'CUTOVER_BACKLOG: Joined into PJ/0039; user confirmed all 36 pcs intact for C2 despite ''1pc broken'' note; closed 02-01-2027.';
  nc text := 'CUTOVER_BACKLOG: C1 sheet start 31-10-26 10:10 IST, 36 pcs (5-6-7-7-6-5), start 33.625 ct / 0.63 mm, recipe P-1 (H2 500 sccm), moly 5mm Flat 80Ø / 4.0/0.5(45) 60Ø, sources PE13-AUG-02-26 (27 pcs) + PE01-PE03-MAY-03-26 (9 pcs). Inclusion + Crack + Polish mark Already. Last reading 01-11 19:45 (33:29h, 946C, 7600W).';
  nb text := 'CUTOVER_BACKLOG: C2 ready — 36 pcs, 92.855 ct, 1.96 mm avg, moly 4mm Flat 80Ø / 4.0/0.5(40) 64Ø, layout & microscope: Gopal. Unassigned (P1135 currently loaded on PE27).';
begin
  set local lock_timeout = '10s';
  select array_agg(block_id) into ids from batch_cells where batch_id=b and deleted_at is null;
  -- everything that must not move
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%3$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by batch_id,position)) from batch_molies x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from molies x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_outputs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where id<>all(%4$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x where job_id<>%5$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x), (select md5(string_agg(to_jsonb(x)::text,'' order by lot_id,piece_id)) from weighed_lot_pieces x where piece_id<>all(%3$L::uuid[])))$q$, b, c1, ids, array[p39,p43,p45], p39);
  execute q into snap;

  -- guards
  if (select batch_no||status||total_pieces||coalesce(machine_id::text,'-')||coalesce(recipe_id::text,'-') from batches where id=b and deleted_at is null) is distinct from 'P1032growing36--' or exists (select 1 from batch_continuations where batch_id=b) or (select name from recipes where id=mainrun) is distinct from 'Main Run' then raise exception 'P1032 changed'; end if;
  if (select string_agg(id::text||cycle_no||status,',') from cycles where batch_id=b) is distinct from c1::text||'1completed' or (select output_weight from cycles where id=c1)<>95.345 then raise exception 'C1 changed'; end if;
  if (select count(*) from polish_jobs where id in (p39,p43,p45) and batch_id=b and status='issued' and after_cycle=1)<>3 or (select count(*) from polish_jobs where id in (p43,p45) and merged_into=p39 and deleted_at is not null)<>2 or (select count(*) from polish_job_pieces where job_id=p39 and piece_id=any(ids))<>36 or exists (select 1 from polish_job_pieces where job_id in (p43,p45))
     or exists (select 1 from polish_jobs where batch_id=b and status='issued' and id not in (p39,p43,p45)) then raise exception 'polish jobs changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id join storage_boxes s on s.id=k.box_id where c.batch_id=b and c.deleted_at is null and c.held_at_cycle is null and k.block_no='B'||(20728+c.cell_no) and k.status='in_batch' and k.weight is null
        and s.box_no=case when c.cell_no<=18 then 'PKT-60-A' when c.cell_no<=34 then 'PKT-60-B' else 'PKT-60-C' end)<>36 or (select ct||','||missing from pieces_ct(ids))<>'95.3450,0' then raise exception 'pieces changed %', pieces_ct(ids); end if;

  -- 1. polish back (no weight column and no polish_sends row: that needs a photo), heights after polish per piece
  update polish_job_pieces set height_after=hs[cell_no] where job_id=p39;
  update polish_jobs set status='received', received_at=t, received_by=deena, returned_by=issued_to, notes=concat_ws(' · ',notes,case id when p39 then n39 when p43 then n43 else n45 end) where id in (p39,p43,p45);
  -- 2. C1 history note only
  update cycles set end_remark=concat_ws(' | ',end_remark,nc) where id=c1;
  -- 3. heights, places of the sheet (5-6-7-7-6-5), packet weights in proportion (new lots; the laser weights stay as history)
  perform app_event('measured'), set_config('app.event_note','CUTOVER_BACKLOG: measured per C2 sheet, back from PJ/0039',true);
  update blocks k set height=hs[c.cell_no], size_band_id=coalesce(band_for_height(hs[c.cell_no]),k.size_band_id) from batch_cells c where c.batch_id=b and c.block_id=k.id;
  get diagnostics n = row_count; if n<>36 then raise exception 'measured %', n; end if;
  perform app_event(null), set_config('app.event_note','',true);
  update batch_cells set "row"=-"row", col=-col where batch_id=b;
  update batch_cells c set "row"=g.r, col=g.c from (select row_number() over (order by v.r, x) no, v.r, x c from (values (1,5),(2,6),(3,7),(4,7),(5,6),(6,5)) v(r,k), generate_series(1,v.k) x) g where c.batch_id=b and c.cell_no=g.no;
  for r in select s.id, s.box_no, s.site_id, array_agg(k.id) pcs from blocks k join storage_boxes s on s.id=k.box_id where k.id=any(ids) group by 1,2,3 loop
    perform weigh_lot('backlog', r.id, r.site_id, t, case r.box_no when 'PKT-60-A' then 46.089 when 'PKT-60-B' then 41.828 else 4.938 end, r.pcs);
  end loop;
  -- 4. C2 ready, not started
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  select gen_random_uuid(),b,1,92.855,(select jsonb_object_agg(cell_no::text,hs[cell_no]) from batch_cells where batch_id=b),'[]','[]',t,deena,deena,deena;
  update batches set recipe_id=mainrun, notes=concat_ws(' | ',notes,nb) where id=b;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  if (select count(*) from polish_jobs where id in (p39,p43,p45) and status='received')<>3 or exists (select 1 from polish_job_pieces where job_id=p39 and height_after is null) then raise exception 'CHECK jobs'; end if;
  if (select count(*)<>36 or round(avg(k.height),2)<>1.96 or bool_or(k.status<>'in_batch' or k.box_id is null or piece_at_work(k.id)) from blocks k where k.id=any(ids)) or (select string_agg(z.cnt::text,'-' order by z.rw) from (select "row" rw,count(*) cnt from batch_cells where batch_id=b group by 1) z)<>'5-6-7-7-6-5' or (select ct from pieces_ct(ids))<>92.855 then raise exception 'CHECK pieces %', pieces_ct(ids); end if;
  if batch_weight_now(b) is distinct from 92.855 or (floor_batch_json(b)->>'weight_now')::numeric is distinct from 92.855 or (select count(*)||','||round(avg(value::numeric),2) from jsonb_each_text(batch_now_heights(b)))<>'36,1.96' or (batch_route(b)->>'at') is distinct from 'lab'
     or not jsonb_path_exists(floor_snapshot(), '$.** ? (@.id == "5257d7de-7b3f-4d08-961e-099c4152da4d" && @.weight_now == 92.855)') then raise exception 'CHECK app view %', batch_route(b); end if;
  if (select count(*) from cycles where batch_id=b)<>1 or exists (select 1 from machine_state where batch_id=b) then raise exception 'CHECK C2 started'; end if;
end $$;
commit;

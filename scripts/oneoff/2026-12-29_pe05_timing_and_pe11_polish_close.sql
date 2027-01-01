-- One-off, 29-12-2026 (owner, 18:37 IST): PE05 P1015 C6 resumed 28-12 00:04 (not 00:24) after the DLC break;
-- PJ/0034 + PJ/0035 (31 polished PE26 DEC02-26 seeds) closed, seeds superseded by PE11 P1171. LJ/0050 stays open.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  c05 uuid := 'aa64d318-19f2-4902-89a9-5effe564ecb7'; p1171 uuid := '1bc5a3af-3e48-4777-9a11-eee0a4d91cde'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  pjs uuid[] := array['4911f73b-1220-4861-92ac-b7dfd57751f8','59ddb84a-06de-4635-a4e4-a63b4d9bc373']; sds uuid[]; q text; snap text; snap2 text; jobs0 int; pcs0 int; n int; pcs1 int;
  nt text := 'CUTOVER_BACKLOG: 31 seeds confirmed loaded into PE11 P1171 C1; remaining 3 of 34 pcs still need slice/block mapping from LJ/0050.';
  n05 text := 'CUTOVER_BACKLOG: resume after the DLC break corrected from 28-12 00:24 to 00:04 IST (12:24 AM to 12:04 AM), owner 29-12 18:37 IST';
begin
  set local lock_timeout = '10s';
  select array_agg(piece_id) into sds from polish_job_pieces where job_id=any(pjs);
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>%2$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x where cycle_id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id<>all(%3$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from machines x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from checklist_runs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where id<>all(%4$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x))$q$, p1171, c05, sds, pjs);
  execute q into snap;
  select count(*),sum((select count(*) from polish_job_pieces p where p.job_id=j.id)) into jobs0,pcs0 from polish_jobs j where status='issued' and deleted_at is null;

  -- guards
  if not exists (select 1 from cycles c join machine_state s on s.cycle_id=c.id and s.state='operational' where c.id=c05 and c.batch_id='be0eed3b-c25f-4a30-abca-8a4b0266927a' and c.cycle_no=6 and c.status='running' and c.start_at='2026-12-27 05:50+05:30')
     or (select count(*) from cycle_segments where cycle_id=c05)<>2 or not exists (select 1 from cycle_segments where cycle_id=c05 and seq=1 and end_at='2026-12-27 08:07+05:30' and end_reason='stop')
     or not exists (select 1 from cycle_segments where cycle_id=c05 and seq=2 and start_at='2026-12-28 00:24+05:30' and end_at is null) then raise exception 'PE05 C6 is not as expected'; end if;
  if (select string_agg(job_no||status,',' order by job_no) from polish_jobs where id=any(pjs) and deleted_at is null) is distinct from 'PJ/0034issued,PJ/0035issued' then raise exception 'polish jobs changed'; end if;
  if (select count(*)<>31 or min(seed_no)<>'S20425' or max(seed_no)<>'S20455' or bool_or(status<>'at_polish' or from_batch_id<>'4b73b146-3df7-4e37-a5b8-2cb5dd4cf423' or box_id is not null) from seeds where id=any(sds)) then raise exception 'seeds changed'; end if;
  if (select batch_no||status||total_pieces from batches where id=p1171) is distinct from 'P1171growing34' then raise exception 'P1171'; end if;

  -- 1. PE05: resume time, with the app's own (audited) edit
  perform admin_pause_edit(c05,'resume_at',jsonb_build_object('segment',1,'value','2026-12-28 00:04+05:30','reason',n05));
  update cycle_segments set resume_note='CUTOVER_BACKLOG: resumed 28-12 00:04 IST after the DLC break (sheet: Add 38:10h; first entered as 00:24)' where cycle_id=c05 and seq=2;
  update cycles set start_remark=concat_ws(' · ',start_remark,n05) where id=c05;

  -- 2. the 31 seeds went into PE11 as P1171 (S20511..), so these numbers end here; no weights or heights after polish
  perform set_config('app.event_note',nt||' Superseded by P1171 (S20511-S20544)',true);
  update seeds set status='consumed' where id=any(sds);
  perform set_config('app.event_note','',true);
  update polish_jobs set status='received', received_at=now(), received_by=deena, returned_by=issued_to, notes=concat_ws(' · ',notes,nt) where id=any(pjs);
  update batches set notes=concat_ws(' | ',notes,nt||' PJ/0034 + PJ/0035 closed 29-12, S20425-S20455 superseded by S20511-S20544; LJ/0050 stays open.') where id=p1171;

  -- checks before commit
  if (select string_agg(seq||':'||to_char(start_at at time zone 'Asia/Kolkata','DD HH24:MI')||'-'||coalesce(to_char(end_at at time zone 'Asia/Kolkata','DD HH24:MI'),'open'),' ' order by seq) from cycle_segments where cycle_id=c05) is distinct from '1:27 05:50-27 08:07 2:28 00:04-open' then raise exception 'CHECK PE05 times'; end if;
  if (select status from cycles where id=c05)<>'running' then raise exception 'CHECK PE05 running'; end if;
  if (select count(*) from seeds where id=any(sds) and status='consumed' and weight is null and height is null)<>31 then raise exception 'CHECK seeds'; end if;
  select count(*),sum((select count(*) from polish_job_pieces p where p.job_id=j.id)) into n,pcs1 from polish_jobs j where status='issued' and deleted_at is null;
  if n<>jobs0-2 or pcs1<>pcs0-31 then raise exception 'CHECK polish queue % / %', n, pcs1; end if;
  if (select count(*)<>15 or bool_or(k.status<>'at_laser') from laser_job_inputs i join blocks k on k.id=i.piece_id where i.job_id='bd616e52-f295-4148-a35a-f566d306c276' and i.status='pending') then raise exception 'CHECK LJ/0050'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

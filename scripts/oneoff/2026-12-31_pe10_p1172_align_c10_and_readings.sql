-- One-off, 31-12-2026 (owner): PE10 P1172 is cycle 10 of PE08/APR03-26 (the run name never changes across cycles), not PE10/DEC02-26 C1.
-- Name, cycle number and notes only, plus 7 missing sheet readings. C1-C9 stay on PE08/P00157: no cycle rows are made up here.
-- Sheet 10:00 (941 C, 8500 W) is not entered: it is the app's own 10:05 reading (942 C, 8500 W, same person).
-- Run first as a dry run: the same block with a raise exception as its last line.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe10 uuid := 'a44d494c-6c40-4095-a77f-1f39ef746369'; pe08 uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02'; bat uuid := '0b2e7aa4-8a95-4fdb-8fca-3e052b794453'; cyc uuid := '7828c938-ae45-4e22-a04d-c66aaa082468';
  old uuid := 'fd103963-5d46-4d5e-8e08-a679e18b9908'; gopal uuid := '062c1929-d50e-4b95-b2fd-3dbe9705e3c0'; sharad uuid := '66a4f504-7ac4-4532-8e4d-33ddd2f77f88';
  live uuid[] := array['bca855ea-3e17-4678-852c-e0764abcef7e','94a180c2-f412-4ef2-81cd-97dde2f2ad2d']::uuid[];
  rd jsonb; rid uuid; mine uuid[] := '{}'; n0 int; q text; snap text; snap2 text;
begin
  set local lock_timeout = '10s';
  -- everything that must not move (of P1172 and its cycle: all but the name, number and notes)
  q := format($q$select concat_ws('|',
    (select md5(string_agg((case when id=%1$L then to_jsonb(x)-'ident_machine_id'-'ident_run'-'notes'-'updated_at'-'updated_by' else to_jsonb(x) end)::text,'' order by id)) from batches x),
    (select md5(string_agg((case when id=%2$L then to_jsonb(x)-'cycle_no'-'run_no'-'start_remark'-'updated_at'-'updated_by' else to_jsonb(x) end)::text,'' order by id)) from cycles x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where cycle_id is distinct from %2$L or id=any(%3$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by cycle_id,cell_id)) from cycle_cell_heights x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x))$q$, bat, cyc, live);
  execute q into snap;

  if not exists (select 1 from batches where id=bat and batch_no='P1172' and status='growing' and ident_machine_id=pe10 and ident_run='DEC02-26')
     or not exists (select 1 from cycles where id=cyc and batch_id=bat and machine_id=pe10 and cycle_no=1 and run_no='PE10/DEC02-26' and status='running' and start_remark is null) then raise exception 'P1172 is not as checked'; end if;
  if exists (select 1 from batches where ident_machine_id=pe08 and ident_run='APR03-26' and deleted_at is null) then raise exception 'PE08 APR03-26 is taken'; end if;
  select count(*) into n0 from readings where cycle_id=cyc and deleted_at is null;
  if (select count(*) from readings where id=any(live) and cycle_id=cyc and deleted_at is null)<>2 then raise exception 'the 2 live readings'; end if;

  -- 1. name and cycle number
  update batches set ident_machine_id=pe08, ident_run='APR03-26', notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: C10 start heights, grid 3-4-3: 4.93, 4.89, 4.93 / 4.84, 4.71, 4.73, 4.86 / 4.95, 4.90, 4.92; avg 4.866 mm. C1-C9 history lives on PE08/P00157.') where id=bat;
  update cycles set cycle_no=10, run_no='PE08/APR03-26', start_remark='CUTOVER_BACKLOG: Renamed from PE10/DEC02-26 C1 to PE08/APR03-26 C10 per sheet & SOP; C1-C9 history lives on PE08/P00157. Sheet wt 232.245 ct (app 232.240 ct), sheet avg ht 4.86 mm (app 4.87 mm), Center-Teen Line Belt, recipe M-1, PLR 0.0072->0.0142 (38m, 0.18 mTorr/min). Sheet start 01:20 IST (app 01:24).' where id=cyc;

  -- 2. sheet readings, 31-12 IST
  for rd in select value from jsonb_array_elements('[
      {"at":"01:20","temp":731,"power":8000,"ref_power":0,"plenum":20,"plenum_set":20,"who":"Gopal","x":" · M-1"},
      {"at":"02:42","temp":816,"power":8000,"ref_power":20,"plenum":5,"plenum_set":5,"who":"Gopal"},
      {"at":"04:55","temp":891,"power":8500,"ref_power":20,"plenum":5,"plenum_set":5,"who":"SP"},
      {"at":"07:31","temp":924,"power":8500,"ref_power":20,"plenum":5,"plenum_set":5,"who":"SP"},
      {"at":"12:00","temp":950,"power":8500,"ref_power":30,"plenum":5,"plenum_set":5,"who":"sd"},
      {"at":"13:24","temp":952,"power":8500,"ref_power":0,"plenum":5,"plenum_set":5,"who":"sd"},
      {"at":"15:21","temp":955,"power":8500,"ref_power":10,"plenum":5,"plenum_set":5,"who":"sd"}]'::jsonb) loop
    if exists (select 1 from readings where machine_id=pe10 and deleted_at is null and abs(extract(epoch from taken_at-('2026-12-31T'||(rd->>'at')||':00+05:30')::timestamptz))<600) then raise exception 'a reading near % is there already', rd->>'at'; end if;
    rid := gen_random_uuid(); mine := mine||rid;
    perform floor_reading_add((rd-'at'-'who'-'x')||jsonb_build_object('reading_id',rid,'machine_id',pe10,'record_type','hourly','chamber',100,'chamber_set',100,
      'taken_at','2026-12-31T'||(rd->>'at')||':00+05:30','remark','CUTOVER_BACKLOG: sheet · sign '||(rd->>'who')||coalesce(rd->>'x','')),now());
    if rd->>'who' in ('sd','Gopal') then update readings set created_by=case rd->>'who' when 'sd' then sharad else gopal end where id=rid; end if;
  end loop;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  if (select array_agg(id) from cycles where machine_id=pe10 and status='running' and deleted_at is null) is distinct from array[cyc] or not exists (select 1 from machine_state where machine_id=pe10 and state='operational' and batch_id=bat and cycle_id=cyc) then raise exception 'CHECK the running cycle'; end if;
  if (select count(*)<>10 or min(k.block_no)<>'B23823' or max(k.block_no)<>'B23832' or bool_or(k.status<>'in_batch') or round(avg(c.start_height),3)<>4.866 from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bat) then raise exception 'CHECK blocks'; end if;
  if (select status from batches where id=old)<>'completed' or (select count(*) from cycles where batch_id=old and status='completed' and deleted_at is null)<>9 or (select count(*) from cycles where batch_id=bat)<>1 then raise exception 'CHECK PE08/P00157'; end if;
  if (select count(*) from readings where cycle_id=cyc and deleted_at is null)<>n0+7 or (select count(*)<>7 or sum(temp)<>6219 or sum(power)<>58500 or sum(ref_power)<>100 or bool_or(source<>'from_sheet' or chamber<>100 or cycle_id is distinct from cyc) from readings where id=any(mine)) then raise exception 'CHECK readings'; end if;
  if exists (select 1 from readings where cycle_id=cyc and deleted_at is null group by date_trunc('minute',taken_at) having count(*)>1) then raise exception 'CHECK double reading'; end if;
end $$;
commit;

-- 29-12-2026: PE02 SEP02-26 created, C1 + C2 backfilled from the sheets, Cycle 3 LIVE on PE02 from 28-12 03:50 IST with its 13 readings (owner request, one transaction). CUTOVER_BACKLOG.
--  · 28 new seeds from PE18/P00320 (PE18 JUN03-26, seeds removed from CH_494): 33.585 ct, 0.68 mm. Status in_batch (25 are growing, 3 held), so never loose stock; the C1 weight of each stays in piece_events
--  · 3 of 28 did not go into C3 (which ones is not known): cells 26-28 held at cycle 3. The other 25 get the C3 start: 97.970 / 25 = 3.9188 ct, 2.82 mm, rows 3-5-6-6-5
--  · C1 / C2 run hours are the sheet's (175:46, 136:58); the given dates make 176:16 and 130:30. C1 end height is not known
--  · laser / polish between C1-C2 and C2-C3 is not recorded: no job is made up, the weight going into C3 is a "Same batch" record (batch_continuations)
--  · pre-leak has no time on the sheet, so it is in the start remark, not in cycle_leak_tests. SP / sd are not matched to a person: kept as written in the reading remark
--  · avg_batch_height = height going in, avg_growth = height coming out (cycle_recalc)
--  · PE18/P00320, CH_494, P1157 and its logs, PKT-47, recipes and every other batch untouched
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe02 uuid := '3a06afec-488f-4afa-b999-194f1530ee14'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  src uuid := '7fe8490b-0e26-4f8a-b713-2a7be086e597'; ch494 uuid := '0b5f4e6b-bdf6-4394-b18d-0902639f6e11'; p1157 uuid := '3abb39ec-6c46-41b4-97ca-294dc044329a';
  gopal uuid := '062c1929-d50e-4b95-b2fd-3dbe9705e3c0'; rajesh uuid := '9eb5c397-424e-49fa-b07c-748bf896a3a1';
  bid uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid(); no text; t timestamptz := now();
  v_start timestamptz := '2026-12-28 03:50+05:30'; rws int[] := array[3,5,6,6,5]; moly text := '4mm Flat 80Ø / 4/0.5(35)/64Ø';
  st machine_state; rd jsonb; rid uuid; sd uuid; sn bigint; i int; rw int; k int; w numeric; j jsonb; q text; snap text; snap2 text;
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where batch_id is distinct from %1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id not in (select seed_id from batch_cells where batch_id=%1$L)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where cycle_id in (select id from cycles where batch_id=%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from machine_state_log x where batch_id=%2$L))$q$, bid, p1157);
  execute q into snap;

  -- guards
  select * into st from machine_state where machine_id=pe02 for update;
  if st.state<>'prep_needed' or st.batch_id is not null or st.cycle_id is not null or exists (select 1 from cycles where machine_id=pe02 and status='running' and deleted_at is null) then raise exception 'PE02 is % (batch %)', st.state, st.batch_id; end if;
  if v_start < (select max(end_at) from cycles where machine_id=pe02 and deleted_at is null) then raise exception 'start before the last PE02 cycle ended'; end if;
  if exists (select 1 from cycles where machine_id=pe02 and deleted_at is null and ((start_at<'2026-09-09 16:08+05:30' and end_at>'2026-09-02 07:52+05:30') or (start_at<'2026-10-19 15:30+05:30' and end_at>'2026-10-14 05:00+05:30'))) then raise exception 'C1 / C2 overlap another PE02 cycle'; end if;
  if exists (select 1 from batches where ident_machine_id=pe02 and ident_run='SEP02-26') then raise exception 'PE02 SEP02-26 exists already'; end if;
  if (select batch_no||status from batches where id=src and deleted_at is null) is distinct from 'PE18/P00320completed' or (select chocolate_no||batch_id from chocolates where id=ch494) is distinct from 'CH_494'||src then raise exception 'seed source changed'; end if;
  if (select name from recipes where id=main_run and deleted_at is null) is distinct from 'Main Run' then raise exception 'Main Run'; end if;
  if exists (select 1 from cycle_stages where machine_id=pe02 and cycle_id is null and deleted_at is null) or exists (select 1 from cycle_leak_tests where machine_id=pe02 and cycle_id is null and deleted_at is null) then raise exception 'PE02 has loose prep logs'; end if;

  -- 1. batch
  no := 'P' || next_number('batch_no');
  insert into batches(id,batch_no,machine_id,site_id,recipe_id,start_type,moly_stacking_text,no_of_moly,seed_size,holder_size,notes,total_pieces,total_weight,loaded_at,status,seed_make,ident_machine_id,ident_run,layout,layout_version)
  values (bid,no,pe02,site,main_run,'batch',moly,2,10,80,
    'CUTOVER_BACKLOG: C3 running live since 2026-12-28 03:50 AM IST; sheet recipe M-1 (using default Main Run); C1 seed source PE18/P00320 (PE18 JUN03-26, CH_494 seed remove); 3 pcs dropped/held between C2 (28 pcs) and C3 (25 pcs); weight dropped 135.145 -> 97.970 ct and height 3.14 -> 2.82 mm via unlogged laser/polish between C2 and C3; Microscope Gopal, Window/Chamber/Moly SM, Layout Gopal, Condition sd., Final Approved Gopal. Left P1157 audit logs untouched.',
    25,33.585,'2026-09-02 07:52+05:30','growing','MSV',pe02,'SEP02-26',jsonb_build_object('off','[]'::jsonb,'rows',to_jsonb(rws),'size',10),1);

  -- 2. the 28 seeds of C1
  perform set_config('app.event_note','CUTOVER_BACKLOG: seed removed from PE18/P00320 (PE18 JUN03-26, CH_494), C1 start of PE02 SEP02-26',true);
  for i in 1..28 loop
    w := case when i<28 then 1.1995 else 33.585-27*1.1995 end;
    sn := next_number('barcode_seed');
    insert into seeds(seed_no,barcode,lot_no,site_id,size_band_id,weight,height,status,origin,from_batch_id)
    values ('S'||sn,'1'||lpad(sn::text,9,'0'),'PE18/JUN03-26 seed remove',site,band_for_height(0.68),w,0.68,'available','slice',src) returning id into sd;
    if i<=25 then
      select z.r,z.c into rw,k from (select r,c,row_number() over (order by r,c) n from generate_series(1,5) r cross join lateral generate_series(1,rws[r]) c) z where z.n=i;
    else rw := 6; k := i-25; end if;
    insert into batch_cells(batch_id,cell_no,"row",col,piece_type,seed_id,start_weight,start_height,x_mm,y_mm)
    values (bid,i,rw,k,'seed',sd,w,0.68,case when i<=25 then (k-(rws[rw]+1)/2.0)*10.5 end,case when i<=25 then (rw-3)*10.5 end);
    update seeds set status='in_batch' where id=sd;
  end loop;
  if (select sum(start_weight) from batch_cells where batch_id=bid)<>33.585 then raise exception 'C1 seed weight'; end if;

  -- 3. C1 + C2
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,run_hours,weight_entering,output_weight,net_weight,avg_batch_height,avg_growth,net_height,avg_growth_rate,start_remark,end_remark) values
    (c1,bid,pe02,site,1,'SEP02-26','batch','2026-09-02 07:52+05:30',t,'2026-09-09 16:08+05:30',t,'completed',false,'pieces',175.77,33.585,95.230,61.645,0.68,null,null,null,
     'CUTOVER_BACKLOG: C1 Main Run; Top Moly 5.0mm 4.0/0.5(48) 80/60 9mm; Seed source PE18/P00320 (PE18 JUN03-26, 28 seeds from CH_494); Approved SD','CUTOVER_BACKLOG: 28 pcs; run hours 175:46 as on the sheet (the dates make 176:16)'),
    (c2,bid,pe02,site,2,'SEP02-26','batch','2026-10-14 05:00+05:30',t,'2026-10-19 15:30+05:30',t,'completed',false,'pieces',136.97,75.385,135.145,59.760,1.84,3.14,1.30,round(1300/136.97,2),
     'CUTOVER_BACKLOG: C2 Re growth 1 (1.31 mm growth, 9.60 um/hr); Top Moly 4mm Flat 80Ø / 4/0.5(45)/64Ø 8mm; Start Gopal, Close sd.','CUTOVER_BACKLOG: 28 pcs; run hours 136:58 as on the sheet (the dates make 130:30)');
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c1,id,0.68 from batch_cells where batch_id=bid;
  insert into cycle_cell_heights(cycle_id,cell_id,start_height,final_height) select c2,id,1.84,3.14 from batch_cells where batch_id=bid;

  -- 4. 25 pieces go on, 3 held
  update batch_cells set held_at_cycle=3, hold_reason='CUTOVER_BACKLOG: held/dropped between C2 (28 pcs) and C3 (25 pcs); which 3 pieces is not on the sheet' where batch_id=bid and cell_no>25;
  perform set_config('app.event_note','CUTOVER_BACKLOG: C3 start of PE02 SEP02-26 (97.970 ct / 25 pcs, avg 2.82 mm)',true);
  update batch_cells set start_weight=3.9188, start_height=2.82 where batch_id=bid and held_at_cycle is null;
  update seeds s set weight=3.9188, height=2.82, size_band_id=coalesce(band_for_height(2.82),size_band_id) from batch_cells c where c.batch_id=bid and c.held_at_cycle is null and s.id=c.seed_id;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  values (gen_random_uuid(),bid,2,97.970,(select jsonb_object_agg(g::text,2.82) from generate_series(1,25) g),
    (select jsonb_agg(jsonb_build_object('cell_no',g,'reason','CUTOVER_BACKLOG: held/dropped between C2 and C3')) from generate_series(26,28) g),'[]',v_start,deena,deena,deena);
  if batch_weight_now(bid) is distinct from 97.970 then raise exception 'weight now %', batch_weight_now(bid); end if;
  if (select count(*)<>25 or sum(value::numeric)<>70.50 from jsonb_each_text(batch_now_heights(bid))) then raise exception 'heights now'; end if;

  -- 5. cycle 3 live
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,late_start_reason,start_remark,started_by,weight_entering,is_final)
  values (c3,bid,pe02,site,3,'SEP02-26','batch',v_start,t,'CUTOVER_BACKLOG: entered from the paper Main Sheet',
    'CUTOVER_BACKLOG: Sheet recipe M-1 (using default Main Run); MSV; Gopal/SM/sd. · 25 pcs, 97.970 ct, avg 2.82 mm · Moly '||moly||' · Pre-leak 0.0032 -> 0.0090 (26 min, rate 0.22 mTorr/min)',deena,97.970,false);
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c3,id,start_height from batch_cells where batch_id=bid and held_at_cycle is null;
  perform floor_set_state(pe02,'operational',v_start,bid,c3,st.checklist_run_id);
  for rd in select value from jsonb_array_elements('[
      {"at":"28T03:50","h":"0.00", "temp":862,"power":7500,"ref_power":72, "chamber_set":100,"chamber":100,"plenum_set":40,   "plenum":40,   "who":"Gopal"},
      {"at":"28T05:10","h":"1.33", "temp":914,"power":7800,"ref_power":132,"chamber_set":100,"chamber":100,"plenum_set":40,   "plenum":40,   "who":"SP"},
      {"at":"28T07:05","h":"3.23", "temp":916,"power":7800,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":40.19,"plenum":40,   "who":"Gopal"},
      {"at":"28T11:00","h":"7.08", "temp":919,"power":7800,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":55,   "plenum":55,   "who":"sd"},
      {"at":"28T13:40","h":"9.80", "temp":932,"power":7800,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":55,   "plenum":55,   "who":"sd"},
      {"at":"28T16:19","h":"12.43","temp":944,"power":7800,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":55,   "plenum":55,   "who":"sd"},
      {"at":"28T17:38","h":"13.77","temp":956,"power":7800,"ref_power":108,"chamber_set":95, "chamber":95, "plenum_set":55,   "plenum":55,   "who":"sd"},
      {"at":"28T21:43","h":"17.83","temp":972,"power":7800,"ref_power":108,"chamber_set":95, "chamber":95, "plenum_set":60,   "plenum":60,   "who":"Rajesh"},
      {"at":"28T23:49","h":"19.83","temp":980,"power":7800,"ref_power":108,"chamber_set":95, "chamber":95, "plenum_set":60,   "plenum":60,   "who":"Rajesh"},
      {"at":"29T01:25","h":"21.52","temp":981,"power":7800,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":60,   "plenum":60,   "who":"SP"},
      {"at":"29T03:31","h":"23.60","temp":974,"power":7600,"ref_power":120,"chamber_set":95, "chamber":95, "plenum_set":62,   "plenum":62,   "who":"SP"},
      {"at":"29T05:31","h":"25.62","temp":972,"power":7600,"ref_power":96, "chamber_set":95, "chamber":95, "plenum_set":63,   "plenum":63,   "who":"SP"},
      {"at":"29T07:29","h":"27.57","temp":966,"power":7468,"ref_power":96, "chamber_set":95, "chamber":95, "plenum_set":64,   "plenum":63.75,"who":"SP"}]'::jsonb) loop
    rid := gen_random_uuid();
    perform floor_reading_add((rd-'at'-'h'-'who')||jsonb_build_object('reading_id',rid,'machine_id',pe02,'record_type','hourly','taken_at','2026-12-'||(rd->>'at')||':00+05:30','remark','Run hrs '||(rd->>'h')||' · '||(rd->>'who')||' (sheet)'),t);
    if rd->>'who' in ('Gopal','Rajesh') then update readings set created_by=case rd->>'who' when 'Gopal' then gopal else rajesh end where id=rid; end if;
  end loop;

  -- checks before commit
  if not exists (select 1 from machine_state where machine_id=pe02 and state='operational' and batch_id=bid and cycle_id=c3 and since=v_start) then raise exception 'CHECK PE02 not running'; end if;
  if (select string_agg(cycle_no||status,',' order by cycle_no) from cycles where batch_id=bid) is distinct from '1completed,2completed,3running' or (select weight_entering from cycles where id=c3)<>97.970 then raise exception 'CHECK cycles'; end if;
  if (select count(*) from cycle_segments where cycle_id=c3 and start_at=v_start and end_at is null)<>1 then raise exception 'CHECK segment'; end if;
  if (select count(*)<>13 or sum(temp)<>12288 or sum(power)<>100368 or sum(ref_power)<>1440 or sum(plenum)<>708.75 or min(taken_at)<>v_start or max(taken_at)<>'2026-12-29 07:29+05:30' from readings where cycle_id=c3 and source='from_sheet') then raise exception 'CHECK readings'; end if;
  if (select count(*)<>25 or sum(c.start_weight)<>97.970 or avg(c.start_height)<>2.82 or sum(s.weight)<>97.970 from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=bid and c.held_at_cycle is null and s.status='in_batch') or (select count(*) from batch_cells where batch_id=bid and held_at_cycle=3)<>3 then raise exception 'CHECK pieces'; end if;
  if (select string_agg(n::text,'-' order by r) from (select "row" r,count(*) n from batch_cells where batch_id=bid and held_at_cycle is null group by 1) z) is distinct from '3-5-6-6-5' then raise exception 'CHECK layout'; end if;
  if (select count(*)<>28 or bool_or(s.status='available' or s.box_id is not null) from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=bid and s.from_batch_id=src) or (select count(*) from seeds where from_batch_id=src)<>28 then raise exception 'CHECK seed source'; end if;
  if (select count(*)<>28 or sum(e.weight)<>33.585 from piece_events e join batch_cells c on c.seed_id=e.piece_id where c.batch_id=bid and e.event_type='created') then raise exception 'CHECK C1 weights'; end if;
  j := floor_batch_json(bid);
  if j->>'recipe'<>'Main Run' or (j->>'cycles_done')::int<>2 or (j->>'weight_now')::numeric is null or (j#>>'{continued,weight}')::numeric<>97.970 or jsonb_array_length(j->'cells')<>25 then raise exception 'CHECK app view %', j-'cells'; end if;
  if (select count(*) from recipes)<>5 then raise exception 'CHECK recipes'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

-- 26-12-2026: P1144 (PE25 SEP01-26) history C1-C4, laser LJ/0045 closed, duplicate P1062 retired, Cycle 5 LIVE on PE25 from 07:10 IST (owner request, one transaction). CUTOVER_BACKLOG.
--  · C2 / C3 end dates are not on the sheet: the owner's placeholders (20-10, 30-11) are saved and marked so in the remarks; run hours stay empty
--  · C3 out = 145.990 ct as given = the weight of the 31 pcs that went into C4 (8 of 39 on hold), so no net weight is saved for C3; C1 out is not known
--  · avg_batch_height = height going in, avg_growth = height coming out (cycle_recalc)
--  · C4 output becomes 'pieces' and CH_1099 'consumed' (separated at the laser, as LJ/0059 / P1158); the loss 116.695 ct includes the 21 slices in P1155 (23.845 ct)
--  · LJ/0045 return time is not recorded: saved as the C5 start (07:10). No new recipe: the existing Main Run is used
--  · the readings are entered by Deenanath (audit_log); created_by = the person on the sheet
--  · PE26, P1134, P1155 and every other batch, machine and job untouched
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bid uuid := '0e14a04a-7fab-4be2-9aaa-f67476e7658a'; dup uuid := '7bdb2abf-ab14-4a75-8786-d2a98ab63b66'; pe25 uuid := '5bbad575-8915-4880-9f05-9797321122ea'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  c4 uuid := 'cdda89fc-a852-4bfe-9c36-61e1e9ba6bfc'; ch uuid := 'c6644aec-7bdc-4f6b-b1fb-39d5dc50b0fd'; lj uuid := '52958f51-3b9c-4edd-a6bc-ec0a1fa37fa9'; li uuid := 'b3410963-4c64-4a24-8298-f8278e70e13f';
  main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; jay uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  gopal uuid := '062c1929-d50e-4b95-b2fd-3dbe9705e3c0'; sharad uuid := '66a4f504-7ac4-4532-8e4d-33ddd2f77f88';
  m_bot uuid := '2b58510e-7f38-48f0-940e-601d8364195c'; m_top uuid := 'b83f6acd-ce25-4995-a995-3bd25c544799';   -- G/64/4 0.5 (G40), F/80/4
  c5 uuid := gen_random_uuid(); v_start timestamptz := '2026-12-26 07:10+05:30'; t timestamptz := now(); rws int[] := array[4,5,6,6,6,4];
  st machine_state; r record; rd jsonb; rid uuid; q text; snap text; snap2 text; n int;
begin
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where batch_id is distinct from %1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>%3$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id not in (select block_id from batch_cells where batch_id in (%1$L,%2$L) and block_id is not null)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id<>%4$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where job_id<>%4$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_outputs x where job_id<>%4$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from molies x), (select md5(string_agg(to_jsonb(x)::text,'' order by batch_id,position)) from batch_molies x where batch_id<>%1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x where batch_id is null or batch_id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x where batch_id is null or batch_id not in (%1$L,%2$L)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where taken_at>'2026-12-15' and cycle_id is distinct from %5$L), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x where machine_id<>%6$L))$q$,
    bid, dup, ch, lj, c5, pe25);
  execute q into snap;

  -- guards
  select * into st from machine_state where machine_id=pe25 for update;
  if st.state<>'available' or st.batch_id is not null or exists (select 1 from cycles where machine_id=pe25 and status='running' and deleted_at is null) then raise exception 'PE25 is %', st.state; end if;
  if st.checklist_run_id is null or (select status from checklist_runs where id=st.checklist_run_id) is distinct from 'completed' then raise exception 'cleaning not done'; end if;
  if v_start < (select max(end_at) from cycles where machine_id=pe25 and deleted_at is null) then raise exception 'start before the last PE25 cycle ended'; end if;
  if (select count(*) from cycles where batch_id=bid)<>1 or (select status||cycle_no||output_type||output_weight from cycles where id=c4) is distinct from 'completed1chocolate339.385' then raise exception 'P1144 cycle changed'; end if;
  if (select status||current_weight from chocolates where id=ch) is distinct from 'at_laser339.385' then raise exception 'CH_1099 changed'; end if;
  if (select status from laser_jobs where id=lj)<>'issued' or (select count(*) from laser_job_inputs where job_id=lj)<>1 or (select status from laser_job_inputs where id=li)<>'pending' or exists (select 1 from laser_job_outputs where job_id=lj) then raise exception 'LJ/0045 changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.held_at_cycle is null and k.status='in_batch' and k.box_id is null)<>31 or (select count(*) from batch_cells where batch_id=bid)<>31 then raise exception 'P1144 pieces changed'; end if;
  if (select status from batches where id=dup and deleted_at is null) is distinct from 'growing' or exists (select 1 from cycles where batch_id=dup) or exists (select 1 from laser_jobs where batch_id=dup) or exists (select 1 from polish_jobs where batch_id=dup)
     or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=dup and k.status='in_batch' and k.box_id is null)<>31 or (select count(*) from batch_cells where batch_id=dup)<>31
     or exists (select 1 from batch_cells a join batch_cells b on b.block_id=a.block_id and b.batch_id<>dup where a.batch_id=dup) then raise exception 'P1062 changed'; end if;
  if (select string_agg(stage,',' order by at) from cycle_stages where batch_id=dup and cycle_id is null and deleted_at is null) is distinct from 'chamber_load,condition_check,o2_treatment,o2_treatment' or (select count(*) from cycle_leak_tests where batch_id=dup and phase='pre' and cycle_id is null)<>1 then raise exception 'prep logs changed'; end if;
  if not moly_is_free(m_bot,bid) or not moly_is_free(m_top,bid) then raise exception 'moly in use'; end if;

  -- 1. prep logs: P1062 -> P1144 (the start below puts them on cycle 5)
  update cycle_stages set batch_id=bid where batch_id=dup and cycle_id is null;
  update cycle_leak_tests set batch_id=bid where batch_id=dup and cycle_id is null;

  -- 2. retire the duplicate P1062 and its 31 rows
  perform set_config('app.event_note','CUTOVER_BACKLOG: duplicate piece of P1062 (= P1144, PE25 SEP 01-26), removed',true);
  update blocks set status='consumed', deleted_at=t where id in (select block_id from batch_cells where batch_id=dup);
  update batch_cells set deleted_at=t where batch_id=dup;
  update batches set status='cancelled', deleted_at=t, notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: Duplicate of P1144 (PE25 SEP 01-26 C4 start); prep logs moved to P1144') where id=dup;

  -- 4. history: the saved cycle becomes C4, C1-C3 added
  update cycles set cycle_no=4, start_at='2026-12-02 21:42+05:30', weight_entering=145.990, net_weight=193.395, avg_batch_height=2.74, avg_growth=5.60, net_height=2.86, output_type='pieces',
    start_remark='CUTOVER_BACKLOG: C4 (8 pcs on Hold; sheet recipe P-1; Moly 4mm Flat 80Ø + 4.0/0.5(55) 70Ø) · 31 pcs' where id=c4;
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,output_weight,weight_entering,net_weight,avg_batch_height,avg_growth,net_height,run_hours,start_remark,end_remark) values
    (gen_random_uuid(),bid,pe25,site,1,'SEP01-26','batch','2026-09-27 07:04+05:30',t,'2026-09-28 07:13+05:30',t,'completed',false,'chocolate',null,47.295,null,0.58,null,null,24.08,
     'CUTOVER_BACKLOG: 24:05 hrs, Plasma shift; MSV; PE-19-Apr-01-26 (23 pc) + PE02-Dec-01-26 (16 pc); sheet recipe P-1; Moly 5mm Flat 80Ø + 4.0/0.5(55) 70Ø · 39 pcs','CUTOVER_BACKLOG: Plasma shift, no weight or height taken'),
    (gen_random_uuid(),bid,pe25,site,2,'SEP01-26','batch','2026-09-28 16:50+05:30',t,'2026-10-20 00:00+05:30',t,'completed',false,'chocolate',102.060,47.295,54.765,0.58,1.44,0.86,null,
     'CUTOVER_BACKLOG: Add Hrs 24:05; MSV; sheet recipe P-1; Moly 5mm Flat 90Ø + 4/0.5/55/80Ø · 39 pcs','CUTOVER_BACKLOG: end date is a placeholder (not on the sheet)'),
    (gen_random_uuid(),bid,pe25,site,3,'SEP01-26','batch','2026-10-24 06:50+05:30',t,'2026-11-30 00:00+05:30',t,'completed',false,'chocolate',145.990,102.060,null,1.44,2.74,1.30,null,
     'CUTOVER_BACKLOG: 2 pcs dots; MSV; sheet recipe P-1; Moly 5mm Flat 80Ø + 4.0/0.5(55) 70Ø + 1.5mm flat spacer · 39 pcs','CUTOVER_BACKLOG: end date is a placeholder (not on the sheet) · 145.990 ct is the C4 start weight (31 pcs; 8 of 39 went on Hold)');

  -- 3. + 5. laser return: CH_1099 separated, 31 measured pieces, rows 4-5-6-6-6-4 (rowSlots, 10 + 0.5 mm)
  update laser_job_inputs set status='received', received_at=v_start, received_by=deena, returned_by=jay, mode='separate' where id=li;
  perform set_config('app.event_note','Back from LJ/0045, separated and measured for C5 (222.690 ct) · CUTOVER_BACKLOG',true);
  update chocolates set status='consumed', current_weight=0 where id=ch;
  update batch_cells set "row"=100+cell_no, col=100 where batch_id=bid;
  for r in
    with v(sr,l,w,h,ct) as (values
      (1,9.95,9.82,4.35,7.465),(2,10.08,9.97,4.29,7.570),(3,8.82,8.31,4.26,5.080),(4,10.13,9.94,4.33,7.470),
      (5,9.74,9.45,4.28,6.790),(6,9.57,9.13,4.22,6.390),(7,10.31,9.85,4.19,7.500),(8,9.86,9.67,4.20,7.070),(9,9.57,9.56,4.28,6.850),
      (10,10.76,10.63,4.26,8.120),(11,10.15,10.11,4.24,7.580),(12,10.75,10.41,4.20,7.940),(13,10.49,10.15,4.03,7.240),(14,9.81,9.80,4.17,7.040),(15,10.54,10.16,4.25,8.050),
      (16,9.54,9.46,4.29,6.750),(17,9.99,9.77,4.20,7.230),(18,9.93,9.60,4.20,6.540),(19,10.03,9.99,4.11,7.210),(20,10.59,10.46,4.14,7.890),(21,10.11,9.80,4.27,7.390),
      (22,9.14,8.75,4.30,5.970),(23,9.69,9.66,4.28,7.030),(24,10.37,10.07,4.21,7.750),(25,9.91,9.88,4.20,7.240),(26,9.87,9.51,4.23,6.990),(27,9.47,8.71,4.27,6.020),
      (28,10.23,9.98,4.32,7.420),(29,10.42,10.20,4.31,8.050),(30,9.77,9.73,4.31,7.580),(31,10.05,9.73,4.39,7.150)),
    s as (select row_number() over (order by rw,k)::int sr, rw, k, rws[rw] m from generate_series(1,6) rw cross join lateral generate_series(1,rws[rw]) k)
    select v.*, s.rw::int rw, (6-s.m)/2+s.k cl, (s.k-1-(s.m-1)/2.0)*10.5 x, (s.rw-3.5)*10.5 y, c.id cell, c.block_id, k.block_no
      from v join s using (sr) join batch_cells c on c.batch_id=bid and c.cell_no=v.sr join blocks k on k.id=c.block_id order by v.sr
  loop
    update batch_cells set "row"=r.rw, col=r.cl, x_mm=r.x, y_mm=r.y, start_weight=r.ct, start_length=r.l, start_width=r.w, start_height=r.h where id=r.cell;
    update blocks set weight=r.ct, length=r.l, width=r.w, height=r.h where id=r.block_id;
    insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no,weight,length,width,height,height_before)
    values (lj,li,'cell_piece','block',r.block_id,r.block_no,r.sr,r.ct,r.l,r.w,r.h,5.60);
  end loop;
  perform set_config('app.event_note','',true);
  perform laser_job_totals(lj,v_start);
  update laser_jobs set output_weight=222.690, loss_weight=116.695, loss_pct=34.38,   -- bulk weight, not the row sum
    notes=concat_ws(' · ',notes,'CUTOVER_BACKLOG: Laser completed prior to C5 start; 21 slices already used on P1155 · 31 pcs, avg 4.2445 mm, row sum 222.365 ct · return time not recorded, saved as the C5 start') where id=lj;

  -- 6. batch + cycle 5 live
  if batch_weight_now(bid) is distinct from 222.690 then raise exception 'weight now %', batch_weight_now(bid); end if;
  if (select count(*)<>31 or sum(value::numeric)<>131.58 from jsonb_each_text(batch_now_heights(bid))) then raise exception 'heights now %', batch_now_heights(bid); end if;
  update batches set machine_id=pe25, status='growing', recipe_id=main_run, seed_make='MSV', seed_size=10, holder_size=80, no_of_moly=2, moly_stacking_text='4mm Flat 80Ø + 4.0/0.5/40/64Ø', treatment_time='7:45 + 7:45 mins',
    layout=jsonb_build_object('rows',to_jsonb(rws),'size',10), total_pieces=31, total_weight=47.295, loaded_at='2026-09-27 07:04+05:30',
    notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: C1-C4 from the sheets, C5 live on PE25 from 26-12-2026 07:10. C1-C3 with 39 pcs, 8 on Hold before C4 (no piece records). C5: bulk 222.690 ct, row sum 222.365 ct, avg 4.2445 mm, 4-5-6-6-6-4 on 80Ø. Ref 00198') where id=bid;
  insert into batch_molies(batch_id,moly_id,position) values (bid,m_bot,1),(bid,m_top,2);
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,late_start_reason,start_remark,started_by,weight_entering,is_final)
  values (c5,bid,pe25,site,5,'SEP01-26','batch',v_start,t,'CUTOVER_BACKLOG: entered from the paper Main Sheet',
    'CUTOVER_BACKLOG: Center Belt; Seed side Growing; Sheet recipe P-4 (using default Main Run); Ref 00198; Gopal & SP · 31 pcs, 222.690 ct, avg 4.2445 mm · Moly 4mm Flat 80Ø + 4.0/0.5/40/64Ø · Treatment 7:45 + 7:45 mins · Pre-leak 0.0198 -> 0.0265 (26 min, rate 0.25)',
    deena,222.690,false);
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c5,id,start_height from batch_cells where batch_id=bid;
  insert into cycle_molies(cycle_id,moly_id,position) values (c5,m_bot,1),(c5,m_top,2);
  perform floor_set_state(pe25,'operational',v_start,bid,c5,st.checklist_run_id);

  for rd in select value from jsonb_array_elements('[
      {"at":"07:10","temp":907,"power":7500,"plenum_set":5,"plenum":768,"h":"0.00","who":"Gopal"},
      {"at":"09:11","temp":920,"power":7500,"plenum_set":5,"h":"2.02","who":"Sharad"},
      {"at":"11:12","temp":930,"power":7500,"plenum_set":3,"h":"4.03","who":"Sharad"},
      {"at":"12:49","temp":932,"power":7500,"plenum_set":5,"h":"5.63","who":"Sharad"},
      {"at":"14:50","temp":950,"power":7600,"h":"7.65","who":"Sharad"},
      {"at":"17:01","temp":956,"power":7600,"h":"9.82","who":"Sharad"},
      {"at":"18:41","temp":974,"power":7600,"h":"11.48","who":"Sharad"}]'::jsonb) loop
    rid := gen_random_uuid();
    perform floor_reading_add((rd - 'at' - 'h' - 'who') || jsonb_build_object('reading_id',rid,'machine_id',pe25,'record_type','hourly','taken_at','2026-12-26T'||(rd->>'at')||':00+05:30','ref_power',0,'chamber_set',95,'chamber',95,
      'remark','Run hrs '||(rd->>'h')||' · '||(rd->>'who')||' (sheet)'), t);
    update readings set created_by=case rd->>'who' when 'Gopal' then gopal else sharad end where id=rid;
  end loop;

  -- checks before commit
  if not exists (select 1 from machine_state where machine_id=pe25 and state='operational' and batch_id=bid and cycle_id=c5 and since=v_start) then raise exception 'PE25 not running'; end if;
  if (select string_agg(cycle_no||status||output_type,',' order by cycle_no) from cycles where batch_id=bid) is distinct from '1completedchocolate,2completedchocolate,3completedchocolate,4completedpieces,5runningchocolate' then raise exception 'cycles'; end if;
  if (select count(*) from cycle_segments where cycle_id=c5 and start_at=v_start and end_at is null)<>1 then raise exception 'segment'; end if;
  if (select count(*) from readings where cycle_id=c5 and source='from_sheet')<>7 or (select count(*) from readings where cycle_id=c5 and created_by=sharad)<>6 or (select sum(temp) from readings where cycle_id=c5)<>6569 then raise exception 'readings'; end if;
  if (select count(*) from cycle_stages where cycle_id=c5 and batch_id=bid)<>4 or (select count(*) from cycle_leak_tests where cycle_id=c5 and batch_id=bid)<>1 or exists (select 1 from cycle_stages where batch_id=dup) or exists (select 1 from cycle_leak_tests where batch_id=dup) then raise exception 'prep logs'; end if;
  if (select count(*)<>31 or sum(start_height)<>131.58 from cycle_cell_heights where cycle_id=c5) then raise exception 'start heights'; end if;
  select count(*) into n from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.held_at_cycle is null and k.status='in_batch' and k.weight=c.start_weight; if n<>31 then raise exception 'pieces %', n; end if;
  if (select sum(start_weight) from batch_cells where batch_id=bid)<>222.365 then raise exception 'row sum'; end if;
  if (select string_agg(cnt::text,'-' order by rw) from (select "row" rw,count(*) cnt from batch_cells where batch_id=bid group by 1) z) is distinct from '4-5-6-6-6-4' then raise exception 'rows'; end if;
  if (select max(sqrt(power(abs(x_mm)+start_length/2,2)+power(abs(y_mm)+start_width/2,2))) from batch_cells where batch_id=bid)>40 then raise exception 'outside 80 mm'; end if;
  if (select status||output_weight||'/'||loss_weight from laser_jobs where id=lj) is null or (select status<>'received' or output_weight<>222.690 or loss_weight<>116.695 from laser_jobs where id=lj) or (select count(*) from laser_job_outputs where job_id=lj)<>31 then raise exception 'LJ/0045'; end if;
  if (select status<>'cancelled' or deleted_at is null from batches where id=dup) or exists (select 1 from batch_cells where batch_id=dup and deleted_at is null) or exists (select 1 from blocks k join batch_cells c on c.block_id=k.id where c.batch_id=dup and (k.deleted_at is null or k.status<>'consumed')) then raise exception 'P1062 not retired'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

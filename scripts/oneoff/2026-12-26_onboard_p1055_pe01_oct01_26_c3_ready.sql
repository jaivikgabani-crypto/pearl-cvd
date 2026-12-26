-- 26-12-2026: P1055 (PE01 OCT01-26) ready for Cycle 3, seed side growing (owner request, one transaction). CUTOVER_BACKLOG. Cycle 3 is NOT started.
--  · the old-stock cycle (04-12 12:00, no growth data) becomes C2 = Re growth 1; Main Run is added as C1
--  · LJ/0057 received: 292.425 -> 168.225 ct bulk (rows 168.040); the job gets batch_id so its loss and the 34 heights feed the C3 start
--  · PKT-16 is closed and its 292.425 ct lines leave the BOX-2 list; the blocks keep last_box_id = PKT-16
--  · avg_batch_height = height going in, avg_growth = height coming out (cycle_recalc)
--  · per-cycle moly has no column: it is in the cycle remarks; the batch's moly stays empty until C3's stack is known
--  · C2 (21-11 -> 04-12) overlaps PE01/P01001 C1 (20-11 21:16 -> 05-12 13:43) on PE01: entered as on the sheet, P01001 not touched
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bid uuid := '8564aee2-1a54-4f73-8673-76d494182522'; c2 uuid := '46cb366d-b928-415b-b2a0-f43d949d614b'; c1 uuid := gen_random_uuid();
  pe01 uuid := 'd0b7a45e-ba47-4ec2-8b7e-b7535f5ee171'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; lj uuid := '4110d84e-a030-40b6-b36b-c8d29d92c0fc';
  pkt uuid := '2d076582-ce68-4681-8f46-8bbe6c55a5d0'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; piyush uuid := '8b19b523-77d6-45e7-af28-bb9a42f45a80';
  rws int[] := array[4,6,7,7,6,4]; t timestamptz := now(); q text; snap text; snap2 text; r record; n int;
begin
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where batch_id<>%1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id not in (select block_id from batch_cells where batch_id=%1$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where job_id<>%2$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x where id<>%3$L and parent_id is distinct from %3$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x))$q$, bid, lj, pkt);
  execute q into snap;

  -- guards
  if (select count(*) from cycles where batch_id=bid)<>1 or (select status||cycle_no||output_type||output_weight from cycles where id=c2) is distinct from 'completed1pieces292.425' then raise exception 'cycle changed'; end if;
  if (select status from laser_jobs where id=lj)<>'issued' or (select count(*) from laser_job_inputs where job_id=lj and status='pending' and piece_id in (select block_id from batch_cells where batch_id=bid))<>34
     or (select count(*) from laser_job_inputs where job_id=lj)<>34 or exists (select 1 from laser_job_outputs where job_id=lj) then raise exception 'LJ/0057 changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.held_at_cycle is null and k.status='at_laser' and k.box_id=pkt and k.block_no='B'||(21361+c.cell_no))<>34
     or (select count(*) from batch_cells where batch_id=bid)<>34 or (select count(*) from blocks where box_id=pkt)<>34 then raise exception 'pieces changed'; end if;
  if (select count(*) from box_manifest where (id=pkt or parent_id=pkt) and deleted_at is null)<>35 then raise exception 'PKT-16 list changed'; end if;
  if (select state from machine_state where machine_id=pe01)<>'available' then raise exception 'PE01 not available'; end if;

  -- 1. cycles
  update cycles set cycle_no=2, run_no='OCT01-26', start_at='2026-11-21 02:40+05:30', end_at='2026-12-04 15:22+05:30', run_hours=311.32, weight_entering=116.370, net_weight=176.055,
    avg_batch_height=2.18, avg_growth=5.06, net_height=2.88, avg_growth_rate=9.25, started_by_name='Gopal',
    start_remark='CUTOVER_BACKLOG · Moly: 4mm Flat 80Ø + 4.0/0.5(45) 64Ø, Dia 80Ø/64Ø, height 8 mm · 34 pcs run, 2 hold (36 -> 34) · Approved Gopal',
    end_remark='CUTOVER_BACKLOG · Re growth 1 (C2) from Result Data sheet. Post-C2 seed removal / slicing -> 34 pcs 168.225 ct (bulk) / 168.040 ct (sum), avg 3.3879 mm. Likely sibling growth batch: P1134 (PE26 DEC03-26, 34 seeds, 37.22 ct, 0.66 mm).'
   where id=c2;
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,output_weight,weight_entering,net_weight,
    avg_batch_height,avg_growth,net_height,avg_growth_rate,run_hours,started_by_name,ended_by_name,start_remark,end_remark)
  values (c1,bid,pe01,site,1,'OCT01-26','batch','2026-10-27 07:01+05:30',t,'2026-11-05 20:40+05:30',t,'completed',false,'chocolate',157.105,34.05,123.055,
    0.55,2.58,2.03,8.87,229.13,'Sharad / SD','Gopal','CUTOVER_BACKLOG · Moly: 5mm Flat 80Ø + 4.0/0.5(35), Dia 80/60Ø, height 4+5=9 mm · 36 pcs run, 0 hold · Approved Sharad / SD',
    'CUTOVER_BACKLOG · Main Run (C1) from Result Data sheet. Remark: Check Lot condition. Back sheet TW 157.100 ct · Approved Gopal');

  -- 2 + 3. laser return and the 34 measured pieces
  update laser_jobs set batch_id=bid where id=lj;
  update batch_cells set "row"=100+cell_no, col=100 where batch_id=bid;
  perform set_config('app.event_note','Back from LJ/0057, measured for C3 (seed side growing) · CUTOVER_BACKLOG',true);
  for r in
    with v(sr,l,w,h,ct) as (values
      (1,8.80,8.75,3.59,4.90),(2,9.48,9.36,3.54,5.54),(3,9.06,8.87,3.50,4.99),(4,9.30,8.29,3.56,4.91),(5,8.87,8.79,3.50,4.83),(6,9.07,9.04,3.36,4.84),(7,9.56,9.13,3.36,5.05),
      (8,9.22,9.18,3.41,5.09),(9,8.78,8.08,3.40,4.30),(10,9.57,9.36,3.50,5.39),(11,9.16,8.86,3.38,4.87),(12,8.58,8.71,3.34,4.54),(13,9.26,9.23,3.18,4.79),(14,8.87,8.67,3.27,4.38),
      (15,9.01,8.68,3.29,4.57),(16,8.66,8.64,3.36,4.38),(17,8.58,8.22,3.46,4.29),(18,8.59,8.46,3.46,4.43),(19,8.67,8.51,3.30,4.28),(20,9.14,8.52,3.13,4.30),(21,8.52,8.48,3.14,3.95),
      (22,10.04,9.27,3.28,5.39),(23,10.37,9.79,3.28,5.61),(24,10.13,9.93,3.38,5.91),(25,9.71,8.14,3.44,4.97),(26,9.43,9.40,3.30,5.12),(27,10.62,10.05,3.27,5.77),(28,9.74,9.60,3.28,5.44),
      (29,9.84,9.83,3.35,5.69),(30,9.49,9.17,3.46,5.23),(31,9.08,8.92,3.52,5.02),(32,8.80,8.30,3.55,4.52),(33,10.67,9.98,3.49,5.92),(34,8.92,8.67,3.56,4.83)),
    s as (select row_number() over (order by rw,k)::int sr, rw, k, rws[rw] m from generate_series(1,6) rw cross join lateral generate_series(1,rws[rw]) k)
    select v.*, s.rw::int rw, (7-s.m)/2+s.k cl, (s.k-1-(s.m-1)/2.0)*9.5 x, (s.rw-3.5)*9.5 y, c.id cell, c.block_id, i.id inp, k.block_no, k.height was
      from v join s using (sr) join batch_cells c on c.batch_id=bid and c.cell_no=v.sr join blocks k on k.id=c.block_id join laser_job_inputs i on i.job_id=lj and i.piece_id=c.block_id order by v.sr
  loop
    update batch_cells set "row"=r.rw, col=r.cl, x_mm=r.x, y_mm=r.y where id=r.cell;
    insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no,weight,length,width,height,height_before)
    values (lj,r.inp,'same_piece','block',r.block_id,r.block_no,r.sr,r.ct,r.l,r.w,r.h,r.was);
    update laser_job_inputs set status='received', received_at=t, received_by=deena, returned_by=piyush where id=r.inp;
    update blocks set status='in_batch', box_id=null, last_box_id=pkt, length=r.l, width=r.w, height=r.h, weight=r.ct where id=r.block_id;
  end loop;
  perform set_config('app.event_note','',true);
  perform laser_job_totals(lj,t);
  update laser_jobs set output_weight=168.225, loss_weight=124.200, loss_pct=42.47,   -- bulk weight, not the row sum
    notes=concat_ws(' · ',notes,'CUTOVER_BACKLOG 26-12-2026: 34 pcs back, 292.425 -> 168.225 ct bulk (row sum 168.040), loss 124.200 ct includes seed-side slice/removal: P1134 on PE26 has 34 seeds / 37.22 ct, remaining 86.98 ct cutting/facing loss')
   where id=lj;
  update storage_boxes set active=false, note=concat_ws(' · ',note,'CUTOVER_BACKLOG: closed 26-12-2026, 34 pcs back from LJ/0057 and in P1055 for C3 (168.225 ct)') where id=pkt;
  update box_manifest set deleted_at=t where (id=pkt or parent_id=pkt) and deleted_at is null;

  update batches set holder_size=80, seed_size=9, layout='{"rows":[4,6,7,7,6,4],"size":9}'::jsonb, total_pieces=34, total_weight=34.05, loaded_at='2026-10-27 07:01+05:30',
    notes=notes||' | CUTOVER_BACKLOG · Seed Side Growing (C3 ready). Bulk 168.225 ct, row sum 168.040 ct, avg 3.3879 mm (front 3.38 mm), layout 4-6-7-7-6-4 on 80Ø, Gopal. SR 33 density slightly low (0.01593). 2 pcs held after C1 (36 -> 34) not yet detailed. Sibling PE26 P1134.'
   where id=bid;

  -- checks before commit
  if (select string_agg(cycle_no||status||output_type,',' order by cycle_no) from cycles where batch_id=bid) is distinct from '1completedchocolate,2completedpieces' then raise exception 'cycles'; end if;
  select count(*) into n from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.held_at_cycle is null and k.status='in_batch' and k.box_id is null; if n<>34 then raise exception 'pieces %', n; end if;
  if (select sum(k.height)<>115.19 or sum(k.weight)<>168.040 from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid) then raise exception 'piece sums'; end if;
  if (select count(*)<>34 or sum(value::numeric)<>115.19 from jsonb_each_text(batch_now_heights(bid))) then raise exception 'heights now %', batch_now_heights(bid); end if;
  if batch_weight_now(bid) is distinct from 168.225 then raise exception 'weight now %', batch_weight_now(bid); end if;
  if (select string_agg(cnt::text,'-' order by rw) from (select "row" rw,count(*) cnt from batch_cells where batch_id=bid group by 1) z) is distinct from '4-6-7-7-6-4' then raise exception 'rows'; end if;
  if (select max(sqrt(power(abs(x_mm)+4.5,2)+power(abs(y_mm)+4.5,2))) from batch_cells where batch_id=bid) > 40 then raise exception 'outside 80 mm'; end if;
  if (select status from laser_jobs where id=lj) is distinct from 'received' or exists (select 1 from laser_job_inputs where job_id=lj and status<>'received') or batch_route(bid)->>'at' is distinct from 'lab' then raise exception 'laser'; end if;
  if (select greatest(max(cycle_no),count(*))+1 from cycles where batch_id=bid and status='completed')<>3 then raise exception 'next cycle'; end if;
  if (select state from machine_state where machine_id=pe01)<>'available' then raise exception 'PE01'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

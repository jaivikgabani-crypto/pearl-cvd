-- One-off, 29-12-2026 (owner, 18:41 IST): PE18 P1162 C3 loaded, PE12 P1014 C1-C4 backfilled + ready for C5 (31 pcs, 2 held),
-- PE25/P00208 (JUN01-26) C3 entered + ready for C4 (36 pcs). No cycle is started. PE12 stays prep_needed: its cleaning checklist
-- can only be started from there; P1014 is put on it and stays on it through the cleaning.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  pe18 uuid := '2b363add-9265-4a41-becf-3b3c15ee2492'; pe12 uuid := '8911cb85-ecb9-487b-ab4c-b0625c7a0715'; pe25 uuid := '5bbad575-8915-4880-9f05-9797321122ea';
  b18 uuid := '95fe3044-3a5d-47cb-b68c-9f667780d2a4'; b12 uuid := 'baade919-96ff-43c9-830a-edb729a89740'; b25 uuid := '4a92d962-ee1a-4b4b-a2a5-93e60d64e4ff';
  c4 uuid := '8eb5895f-51b0-4b4f-9f99-f8c5611d1e16'; ch291 uuid := '0cd19b47-2277-4966-88c1-5709f5f476c9'; pkt39 uuid := '7288d753-058d-4e9a-afb8-ae1bd20bce20'; pkt5 uuid := '1c1ef796-b189-4cbc-bf01-763d73d9ee9a';
  t timestamptz := now(); st machine_state; q text; snap text; snap2 text; olds uuid[]; sn bigint; bk uuid; i int; r record; j jsonb;
  nt text := 'CUTOVER_BACKLOG: times of day are not on the sheet (12:00 is a placeholder), run hours as on the sheet';
  n18 text := 'CUTOVER_BACKLOG: -13.345 ct due to laser, facing, and polish processes.';
  n12 text := 'CUTOVER_BACKLOG: PKT-5 was 189.300 ct / 4.78 mm; current sheet 31 pcs, 141.565 ct, 3.96 mm.';
  n25 text := 'CUTOVER_BACKLOG: Added to bring PE25/P00208 from 27 to 36 pcs per Cycle 3 sheet (PE20/MAY-01-26 18 pcs + 130126 3 pcs; exact individual mapping pending).';
begin
  set local lock_timeout = '10s';
  select array_agg(coalesce(block_id,seed_id)) into olds from batch_cells where batch_id in (b18,b12,b25);
  -- everything that must not move (new blocks are only those numbered after B23813)
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>all(%1$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where batch_id is null or batch_id<>all(%1$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>all(%1$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%2$L::uuid[]) and block_no not between 'B23814' and 'B23822'),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id<>all(%2$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>%3$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id not in (%4$L,%5$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x where machine_id not in (%6$L,%7$L)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from checklist_runs x))$q$, array[b18,b12,b25], olds, ch291, pkt39, pkt5, pe18, pe12);
  execute q into snap;

  -- guards
  perform 1 from machine_state where machine_id in (pe18,pe12) order by machine_id for update;
  if (select state||checklist_run_id::text from machine_state where machine_id=pe18 and batch_id is null and cycle_id is null) is distinct from 'available3cf88362-0f84-4398-b882-a7d7b5b9cfcc' then raise exception 'PE18 is not cleaned and free'; end if;
  if (select state from machine_state where machine_id=pe12 and batch_id is null and cycle_id is null) is distinct from 'prep_needed' then raise exception 'PE12 state changed'; end if;
  if (select string_agg(b.batch_no||':'||c.cycle_no||c.status,',' order by b.batch_no,c.cycle_no) from cycles c join batches b on b.id=c.batch_id where b.id in (b18,b12,b25)) is distinct from 'P1014:1completed,P1162:1completed,P1162:2completed,PE25/P00208:1completed' then raise exception 'cycles changed'; end if;
  if (select string_agg(n||'/'||s,',' order by s) from (select b.batch_no s,count(*) n from batch_cells c join batches b on b.id=c.batch_id where b.id in (b18,b12,b25) and b.status='growing' and c.held_at_cycle is null and c.deleted_at is null group by 1) z) is distinct from '33/P1014,7/P1162,27/PE25/P00208' then raise exception 'pieces changed'; end if;
  if (select count(*) from blocks where box_id=pkt39 and block_no between 'B23548' and 'B23554' and status='in_batch')<>7 or (select count(*) from blocks where box_id=pkt5 and block_no between 'B20296' and 'B20328' and status='finished')<>33 then raise exception 'PKT-39 / PKT-5 changed'; end if;
  if (select in_box_id from storage_boxes where id=pkt39) is distinct from '653a662a-0f6d-4a6d-bdd0-cebca387ee7b' then raise exception 'PKT-39 is not in BOX-5'; end if;
  if (select status from chocolates where id=ch291 and chocolate_no='CH_291')<>'available' then raise exception 'CH_291'; end if;
  if (run_name_taken('JUN01-26',pe25,site,b25)).id is not null then raise exception 'PE25 JUN01-26 is taken'; end if;
  if exists (select 1 from batch_continuations where batch_id in (b18,b12,b25) and deleted_at is null) or exists (select 1 from blocks where block_no between 'B23814' and 'B23822' and length(block_no)=6) then raise exception 'done already'; end if;

  -- 1. PE18: P1162 after laser, facing and polish, loaded for C3
  perform set_config('app.event_note',n18,true);
  update blocks k set weight=case when block_no='B23554' then 63.975-6*9.1393 else 9.1393 end, height=1.65, size_band_id=coalesce(band_for_height(1.65),size_band_id) where box_id=pkt39;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  values (gen_random_uuid(),b18,2,63.975,(select jsonb_object_agg(g::text,1.65) from generate_series(1,7) g),'[]','[]',t,deena,deena,deena);
  update storage_boxes set in_box_id=null, note=concat_ws(' · ',note,n18||' Now 63.975 ct / 1.65 mm. Out of BOX-5, loaded on PE18 for C3.') where id=pkt39;
  update batches set machine_id=pe18, recipe_id=main_run, moly_stacking_text='4mm Flat 80Ø / 4.0/0.5(40) 64Ø', no_of_moly=2, holder_size=80,
    notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: Sheet recipe M-1, moly 4mm Flat 80Ø / 4.0/0.5(40) 64Ø. Loaded on PE18 for C3, not started; 77.320 ct / 1.91 mm -> 63.975 ct / 1.65 mm. '||n18) where id=b18;
  select * into st from machine_state where machine_id=pe18;
  perform floor_set_state(pe18,'loaded',t,b18,null,st.checklist_run_id);

  -- 2. PE12: P1014 C1-C4 (the old stock row becomes C4), ready for C5
  perform set_config('app.lot_moves','on',true);   -- the piece weights are set below, not rescaled from this
  update cycles set cycle_no=4, start_at='2026-09-29 12:00+05:30', end_at='2026-09-30 12:00+05:30', run_hours=119, weight_entering=123.130, output_weight=173.520, net_weight=50.390, avg_batch_height=3.23, avg_growth=4.29, net_height=1.06, avg_growth_rate=round(1060/119.0,2),
    end_remark=concat_ws(' · ',end_remark,'CUTOVER_BACKLOG: C4 33 pcs (4 held). C4b 2026-10-18 -> 2026-10-20 (48:40h), 33 pcs, 161.545->189.305 ct, 4.16->4.78 mm, SHSC 8pc move. The sheet dates 29-09 -> 30-09 are shorter than its 119h',nt) where id=c4;
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,run_hours,weight_entering,output_weight,net_weight,avg_batch_height,avg_growth,net_height,avg_growth_rate,end_remark)
  select gen_random_uuid(),b12,pe12,site,v.n,'JUN02-26','batch',(v.s||' 12:00+05:30')::timestamptz,t,(v.e||' 12:00+05:30')::timestamptz,t,'completed',false,'pieces',v.h,v.w0,v.w1,v.w1-v.w0,v.h0,v.h1,v.h1-v.h0,round((v.h1-v.h0)*1000/v.h,2),nt||' · 37 pcs'
    from (values (1,'2026-06-20','2026-06-29',224.50,81.835,160.010,1.63,3.00),(2,'2026-07-07','2026-07-16',215.40,144.630,238.160,3.03,4.57),(3,'2026-07-28','2026-08-05',189.00,187.650,258.620,4.26,5.46)) v(n,s,e,h,w0,w1,h0,h1);
  update batch_cells set held_at_cycle=5, hold_reason='CUTOVER_BACKLOG: 2 blocks held per user 29-12. Which 2 is not known: the last two numbers were taken' where batch_id=b12 and cell_no in (32,33);
  perform set_config('app.event_note',n12,true);
  update blocks k set status='in_batch', weight=case when c.cell_no=31 then 141.565-30*4.5666 else 4.5666 end, height=3.96, size_band_id=coalesce(band_for_height(3.96),k.size_band_id), last_box_id=k.box_id, box_id=null from batch_cells c where c.batch_id=b12 and c.cell_no<=31 and k.id=c.block_id;
  perform set_config('app.event_note','CUTOVER_BACKLOG: 2 blocks held per user 29-12.',true);
  update blocks k set status='in_batch' from batch_cells c where c.batch_id=b12 and c.cell_no>31 and k.id=c.block_id;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  values (gen_random_uuid(),b12,4,141.565,(select jsonb_object_agg(g::text,3.96) from generate_series(1,31) g),(select jsonb_agg(jsonb_build_object('cell_no',g,'reason','CUTOVER_BACKLOG: 2 blocks held per user 29-12.')) from generate_series(32,33) g),'[]',t,deena,deena,deena);
  update storage_boxes set note=concat_ws(' · ',note,n12||' 31 pcs out to PE12 for C5, 2 held blocks (B20327, B20328) stay here.') where id=pkt5;
  update batches set machine_id=pe12, recipe_id=main_run, total_pieces=31, total_weight=81.835, loaded_at='2026-06-20 12:00+05:30', notes=concat_ws(' | ',notes,n12||' C5 on PE12, not started. CUTOVER_BACKLOG: 2 blocks held per user 29-12.') where id=b12;
  update machine_state set batch_id=b12, updated_at=now() where machine_id=pe12;

  -- 3. PE25/P00208 (JUN01-26): C2 not on the sheets (placeholder), C3 entered, 9 pieces added, ready for C4
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,run_hours,weight_entering,output_weight,net_weight,avg_batch_height,avg_growth,net_height,avg_growth_rate,start_remark,end_remark)
  select gen_random_uuid(),b25,pe25,site,2,'JUN01-26','batch',c.end_at,t,c.end_at,t,'completed',false,'pieces',null,null,null,null,null,null,null,null,null,'CUTOVER_BACKLOG placeholder: C2 not on the given sheets, no dates/weights/hours known' from cycles c where c.batch_id=b25 and c.cycle_no=1
  union all select gen_random_uuid(),b25,pe25,site,3,'JUN01-26','batch','2026-06-20 14:00+05:30',t,'2026-06-25 12:00+05:30',t,'completed',false,'pieces',151.75,48.050,85.400,37.350,0.90,1.60,0.70,round(700/151.75,2),'CUTOVER_BACKLOG: Main Run, sheet recipe m.1',
    'CUTOVER_BACKLOG: Sheet Cycle 3 (20-06-26 14:00 IST, m.1); sources per sheet remarks: PE25/JUN-01-26 (15 pcs) + PE20/MAY-01-26 (18 pcs) + 3 pcs (130126/PS189) = 36 pcs. Final reading 21-06 23:14 (33:10h, 851C, 8250W, Ch 105). End 25-06 as given, 12:00 is a placeholder (start + 151:45h is 26-06 21:45)';
  perform set_config('app.event_note','CUTOVER_BACKLOG: C4 ready, 36 pcs 70.675 ct / 1.40 mm (equal split, average height)',true);
  update blocks k set weight=1.9632, height=1.40, size_band_id=coalesce(band_for_height(1.40),k.size_band_id) from batch_cells c where c.batch_id=b25 and k.id=c.block_id;
  update seeds k set weight=1.9632, height=1.40, size_band_id=coalesce(band_for_height(1.40),k.size_band_id) from batch_cells c where c.batch_id=b25 and k.id=c.seed_id;
  perform set_config('app.event_note',n25,true);
  for i in 1..9 loop
    sn := next_number('barcode_block'); if sn<>23813+i then raise exception 'block number %', sn; end if;
    insert into blocks(block_no,barcode,site_id,size_band_id,weight,height,status) values ('B'||sn,'3'||lpad(sn::text,9,'0'),site,band_for_height(1.40),case when i=9 then 70.675-35*1.9632 else 1.9632 end,1.40,'available') returning id into bk;
    insert into batch_cells(batch_id,cell_no,"row",col,piece_type,block_id,start_weight,start_height,added_at_cycle) values (b25,27+i,case when i<=6 then 6 else 7 end,case when i<=6 then i else i-6 end,'block',bk,1.3347,0.90,3);
    update blocks set status='in_batch' where id=bk;
  end loop;
  perform set_config('app.event_note','CUTOVER_BACKLOG: C1 result, its pieces went on in C3 and are ready for C4',true);
  update chocolates set status='consumed' where id=ch291;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  values (gen_random_uuid(),b25,3,70.675,(select jsonb_object_agg(g::text,1.40) from generate_series(1,36) g),'[]','[]',t,deena,deena,deena);
  update batches set ident_machine_id=pe25, ident_run='JUN01-26', total_pieces=36, moly_stacking_text='5mm Flat 80Ø / 4.0/0.5(35) 64Ø',
    notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: PE25 JUN01-26, C4 ready, not started: 36 pcs, 70.675 ct, 1.40 mm, Main Run / sheet P-1, moly 5mm Flat 80Ø / 4.0/0.5(35) 64Ø. '||n25) where id=b25;

  -- checks before commit
  for r in select * from (values (b18,2,7,63.975,1.65,0,'PE18'),(b12,4,31,141.565,3.96,2,'PE12'),(b25,3,36,70.675,1.40,0,'PE25')) v(b,done,pcs,ct,h,held,mc) loop
    j := floor_batch_json(r.b);
    if (j->>'cycles_done')::int<>r.done or batch_weight_now(r.b) is distinct from r.ct or (select count(*)<>r.pcs or min(value::numeric)<>r.h or max(value::numeric)<>r.h from jsonb_each_text(batch_now_heights(r.b))) or j->>'recipe' is distinct from 'Main Run' then raise exception 'CHECK % app view %', r.mc, j-'cells'; end if;
    if (select greatest(max(cycle_no),count(*)) from cycles where batch_id=r.b and status='completed')<>r.done or exists (select 1 from cycles where batch_id=r.b and status<>'completed') then raise exception 'CHECK % cycles', r.mc; end if;
    if (select count(*) filter (where c.held_at_cycle is null)<>r.pcs or count(*) filter (where c.held_at_cycle is not null)<>r.held or sum(coalesce(k.weight,s.weight)) filter (where c.held_at_cycle is null)<>r.ct or bool_or(coalesce(k.status,s.status)<>'in_batch') from batch_cells c left join blocks k on k.id=c.block_id left join seeds s on s.id=c.seed_id where c.batch_id=r.b and c.deleted_at is null) then raise exception 'CHECK % pieces', r.mc; end if;
    if (select m.code from batches b join machines m on m.id=b.machine_id where b.id=r.b and b.status='growing' and b.total_pieces=r.pcs) is distinct from r.mc then raise exception 'CHECK % batch', r.mc; end if;
  end loop;
  if (select state||batch_id::text from machine_state where machine_id=pe18 and cycle_id is null and checklist_run_id is not null) is distinct from 'loaded'||b18 or (select state||batch_id::text from machine_state where machine_id=pe12 and cycle_id is null) is distinct from 'prep_needed'||b12 then raise exception 'CHECK machines'; end if;
  if (select count(*) from blocks where box_id=pkt39)<>7 or (select in_box_id from storage_boxes where id=pkt39) is not null or (select count(*) from blocks where box_id=pkt5)<>2 then raise exception 'CHECK packets'; end if;
  if exists (select 1 from batches group by batch_no having count(*) filter (where deleted_at is null)>1) or exists (select 1 from blocks group by block_no having count(*)>1) or exists (select 1 from seeds group by seed_no having count(*)>1) then raise exception 'CHECK duplicates'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

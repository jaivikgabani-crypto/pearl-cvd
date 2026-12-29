-- One-off, 29-12-2026: recovery from the 28-12 16:20 IST DB trip, batch 1 (owner's paper sheets, decisions of 29-12 18:22 IST).
-- PE23 P1168 C1 and PE20 P1033 C2 go on as the SAME cycle. PE24 P1080 C7, PE05 P1015 C6, PE11 P1171 C1 live.
-- PE22 P1059 C1 backfilled, PE13 P1155 C2-ready note. Not touched: PE02, PE12, PE16, PE18, PE25 lots, all laser / polish jobs.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; s1 uuid := 'f09ef71a-e3ba-4c1d-ad80-db0d526e5bbe';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; sharad uuid := '66a4f504-7ac4-4532-8e4d-33ddd2f77f88'; gopal uuid := '062c1929-d50e-4b95-b2fd-3dbe9705e3c0';
  pe23 uuid := '22d2503d-5202-440a-a257-4a52c74312fd'; pe20 uuid := '31bf1e78-5660-48b1-b05a-dbc5ad50b871'; pe24 uuid := 'c2b86e2d-edd5-4869-abe6-a5e3bab8dfde'; pe05 uuid := '3ee3533c-83cf-4078-b7fb-6c2faf7db1dd'; pe11 uuid := 'bf742341-b9ff-4fb9-9e97-5522cd751932';
  p1168 uuid := '5e2660fd-53ef-474d-acba-84da82be51d6'; p1033 uuid := 'ec0749c4-ce05-41a0-8ff3-f8bb415b20fd'; p1080 uuid := '5e803ae3-4778-46b6-9dd6-8e6c36a6aee4'; p1015 uuid := 'be0eed3b-c25f-4a30-abca-8a4b0266927a';
  p1059 uuid := '733e91c0-0028-460d-9c02-105f64b5cc6f'; p1155 uuid := 'c9d61a38-5d95-4c7d-b41a-b58f9679e2b9'; p1132 uuid := '895aa931-796f-47be-b854-6367c66f994f'; p1146 uuid := '4b73b146-3df7-4e37-a5b8-2cb5dd4cf423';
  c23 uuid := 'fe1c2869-b5f5-4630-ac81-2d147ae5f5a2'; c20 uuid := '75a4402c-d7cd-45cf-9483-acd6a733c23f'; c22 uuid := 'a1c8fae4-a4a1-42b9-bf19-026ae5c2ef8f'; c13 uuid := '5ed02931-b90e-4f1e-bdf7-2a29b3f91518';
  ch1016 uuid := 'a2937859-8d73-56d4-be95-c3689f67d474'; load24 uuid := '2fea8711-daa9-46d3-ae08-f6c7c1602baf';
  c24 uuid := gen_random_uuid(); c05 uuid := gen_random_uuid(); c11 uuid := gen_random_uuid(); b11 uuid := gen_random_uuid();
  t timestamptz := now(); trip timestamptz := '2026-12-28 16:20+05:30'; s24 timestamptz := '2026-12-29 04:45+05:30'; s05 timestamptz := '2026-12-27 05:50+05:30'; s11 timestamptz := '2026-12-29 03:27+05:30';
  rws int[] := array[4,6,7,7,6,4]; no text; sn bigint; sd uuid; rd jsonb; rid uuid; r int; k int; i int := 0; w numeric; h24 jsonb; h05 jsonb; st machine_state; q text; snap text; snap2 text;
  n23 text := 'CUTOVER_BACKLOG: DB trip pause 28-12 16:20 IST, resumed 29-12 14:00 IST (interim check 42.60 ct / 0.91 mm; moly 4mm Flat 80Ø / 4mm 0.5(40) 64Ø; PLR 0.0120->0.0406, 63m, 0.45 mTorr/min).';
  n20 text := 'CUTOVER_BACKLOG: DB trip pause 28-12 16:20 IST, resumed 29-12 06:10 IST (sheet interim 141.295->154.08 ct, 3.56->3.85 mm; moly 4mm Flat 80Ø / 4mm 0.5(40) 64Ø; recipe M-1).';
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>all(%1$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>all(%2$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x where cycle_id<>all(%2$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where cycle_id is null or cycle_id<>all(%2$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id not in (select seed_id from batch_cells where batch_id=%3$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>%4$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x where machine_id<>all(%5$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where box_no not in ('PKT-35','PKT-54')),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x where not (machine_id=any(%5$L::uuid[]) and stage in ('chamber_load','condition_check') and at>'2026-12-27')), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x))$q$,
    array[p1168,p1033,p1080,p1015,p1059,p1155,b11], array[c23,c20,c22,c24,c05,c11], b11, ch1016, array[pe24,pe05,pe11]);
  execute q into snap;

  -- guards
  perform 1 from machine_state where machine_id in (pe05,pe11,pe20,pe23,pe24) order by machine_id for update;
  if (select count(*) from cycles c join machine_state m on m.cycle_id=c.id and m.state='operational' where (c.id,c.batch_id,c.machine_id,c.cycle_no) in ((c23,p1168,pe23,1),(c20,p1033,pe20,2)) and c.status='running' and c.shutdown_at is null)<>2 then raise exception 'PE23 / PE20 not as expected'; end if;
  if (select count(*) from cycle_segments where cycle_id=c23)<>1 or not exists (select 1 from cycle_segments where cycle_id=c23 and seq=1 and end_at=trip)
     or not exists (select 1 from cycle_segments where cycle_id=c20 and seq=1 and end_at=trip) or not exists (select 1 from cycle_segments where cycle_id=c20 and seq=2 and end_at is null) then raise exception 'pauses changed'; end if;
  if exists (select 1 from readings where cycle_id in (c23,c20) and taken_at>=trip and deleted_at is null) then raise exception 'readings after the trip are there already'; end if;
  if (select string_agg(m.code||s.state,',' order by m.code) from machine_state s join machines m on m.id=s.machine_id where s.machine_id in (pe05,pe11,pe24) and s.batch_id is null and s.cycle_id is null) is distinct from 'PE05available,PE11prep_needed,PE24available' then raise exception 'PE05 / PE11 / PE24 state'; end if;
  if exists (select 1 from cycles where machine_id in (pe05,pe11,pe24) and deleted_at is null and (status='running' or (status='completed' and end_at>case machine_id when pe05 then s05 when pe11 then s11 else s24 end))) then raise exception 'overlapping cycle'; end if;
  if (select string_agg(b.batch_no||b.status||(select max(cycle_no) from cycles c where c.batch_id=b.id and c.status='completed' and c.deleted_at is null),',' order by batch_no) from batches b where id in (p1015,p1080) and machine_id is null and total_pieces=case id when p1015 then 7 else 37 end) is distinct from 'P1015growing5,P1080growing6'
     or exists (select 1 from cycles where batch_id in (p1015,p1080) and status='running') then raise exception 'P1015 / P1080'; end if;
  if (select status from chocolates where id=ch1016 and chocolate_no='CH_1016' and batch_id=p1015) is distinct from 'available' then raise exception 'CH_1016'; end if;
  if exists (select 1 from batches where batch_no='P1171' or (ident_machine_id=pe11 and ident_run ilike 'DEC02%')) or exists (select 1 from seeds where seed_no between 'S20511' and 'S20544' and length(seed_no)=6) then raise exception 'P1171 / PE11 DEC02-26 / S20511.. exist already'; end if;
  if (select string_agg(name,',' order by name) from recipes where id in (main_run,s1) and deleted_at is null) is distinct from 'Main Run,S-1' then raise exception 'recipes'; end if;

  -- 1. PE23 P1168 C1: same cycle goes on
  perform cycle_resume(jsonb_build_object('cycle_id',c23,'at','2026-12-29 14:00+05:30','note',n23),t);
  update cycles set start_remark=concat_ws(' · ',start_remark,n23) where id=c23;

  -- 2. PE20 P1033 C2: already resumed 06:15 in the app; note + readings only
  update cycles set start_remark=concat_ws(' · ',start_remark,n20) where id=c20;
  update cycle_segments set resume_note=n20||' App resume tap 06:15 IST kept.' where cycle_id=c20 and seq=2;

  -- 3. PE24 P1080 C7 live
  h24 := batch_now_heights(p1080);
  update batches set machine_id=pe24, moly_stacking_text=coalesce(moly_stacking_text,'4mm Flat 80Ø / 4mm 0.5(45) 64Ø') where id=p1080;
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,late_start_reason,start_remark,started_by,weight_entering,avg_batch_height,is_final)
  values (c24,p1080,pe24,site,7,'PE27/JUL01-26','batch',s24,t,'CUTOVER_BACKLOG: entered from the paper Main Sheet',
    'CUTOVER_BACKLOG: Sheet recipe M-1, Seed Remove, moly 4mm Flat 80Ø / 4mm 0.5(45) 64Ø, treatment 11:04+11:04, PLR 0.0070->0.0123 (16m, 0.33 mTorr/min). Sheet start 37 pcs, 101.540 ct, 2.74 mm (app stock 101.775 ct).',deena,101.540,2.74,false);
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c24,id,(h24->>cell_no::text)::numeric from batch_cells where batch_id=p1080 and held_at_cycle is null and deleted_at is null;
  update cycle_stages set batch_id=p1080, note=concat_ws(' · ',note,'CUTOVER_BACKLOG: logged under P1132, moved to P1080 C7') where id=load24 and cycle_id=c24 and batch_id=p1132;
  select * into st from machine_state where machine_id=pe24;
  perform floor_set_state(pe24,'operational',s24,p1080,c24,st.checklist_run_id);

  -- 4. PE05 P1015 C6 live, with the DLC break. CH_1016 was separated 14-12: its 7 blocks go in as separate pieces
  h05 := batch_now_heights(p1015);
  update batches set machine_id=pe05 where id=p1015;
  perform set_config('app.event_note','CUTOVER_BACKLOG: 7 separate pieces loaded in PE05 for C6 (JUL01-26)',true);
  update chocolates set status='consumed', box_id=null where id=ch1016;
  perform set_config('app.event_note','',true);
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,late_start_reason,start_remark,started_by,weight_entering,avg_batch_height,is_final)
  values (c05,p1015,pe05,site,6,'JUL01-26','batch',s05,t,'CUTOVER_BACKLOG: entered from the paper Main Sheet',
    'CUTOVER_BACKLOG: Sheet recipe M-1, Belt Already, 11:04+11:04, PLR 0.0062->0.0101 (25m, 0.15 mTorr/min). Note: cleaning checklist in app is 27-12 13:44 IST. Final sheet readings: Temp 946->957, Power 7400->7300, Ch 100, Pl 33->38. Sheet hours: 02:47h before the DLC break, Add 38:10h; last sheet reading 29-12 16:46 IST.',deena,121.370,3.20,false);
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c05,id,(h05->>cell_no::text)::numeric from batch_cells where batch_id=p1015 and held_at_cycle is null and deleted_at is null;
  perform cycle_stop(jsonb_build_object('cycle_id',c05,'at','2026-12-27 08:07+05:30','note','CUTOVER_BACKLOG: DLC break 27-12 08:07 IST (sheet 02:47h)'),t);
  perform cycle_resume(jsonb_build_object('cycle_id',c05,'at','2026-12-28 00:24+05:30','note','CUTOVER_BACKLOG: restarted 28-12 00:24 IST after the DLC break (sheet: Add 38:10h)'),t);
  select * into st from machine_state where machine_id=pe05;
  perform floor_set_state(pe05,'operational',s05,p1015,c05,st.checklist_run_id);

  -- 5. PE11 P1171 DEC02-26 C1 live, 34 new seeds
  no := 'P'||next_number('batch_no'); if no<>'P1171' then raise exception 'the next batch number is %', no; end if;
  insert into batches(id,batch_no,machine_id,site_id,recipe_id,start_type,moly_stacking_text,no_of_moly,seed_size,holder_size,treatment_time,notes,total_pieces,total_weight,loaded_at,status,seed_make,ident_machine_id,ident_run,layout,layout_version)
  values (b11,no,pe11,site,main_run,'batch','5mm Flat 80Ø / 4.0/0.5(48) 60Ø',2,10,80,'11:04 + 11:04 min',
    'CUTOVER_BACKLOG: Received from laser/polish and loaded into PE11; sheet source PE26 DEC02-26 = 34 pcs (MSV). Existing LJ/0050, PJ/0034, PJ/0035 left intact until exact slice mapping is confirmed. Piece weights are the equal split of 40.915 ct, height is the sheet average; layout 4-6-7-7-6-4 is assumed (not given).',
    34,40.915,s11,'growing','MSV',pe11,'DEC02-26',jsonb_build_object('off','[]'::jsonb,'rows',to_jsonb(rws),'size',10),1);
  perform set_config('app.event_note','CUTOVER_BACKLOG: Received from laser/polish and loaded into PE11; sheet source PE26 DEC02-26 = 34 pcs (MSV). Existing LJ/0050, PJ/0034, PJ/0035 left intact until exact slice mapping is confirmed.',true);
  for r in 1..6 loop for k in 1..rws[r] loop
    i := i+1; sn := next_number('barcode_seed'); if sn<>20510+i then raise exception 'seed number %', sn; end if;
    w := case when i<34 then 1.2034 else 40.915-33*1.2034 end;
    insert into seeds(seed_no,barcode,lot_no,site_id,size_band_id,weight,height,status,origin,from_batch_id)
    values ('S'||sn,'1'||lpad(sn::text,9,'0'),'PE26/DEC02-26',site,band_for_height(0.67),w,0.67,'available','slice',p1146) returning id into sd;
    insert into batch_cells(batch_id,cell_no,"row",col,piece_type,seed_id,start_weight,start_height,x_mm,y_mm) values (b11,i,r,k,'seed',sd,w,0.67,(k-(rws[r]+1)/2.0)*10.5,(r-3.5)*10.5);
    update seeds set status='in_batch' where id=sd;
  end loop; end loop;
  perform set_config('app.event_note','',true);
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,late_start_reason,start_remark,started_by,weight_entering,avg_batch_height,is_final)
  values (c11,b11,pe11,site,1,'DEC02-26','batch',s11,t,'CUTOVER_BACKLOG: entered from the paper Main Sheet',
    'CUTOVER_BACKLOG: Sheet recipe M-1 (using default Main Run); 34 pcs, 40.915 ct, 0.67 mm; moly 5mm Flat 80Ø / 4.0/0.5(48) 60Ø; treatment 11:04+11:04. 6 sheet readings 29-12 03:27->17:00 IST: Temp 870->858->881->862->872, Power 7400->7600->7800, Ch 105, Pl 39.92->30->25; only the first and the last are entered (times of the others not given).',deena,40.915,0.67,false);
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c11,id,start_height from batch_cells where batch_id=b11;
  perform floor_set_state(pe11,'operational',s11,b11,c11,null);

  -- readings, all 29-12 IST
  for rd in select value from jsonb_array_elements('[
      {"m":"PE23","at":"14:00","temp":1202,"power":7500,"ref_power":12,"chamber_set":95,"chamber":95,"plenum_set":50,"plenum":50,"who":"sd"},
      {"m":"PE23","at":"16:00","temp":1202,"power":7500,"ref_power":12,"chamber_set":95,"chamber":95,"plenum_set":50,"plenum":50,"who":"sd"},
      {"m":"PE23","at":"16:56","temp":1202,"power":7800,"ref_power":12,"chamber_set":95,"chamber":95,"plenum_set":50,"plenum":50,"who":"sd"},
      {"m":"PE20","at":"06:10","temp":831,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":30,"plenum":29.87,"who":"Gopal"},
      {"m":"PE20","at":"07:22","temp":913,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":30,"plenum":30,"who":"SP"},
      {"m":"PE20","at":"12:34","temp":935,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":30,"plenum":30,"who":"sd"},
      {"m":"PE20","at":"14:42","temp":938,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":30,"plenum":30,"who":"sd"},
      {"m":"PE20","at":"16:56","temp":940,"power":7500,"ref_power":0,"chamber_set":100,"chamber":100,"plenum_set":30,"plenum":30,"who":"sd"},
      {"m":"PE24","at":"04:45","temp":796,"power":7500,"ref_power":96,"chamber":100,"plenum":20},
      {"m":"PE24","at":"07:23","temp":1123,"power":7500,"ref_power":96,"chamber":100,"plenum":20},
      {"m":"PE24","at":"12:35","temp":1242,"power":7542,"ref_power":96,"chamber":100,"plenum":20},
      {"m":"PE24","at":"14:44","temp":1228,"power":7600,"ref_power":96,"chamber":100,"plenum":20},
      {"m":"PE24","at":"16:55","temp":1235,"power":7600,"ref_power":96,"chamber":100,"plenum":20},
      {"m":"PE11","at":"03:27","temp":870,"power":7400,"chamber":105,"plenum":39.92},
      {"m":"PE11","at":"17:00","temp":872,"power":7800,"chamber":105,"plenum":25}]'::jsonb) loop
    rid := gen_random_uuid();
    perform floor_reading_add((rd-'m'-'at'-'who')||jsonb_build_object('reading_id',rid,'machine_id',case rd->>'m' when 'PE23' then pe23 when 'PE20' then pe20 when 'PE24' then pe24 else pe11 end,
      'record_type','hourly','taken_at','2026-12-29T'||(rd->>'at')||':00+05:30','remark','CUTOVER_BACKLOG: sheet'||coalesce(' · sign '||(rd->>'who'),'')),t);
    if rd->>'who' in ('sd','Gopal') then update readings set created_by=case rd->>'who' when 'sd' then sharad else gopal end where id=rid; end if;
  end loop;

  -- 6. PE22 P1059 C1 real figures. output_weight stays 150.520 (after separation, = PKT-35); 180.155 is the as-grown weight
  update cycles set start_at='2026-11-22 19:15+05:30', end_at='2026-12-03 08:36+05:30', run_hours=252.60, weight_entering=33.895, net_weight=146.260, avg_batch_height=0.67, avg_growth=3.38, net_height=2.71, avg_growth_rate=round(2710/252.60,2),
    end_remark=concat_ws(' · ',end_remark,'CUTOVER_BACKLOG: source PE04 PE20 / PE09 Jun01-26 = 34 Pcs; 252:36h. Sheet end 180.155 ct / 3.38 mm (150.520 ct is after separation; the dates make 253:21h)') where id=c22;
  update batches set notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: C1 source PE04 PE20 / PE09 Jun01-26 = 34 Pcs. C2 ready, not started: sheet C2 shows 139.05 ct / 3.08 mm (app PKT-35 150.520 ct / 3.179 mm), M-1, No Belt, 01 pc in stock.') where id=p1059;
  update storage_boxes set note=concat_ws(' | ',note,'CUTOVER_BACKLOG: sheet C2 shows 139.05 ct / 3.08 mm (app 150.520 ct / 3.179 mm), M-1, No Belt, 01 pc in stock.') where box_no='PKT-35';

  -- 7. PE13 P1155: C1 confirmed, C2 ready
  if not exists (select 1 from cycles c join batches b on b.id=c.batch_id join chocolates h on h.id=c.output_chocolate_id where c.id=c13 and c.status='completed' and c.end_at=trip and c.weight_entering=23.845 and h.weight=59.700 and c.avg_batch_height=0.57 and c.avg_growth=1.56 and b.total_pieces=21) then raise exception 'P1155 C1 figures'; end if;
  update batches set recipe_id=s1, notes=concat_ws(' | ',notes,'CUTOVER_BACKLOG: C2 ready sheet shows 55.455 ct / 1.49 mm (app PKT-54 55.730 ct / 1.56 mm), Crack + Incl. Already, S-1, moly 5mm Flat 80Ø / 4.0/0.5(42) 60Ø.') where id=p1155;
  update storage_boxes set note=concat_ws(' | ',note,'CUTOVER_BACKLOG: C2 ready sheet shows 55.455 ct / 1.49 mm (app PKT-54 55.730 ct / 1.56 mm), Crack + Incl. Already, S-1, moly 5mm Flat 80Ø / 4.0/0.5(42) 60Ø.') where box_no='PKT-54';

  -- checks before commit
  if (select string_agg(concat_ws(':',m.code,b.batch_no,c.cycle_no,c.status,s.state,c.weight_entering),' ' order by m.code) from machine_state s join machines m on m.id=s.machine_id join cycles c on c.id=s.cycle_id join batches b on b.id=s.batch_id and b.id=c.batch_id where s.machine_id in (pe05,pe11,pe20,pe23,pe24))
    is distinct from 'PE05:P1015:6:running:operational:121.370 PE11:P1171:1:running:operational:40.915 PE20:P1033:2:running:operational:163.280 PE23:P1168:1:running:operational:30.035 PE24:P1080:7:running:operational:101.540' then raise exception 'CHECK machines'; end if;
  if (select string_agg(m.code||z.n||'/'||z.t||'/'||z.p,' ' order by m.code) from (select machine_id,count(*) n,sum(temp)::int t,sum(power)::int p from readings where cycle_id in (c23,c20,c24,c05,c11) and taken_at>trip and source='from_sheet' group by 1) z join machines m on m.id=z.machine_id)
    is distinct from 'PE112/1742/15200 PE205/4557/37500 PE233/3606/22800 PE245/5624/37742' then raise exception 'CHECK readings'; end if;
  if (select string_agg(n::text,',' order by o) from (select case cycle_id when c23 then 1 when c20 then 2 when c05 then 3 when c24 then 4 else 5 end o,count(*) n from cycle_segments where cycle_id in (c23,c20,c05,c24,c11) group by 1) z) is distinct from '2,2,2,1,1'
     or (select count(*) from cycle_segments where cycle_id in (c23,c20,c05,c24,c11) and end_at is null)<>5 then raise exception 'CHECK segments'; end if;
  if (select string_agg(n||'/'||h,' ' order by h) from (select count(*) n,round(avg(start_height),2) h from cycle_cell_heights where cycle_id in (c05,c24,c11) group by cycle_id) z) is distinct from '34/0.67 37/2.75 7/3.21' then raise exception 'CHECK start heights'; end if;
  if (select count(*)<>34 or count(distinct s.seed_no)<>34 or sum(s.weight)<>40.915 or min(s.seed_no)<>'S20511' or max(s.seed_no)<>'S20544' or bool_or(s.status<>'in_batch' or s.height<>0.67) from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=b11) then raise exception 'CHECK P1171 seeds'; end if;
  if exists (select 1 from batches group by batch_no having count(*)>1 and count(*) filter (where batch_no='P1171')>0) or exists (select 1 from seeds where seed_no like 'S205%' group by seed_no having count(*)>1) then raise exception 'CHECK duplicates'; end if;
  if (select status from chocolates where id=ch1016)<>'consumed' or not exists (select 1 from cycle_stages where id=load24 and batch_id=p1080 and cycle_id=c24) then raise exception 'CHECK CH_1016 / chamber load'; end if;
  if batch_weight_now(p1059)<>150.520 or batch_weight_now(p1155)<>55.730 or (select count(*) from cycles where batch_id in (p1059,p1155) and deleted_at is null)<>2 then raise exception 'CHECK P1059 / P1155'; end if;
  perform floor_batch_json(x) from unnest(array[p1168,p1033,p1080,p1015,b11,p1059,p1155]) x;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

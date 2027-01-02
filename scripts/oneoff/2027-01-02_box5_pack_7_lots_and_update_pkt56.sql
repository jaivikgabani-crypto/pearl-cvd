-- One-off, 02-01-2027 (owner, step 2 cutover): PKT-56 re-weighed (161.435 ct) and 7 lots packed in BOX-5 as PKT-66 … PKT-72. Dry run first, then committed once.
-- Fresh weights after the laser are in batch_continuations + weighed_lots (as PKT-42); the cycles keep the weight they came out with.
-- New blocks take the places (batch_cells) of the old input pieces, as PKT-40 / PKT-46; the old piece ids stay in the audit log. Piece weights are shares of the packet weight.
-- P1082 (PKT-66): the sheet calls its last cycle C3, the app has one cycle row (C1). P1049 (PKT-70) keeps 184.47 ct, bag slip 184.43 ct in the note.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; dev uuid := '06fbff3d-954c-4a45-bb82-bb22a9e24241'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; mainrun uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; box5 uuid := '653a662a-0f6d-4a6d-bdd0-cebca387ee7b'; pkt56 uuid := '2aa2d8c5-2779-4765-a42a-4b5763c1715f';
  pe04 uuid := 'a1456e10-cd96-4702-b075-174b387bc273'; pe13 uuid := '24e503f7-b09f-4724-861b-79ce1fa39e26'; pe14 uuid := 'd2def1b3-a527-44ea-a6a9-01aeb1856dcf'; pe15 uuid := '0d3b6875-3f42-4717-99bd-39bef12d06be'; pe19 uuid := '51702776-d995-40ca-a557-7d3612d9c2b3'; pe22 uuid := '7ecca840-854e-4252-870b-42317bdf5d2b';
  b46 uuid := '635b2b3d-9a59-48dc-a199-20fdd7774095'; b82 uuid := 'f7029903-bd6d-493b-a4e2-94a61ded4942'; b18 uuid := 'a57c34a2-1baf-43b3-9d70-56755422c3bc'; b15 uuid := '13161066-c0d8-4863-974a-dbdb68f9ced0'; b22 uuid := 'a2dc64de-a6e7-4e98-8708-096ebca59e42'; b49 uuid := '06446a81-390d-4966-85fe-a38903bd8832'; b19 uuid := '6fb3bf0c-7bd7-4703-89aa-2d1f62dfd146'; nb uuid := gen_random_uuid();
  c18 uuid := '7bbed22c-4175-46b8-a949-3ae101f170f9'; c15 uuid := '7d3fdaac-3336-4fcc-acb1-f906edd21f0c'; c49 uuid := '9656d86e-a073-48da-b471-6e2376b56fa4';
  ch526 uuid := '9f222f68-15b7-4432-a1d3-e7222798789d'; ch262 uuid := '3dda7944-f7b6-44ef-a400-baeaa9d0b00e'; ch215 uuid := '1e9ddb83-ae77-4024-9e1d-350fa136d632'; ch243 uuid := '1dc2830c-4026-42fa-8aaa-209d40ba61df';
  lj uuid := 'bb16dc53-42ec-4490-9fae-63af72956981'; lji uuid := 'e78859b3-f085-4900-a1f3-d8302ae88892'; man uuid[] := array['a1ffb371-2eb5-4304-bd34-0ef3692449e0','1f37be6e-f412-42ef-bad6-50e49cc890b8']::uuid[];
  cb text := 'CUTOVER_BACKLOG 02-01-2027: '; t timestamptz := now(); oldk uuid[]; stale uuid[]; ids uuid[]; q text; snap text; snap2 text; r record; hh numeric[]; i int; n int; sn bigint; b0 bigint; p0 int; k0 int; pno text; bno text; pid uuid; bk uuid; w numeric; left_ct numeric; j jsonb; made text := '';
begin
  set local lock_timeout = '10s';
  perform 1 from number_sequences where kind in ('packet_no','batch_no','barcode_block') and scope='' order by kind for update;
  select array_agg(c.block_id) into stale from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b19 and k.status='available';
  select array_agg(c.block_id)||stale into oldk from batch_cells c where c.batch_id in (b82,b49);
  -- everything that must not move (rows made here have created_at = now())
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>all(%1$L::uuid[]) and created_at is distinct from now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>all(%2$L::uuid[]) and created_at is distinct from now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>all(%3$L::uuid[]) and created_at is distinct from now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%4$L::uuid[]) and created_at is distinct from now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>all(%5$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%6$L and created_at is distinct from now()), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x where id<>all(%7$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id<>%8$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where id<>%9$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_outputs x where job_id<>%8$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_placements x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where created_at is distinct from now()), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from weighed_lots x where created_at is distinct from now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by lot_id,piece_id)) from weighed_lot_pieces x where piece_id not in (select block_id from batch_cells where batch_id=%10$L) and lot_id not in (select id from weighed_lots where created_at=now())))$q$,
    array[b46,b82,b18,b15,b22,b49,b19], array[c18,c15,c49], array[b18,b15,b22,b19], oldk, array[ch526,ch262,ch215,ch243], pkt56, man, lj, lji, b46);
  execute q into snap;

  -- guards: live numbers and the state of every target
  select max(substring(box_no from '^PKT-([0-9]+)')::int) into k0 from storage_boxes; select max(substring(block_no from 2)::bigint) into b0 from blocks where block_no ~ '^B[0-9]+$'; select max(substring(batch_no from 2)::int) into p0 from batches where batch_no ~ '^P[0-9]+$';
  if k0<>65 or (select string_agg(last_value::text,',' order by kind) from number_sequences where kind in ('packet_no','batch_no','barcode_block') and scope='') is distinct from concat_ws(',',b0,p0,k0) then raise exception 'live numbers moved: PKT-% B% P%', k0, b0, p0; end if;
  if (select string_agg(batch_no||':'||status||':'||total_pieces,' ' order by batch_no) from batches where id=any(array[b46,b82,b18,b15,b22,b49,b19]) and deleted_at is null) is distinct from 'P1046:growing:41 P1049:growing:10 P1082:growing:36 PE15/P00192:completed:40 PE18/P00334:completed:38 PE19/P00141:completed:42 PE22/P00144:completed:30' then raise exception 'batches changed'; end if;
  if (select string_agg(b.batch_no||':'||c.cycle_no||c.status,' ' order by b.batch_no,c.cycle_no) from cycles c join batches b on b.id=c.batch_id where b.id=any(array[b46,b82,b18,b15,b22,b49,b19])) is distinct from 'P1046:1completed P1049:1completed P1082:1completed PE15/P00192:2completed PE18/P00334:4completed PE19/P00141:1completed PE22/P00144:1completed' then raise exception 'cycles changed'; end if;
  if exists (select 1 from batch_continuations where batch_id=any(array[b46,b82,b18,b15,b22,b49,b19])) or exists (select 1 from machine_state where batch_id=any(array[b46,b82,b18,b15,b22,b49,b19])) then raise exception 'a target batch is continued or on a machine'; end if;
  if (select string_agg(batch_id::text||':'||cnt||':'||lo||'-'||hi||':'||u||':'||s,' ' order by batch_id::text) from (select c.batch_id, count(*) cnt, min(c.cell_no) lo, max(c.cell_no) hi, count(*) filter (where c.held_at_cycle is null and c.deleted_at is null) u, string_agg(distinct coalesce(k.status,s.status),'+' order by coalesce(k.status,s.status)) s from batch_cells c left join blocks k on k.id=c.block_id left join seeds s on s.id=c.seed_id where c.batch_id=any(array[b46,b82,b18,b15,b22,b49,b19]) group by 1) z)
     is distinct from (select string_agg(x,' ' order by x) from unnest(array[b46||':41:1-41:41:in_batch',b82||':36:1-36:36:in_batch',b49||':10:1-10:10:in_batch',b18||':38:1-38:38:consumed',b15||':40:1-40:40:consumed',b22||':30:1-30:30:consumed',b19||':42:1-42:42:available+consumed']) x) then raise exception 'pieces changed'; end if;
  if cardinality(stale)<>26 or exists (select 1 from blocks k where k.id=any(stale) and (k.box_id is not null or piece_at_work(k.id) or k.block_no !~ '^PE18/P000(28|57)/B')) or exists (select 1 from batch_cells c join batches b on b.id=c.batch_id where c.block_id=any(stale) and c.batch_id<>b19 and b.status<>'completed') then raise exception 'the 26 stale blocks changed'; end if;
  if (select count(*) from blocks k join batch_cells c on c.block_id=k.id where c.batch_id=b46 and k.box_id=pkt56 and k.height=3.87 and k.weight is null)<>41 or (select count(*) from blocks where box_id=pkt56)<>41 or (select in_box_id from storage_boxes where id=pkt56) is distinct from box5 then raise exception 'PKT-56 changed'; end if;
  if (select count(*) from blocks k join batch_cells c on c.block_id=k.id where c.batch_id=b82 and k.block_no='B'||(22167+c.cell_no) and k.height=1 and k.box_id is null and not piece_at_work(k.id))<>36 or (select count(*) from blocks k join batch_cells c on c.block_id=k.id where c.batch_id=b49 and k.block_no='B'||(21166+c.cell_no) and k.box_id is null and not piece_at_work(k.id))<>10 or batch_weight_now(b49)<>184.47 then raise exception 'P1082 / P1049 pieces changed'; end if;
  if (select string_agg(chocolate_no||status||coalesce(box_id::text,''),' ' order by chocolate_no) from chocolates where id=any(array[ch526,ch262,ch215,ch243])) is distinct from 'CH_215available CH_243available CH_262available CH_526at_laser' then raise exception 'chocolates changed'; end if;
  if (select job_no||status||input_weight::float from laser_jobs where id=lj) is distinct from 'LJ/0065issued204.19' or (select count(*) from laser_job_inputs where job_id=lj and id=lji and piece_id=ch526 and status='pending')<>1 or (select count(*) from laser_job_inputs where job_id=lj)<>1 or exists (select 1 from laser_job_outputs where job_id=lj) or exists (select 1 from handovers where id=lj and status<>'accepted') then raise exception 'LJ/0065 changed'; end if;
  if (select count(*) from box_manifest where id=any(man) and deleted_at is null and sr in (37,39) and chocolate_id in (ch526,'d43ed7d5-7f41-59b9-8a25-1e0f5a7217c3'))<>2 or (select box_role from storage_boxes where id=box5) is distinct from 'loading' or (select name from recipes where id=mainrun) is distinct from 'Main Run' then raise exception 'BOX-1 rows / BOX-5 / recipe changed'; end if;
  if (run_name_taken('AUG-02-26',pe04,site,null)).id is not null or (run_name_taken('AP-01-26',pe15,site,b15)).id is not null or (run_name_taken('MAR-02-26',pe19,site,b19)).id is not null then raise exception 'a run name is taken'; end if;

  -- A. LJ/0065 received (its 38 pieces are written below), CH_526 / 262 / 215 / 243 and the 26 stale C1 inputs consumed
  perform set_config('app.event_note',cb||'separated, its pieces are packed in BOX-5',true);
  update laser_job_inputs set status='received', mode='separate', received_at=t, received_by=deena, returned_by=(select issued_to_person from laser_jobs where id=lj) where id=lji;
  update laser_jobs set status='received', received_at=t, output_weight=164.770, loss_weight=204.190-164.770, loss_pct=round((204.190-164.770)*100/204.190,2), notes=concat_ws(' · ',notes,cb||'received 38 pcs, 164.770 ct, 4.18 mm. HT. OK, Separate/Side DLC/Same Ht Facing done') where id=lj;
  update chocolates set status='consumed', current_weight=0 where id=any(array[ch526,ch262,ch215,ch243]);
  perform set_config('app.event_note',cb||'went on in PE19 MAR-02-26 C1 (23-03-2026), was still shown as available',true);
  update blocks set status='consumed' where id=any(stale); get diagnostics n=row_count; if n<>26 then raise exception 'stale %', n; end if;
  perform set_config('app.event_note','',true);
  update box_manifest set deleted_at=t, note=concat_ws(' · ',note,cb||'not in BOX-1 any more, pieces are in BOX-5') where id=any(man);

  -- B. batches open again under their names; the new PE04 batch
  pno := 'P'||next_number('batch_no'); if pno<>'P'||(p0+1) then raise exception 'batch number %', pno; end if;
  insert into batches(id,batch_no,site_id,recipe_id,start_type,seed_size,total_pieces,total_weight,loaded_at,status,device_id,ident_machine_id,ident_run,notes)
  values (nb,pno,site,mainrun,'batch',20,7,55.71,'2026-09-13 19:35+05:30','growing',dev,pe04,'AUG-02-26',cb||'Origin PE04/PE13/PE14 AUG-02-26, 7 pcs 20x20 MSV. Sheet recipe M-1. Next cycle C4, no machine');
  update batches set status='growing', machine_id=null, notes=concat_ws(' | ',notes,cb||'PKT-67 in BOX-5, next cycle C5. Sheet recipe M-1') where id=b18;
  update batches set status='growing', machine_id=null, ident_machine_id=pe15, ident_run='AP-01-26', notes=concat_ws(' | ',notes,cb||'PKT-68 in BOX-5, next cycle C3. Sheet recipe M-1') where id=b15;
  update batches set status='growing', machine_id=null, ident_machine_id=pe22, ident_run='APR-01-26', notes=concat_ws(' | ',notes,cb||'PKT-69 in BOX-5, next cycle C3. Run name APR-01-26 confirmed by Jaivik (the older note says Apr02-26). Sheet recipe M-1') where id=b22;
  update batches set status='growing', machine_id=null, ident_machine_id=pe19, ident_run='MAR-02-26', total_pieces=25, notes=concat_ws(' | ',notes,cb||'PKT-71 in BOX-5, next cycle C6. 42 pcs at C1, 26 at C2 (16 held), 25 from C3. C1 blocks were PE18/P00028/B161-B180 and PE18/P00057/B1-B6. Sheet recipe M-1') where id=b19;
  update batches set notes=concat_ws(' | ',notes,cb||'PKT-66 in BOX-5, 146.995 ct after laser, height 4.18 mm (1.00 was wrong). The sheet has the 26-11-26 end (257:25h, 197.525 ct) as C3; the app has only this one cycle, as C1') where id=b82;
  update batches set notes=concat_ws(' | ',notes,cb||'PKT-70 in BOX-5, 184.47 ct after polish (bag slip 184.43 ct)') where id=b49;
  update batches set notes=concat_ws(' | ',notes,cb||'PKT-56 re-weighed 161.435 ct (was 210.530), 41 pcs, 3.87 mm, Document 107') where id=b46;

  -- C. cycles of the sheets (PE22 C2, PE19 C2-C5, PE04 C1-C3); run hours are decimal hours, weights and heights as on the sheets
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,run_hours,weight_entering,output_weight,net_weight,avg_batch_height,avg_growth,net_height,avg_growth_rate,end_remark,device_id)
  select gen_random_uuid(),v.b,v.m,site,v.n,v.run,'batch',(v.s||'+05:30')::timestamptz,t,(v.e||'+05:30')::timestamptz,t,'completed',false,'pieces',v.h,v.w0,v.w1,v.w1-v.w0,v.h0,v.h1,v.h1-v.h0,v.g,cb||'from the paper sheet, recipe M-1 · '||v.rem,dev
    from (values (b22,pe22,2,'PE22/APR-01-26','2026-04-30 07:46','2026-05-06 14:45',137.83,154.700,229.440,2.63,3.78,8.33,'30 pcs, 137:50h'),
      (b19,pe19,2,'PE19/MAR-02-26','2026-04-10 07:11','2026-04-18 08:45',193.00,36.77,113.99,0.99,2.71,8.95,'26 pcs, 16 held, 193:00h'),
      (b19,pe19,3,'PE19/MAR-02-26','2026-05-24 22:44','2026-06-02 09:50',209.50,82.40,159.31,2.53,4.08,7.67,'25 pcs, 209:30h'),
      (b19,pe19,4,'PE19/MAR-02-26','2026-07-09 16:15','2026-07-09 17:15',1.00,128.405,128.405,4.04,4.04,null,'25 pcs, 1:00h, aborted: N2 flow error'),
      (b19,pe19,5,'PE19/MAR-02-26','2026-08-14 07:16','2026-08-16 09:20',50.00,128.405,141.80,4.04,4.34,6.12,'25 pcs, 50:00h, chiller issue'),
      (nb,pe13,1,'PE04/AUG-02-26','2026-09-13 19:35','2026-09-14 15:40',20.00,55.71,60.39,1.61,1.73,6.35,'7 pcs, 20:00h, some hot, some cold'),
      (nb,pe13,2,'PE04/AUG-02-26','2026-09-27 03:07','2026-10-01 18:30',99.10,41.05,69.605,1.18,1.88,7.14,'7 pcs, 99:06h, multiple inclusion'),
      (nb,pe14,3,'PE04/AUG-02-26','2026-10-24 23:58','2026-10-27 23:30',71.50,54.515,72.140,1.58,2.04,6.51,'7 pcs, 71:30h, multiple inclusion')) v(b,m,n,run,s,e,h,w0,w1,h0,h1,g,rem);
  update cycles set output_type='pieces', end_remark=concat_ws(' · ',end_remark,cb||'chocolate separated, pieces in BOX-5') where id in (c18,c15);
  update cycles set run_hours=347.83, end_remark=concat_ws(' · ',end_remark,cb||'run hours 347:50h from the sheet') where id=c49 and run_hours is null; get diagnostics n=row_count; if n<>1 then raise exception 'P1049 C1 hours'; end if;
  -- PE19: 17 of the 42 places did not go on (which pieces is not on the sheet)
  update batch_cells set held_at_cycle=case when cell_no=26 then 3 else 2 end, hold_reason=cb||case when cell_no=26 then '25 pcs from C3, which one left is not recorded' else '16 held on the C2 sheet, which pieces is not recorded' end, released_at=t, released_to='not in PKT-71' where batch_id=b19 and cell_no>25;

  -- D. the 7 packets
  for r in select * from (values
      (1,b82,1,36,146.995,4.18,'PE11 NOV01-26 (36 pcs)','146.995 ct after laser, 4.18 mm. Belt, Separate/Side DLC/Same Ht Facing done. CH_1064, sheet C3 ended 26-11-26 (257:25h, 197.525 ct)'),
      (2,b18,4,38,164.770,4.18,'PE18 SEP02-26 · next C5 (38 pcs)','164.770 ct after laser, 4.18 mm. HT. OK, Separate/Side DLC/Same Ht Facing done. CH_526, LJ/0065'),
      (3,b15,2,40,184.620,3.59,'PE15 AP-01-26 · next C3 (40 pcs)','184.620 ct after laser (bag sticker 184.58 ct, re-weighed 184.620 ct), 3.59 mm. Separate/Side DLC/Same Ht Facing done. CH_262'),
      (4,b22,2,30,195.035,3.78,'PE22 APR-01-26 · next C3 (30 pcs)','195.035 ct after laser, 3.78 mm, in two 15-pc inner bags 98.590 + 96.445 ct. Hitting OK / Polish; Separate/Side DLC/Same Ht Facing done. CH_215'),
      (5,b49,1,10,184.47,null,'PE13 SEP01-26 · next C2 (10 pcs)','184.47 ct after polish, avg 4.38 mm, 20x20. Bag slip 184.43 ct. CH_1050'),
      (6,b19,5,25,125.390,4.34,'PE19 MAR-02-26 · next C6 (25 pcs)','125.390 ct after laser (confirmed by Jaivik), 4.34 mm. Belt, Separate/Side DLC/Same Ht Facing done'),
      (7,nb,3,7,58.080,1.74,'PE04 AUG-02-26 · next C4 (7 pcs)','58.080 ct, avg 1.74 mm (1.75, 1.81, 1.72, 1.66, 1.73, 1.73, 1.78). PE04/PE13/PE14 AUG-02-26, 20x20 MSV')) v(ix,b,done,pcs,ct,h,nm,nt) order by ix loop
    sn := next_number('packet_no'); if sn<>k0+r.ix then raise exception 'packet number %', sn; end if;
    insert into storage_boxes(box_no,name,note,site_id,purpose,active,device_id) values ('PKT-'||sn,r.nm,'CUTOVER_BACKLOG: '||r.nt,site,'packet',true,dev) returning id into pid;
    hh := case when r.ix=7 then array[1.75,1.81,1.72,1.66,1.73,1.73,1.78] else array_fill(r.h,array[r.pcs]) end; left_ct := r.ct;
    perform set_config('app.event_note',cb||'PKT-'||sn||' '||r.nm||', '||r.ct||' ct together',true);
    if r.ix=1 then   -- same blocks, height corrected, weight = share of the fresh weight
      perform app_event('measured');
      update blocks k set height=4.18, size_band_id=coalesce(band_for_height(4.18),k.size_band_id), weight=case when c.cell_no=36 then 146.995-35*round(146.995/36,3) else round(146.995/36,3) end from batch_cells c where c.batch_id=b82 and k.id=c.block_id;
      get diagnostics n=row_count; if n<>36 then raise exception 'P1082 %', n; end if; perform app_event(null);
    elsif r.ix<>5 then
      for i in 1..r.pcs loop
        sn := next_number('barcode_block'); if sn<>b0+1 then raise exception 'block number %', sn; end if; b0 := sn; bno := 'B'||sn;
        w := case when i=r.pcs then left_ct else round(r.ct*hh[i]/(select sum(x) from unnest(hh) x),3) end; left_ct := left_ct-w;
        insert into blocks(block_no,barcode,site_id,size_band_id,weight,height,grow_count,status,device_id) values (bno,'3'||lpad(sn::text,9,'0'),site,band_for_height(hh[i]),w,hh[i],1,'in_batch',dev) returning id into bk;
        if r.ix=7 then insert into batch_cells(batch_id,cell_no,"row",col,piece_type,block_id,added_at_cycle,device_id) values (nb,i,(array[1,1,2,2,2,3,3])[i],(array[1,2,1,2,3,1,2])[i],'block',bk,1,dev);
        else update batch_cells set block_id=bk, seed_id=null, piece_type='block' where batch_id=r.b and cell_no=i; get diagnostics n=row_count; if n<>1 then raise exception 'cell % of %', i, r.nm; end if; end if;
        if r.ix=2 then insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no,weight,height,device_id) values (lj,lji,'cell_piece','block',bk,bno,i,w,hh[i],dev); end if;
        if i=1 then made := made||' | '||r.nm||' '||bno; elsif i=r.pcs then made := made||'-'||bno; end if;
      end loop;
    end if;
    select array_agg(block_id order by cell_no) into ids from batch_cells where batch_id=r.b and held_at_cycle is null and deleted_at is null;
    if r.ix<>5 then   -- P1049 keeps its polish weight and heights
      perform weigh_lot('backlog',pid,site,t,r.ct,ids);
      insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by) select gen_random_uuid(),r.b,r.done,r.ct,(select jsonb_object_agg(g::text,hh[g]) from generate_series(1,r.pcs) g),'[]','[]',t,deena,deena,deena;
    end if;
    update blocks set box_id=pid where id=any(ids); get diagnostics n=row_count; if n<>r.pcs then raise exception '% packed %', r.nm, n; end if;
    update storage_boxes set in_box_id=box5 where id=pid;
  end loop;
  perform set_config('app.event_note','',true);

  -- E. PKT-56 re-weighed (the cycle keeps the 210.530 ct it came out with)
  select array_agg(block_id order by cell_no) into ids from batch_cells where batch_id=b46;
  perform weigh_lot('backlog',pkt56,site,t,161.435,ids);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by) select gen_random_uuid(),b46,1,161.435,(select jsonb_object_agg(g::text,3.87) from generate_series(1,41) g),'[]','[]',t,deena,deena,deena;
  update storage_boxes set note=concat_ws(' · ',note,cb||'fresh re-weigh 161.435 ct after laser (was 210.530 ct), 41 pcs, 3.87 mm, Document 107') where id=pkt56;
  set constraints all immediate;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  for r in select * from (values ('PKT-56',b46,1,41,161.435,3.87),('PKT-66',b82,1,36,146.995,4.18),('PKT-67',b18,4,38,164.770,4.18),('PKT-68',b15,2,40,184.620,3.59),('PKT-69',b22,2,30,195.035,3.78),('PKT-70',b49,1,10,184.47,4.38),('PKT-71',b19,5,25,125.390,4.34),('PKT-72',nb,3,7,58.080,1.74)) v(pk,b,done,pcs,ct,h) loop
    j := floor_batch_json(r.b); select array_agg(k.id) into ids from blocks k join storage_boxes s on s.id=k.box_id where s.box_no=r.pk and s.in_box_id=box5 and k.status='in_batch' and not piece_at_work(k.id);
    if j->>'status'<>'growing' or j->>'machine' is not null or (j->>'weight_now')::numeric is distinct from r.ct or batch_weight_now(r.b) is distinct from r.ct or greatest((j->>'cycles_done')::int,(j#>>'{last_cycle,cycle_no}')::int)<>r.done or jsonb_array_length(j->'cells')<>r.pcs or j#>>'{route,at}' is distinct from 'lab' or j#>>'{last_cycle,output}' is distinct from 'pieces' then raise exception 'CHECK % app view %', r.pk, j-'cells'; end if;
    if coalesce(cardinality(ids),0)<>r.pcs or (select z.ct<>r.ct or z.about or z.missing<>0 from pieces_ct(ids) z) or (select count(*)<>r.pcs or round(avg(value::numeric),2)<>r.h from jsonb_each_text(j->'now_heights')) or (select round(avg(height),2)<>r.h from blocks where id=any(ids)) or exists (select 1 from unnest(ids) x where not exists (select 1 from batch_cells c where c.batch_id=r.b and c.block_id=x and c.held_at_cycle is null)) then raise exception 'CHECK % pieces % % %', r.pk, cardinality(ids), pieces_ct(ids), j->'now_heights'; end if;
    if r.pk not in ('PKT-56','PKT-70') and (select sum(weight) from blocks where id=any(ids))<>r.ct then raise exception 'CHECK % block weights', r.pk; end if;
  end loop;
  if (select count(*) from cycles where created_at=now())<>8 or (select count(*) from blocks where created_at=now())<>140 or (select count(*) from storage_boxes where created_at=now())<>7 or (select count(*) from batches where created_at=now())<>1 or (select count(*) from batch_continuations where created_at=now())<>7 or (select count(*) from laser_job_outputs where job_id=lj)<>38 or (select sum(weight) from laser_job_outputs where job_id=lj)<>164.770 then raise exception 'CHECK counts'; end if;
  if exists (select 1 from cycles a join cycles b on b.machine_id=a.machine_id and b.id<>a.id and b.deleted_at is null and b.start_at<a.end_at and coalesce(b.end_at,now())>a.start_at where a.created_at=now()) then raise exception 'CHECK machine time overlap'; end if;
  if (select count(*) from batch_cells where batch_id=b19 and held_at_cycle is null)<>25 or exists (select 1 from blocks where id=any(stale) and status<>'consumed') or exists (select 1 from chocolates where id=any(array[ch526,ch262,ch215,ch243]) and (status<>'consumed' or box_id is not null)) then raise exception 'CHECK PE19 / chocolates'; end if;
end $$;
commit;

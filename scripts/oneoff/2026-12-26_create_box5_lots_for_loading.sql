-- 26-12-2026 (owner): BOX-5 "Lots for Loading" with 11 settled packets (PKT-36..PKT-46, 326 pcs), each on a batch that continues at its next cycle. CUTOVER_BACKLOG.
-- Cycle data: the 108-page scan of the paper sheets (Document 92). Packets #1, #4, #10, #12, #16 and P1019 are held back.
--  · existing batches continued: #2 P1145 (its saved cycle is C2, C1 added), #7 PE05/P00114 (C2-C4 added), #15 PE02/P00323 (C3 added). The other 8 are new; cancelled PE19/P00286 stays as it is
--  · pieces stay 'in_batch' on their batch and lie in the packet; starting the next cycle takes them out. New blocks for every lot but P1145: PE02/P00323's old seeds are partly in the live PE07/P00284
--  · piece weight / height = the packet's weight / pcs and its average height, NOT measured
--  · PE05/P00114 had 30 pcs, the packet 29 (1 hold on the C2 sheet; which one is not recorded: cell 30 is taken out)
--  · #11 C1-C3 and #13 C1-C2 are not in the scan: point placeholders before the first known cycle, on the lot's first machine
--  · #5 C2-C5 ends = start + run hours; #6 C1 end month (30-08 -> 30-09) and #14 C2 end (night of 9 to 10-08, 229:42 h) corrected
--  · #15: Kodllin's C2 (to 14-10, 113 h) covered C2 + C3: C2 now ends after 24:12 h, C3 = 11-10 05:40 to 14-10 12:16 (78:24 h); C2 keeps Kodllin's result values
--  · #9: 147.95 ct / 4.30 mm at C1 close, 125.315 ct / 4.09 mm after polish = a received polish job with placeholder dates; the weight is a batch_continuations row (a weighed polish return needs a photo, there is none)
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  b2 uuid := 'e98ee65d-7bf3-492b-8c58-80b4301b61a3'; b7 uuid := 'cdb31a33-2536-4326-99a6-a4e7109d2fca'; b15 uuid := '78ec0a04-3b60-484e-8255-6d4693dfb97c';
  c2 uuid := 'eb0c68b4-3409-46fd-a4d0-a2e94aaae058'; c15 uuid := '1bc00cfa-2c4c-42a4-8e97-48e7fbe9b287'; pj19 uuid := 'a320080b-1ad5-4115-b14d-b93fc4787485';
  pj uuid := gen_random_uuid(); box5 uuid := gen_random_uuid(); t timestamptz := now(); r record; x record; j jsonb; sn bigint; kid uuid; q text; snap text; snap2 text; bad text; tag text := 'CUTOVER_BACKLOG';
begin
  create temp table lot(p int, bid uuid, isnew boolean, pno text, mc text, im text, run text, pcs int, ct numeric, h numeric, nxt int, size int, src text, pkt uuid) on commit drop;
  insert into lot select v.p, coalesce(v.b, gen_random_uuid()), v.b is null, 'PKT-'||v.k, v.mc, v.im, v.run, v.pcs, v.ct, v.h, v.nxt, v.size, v.src, gen_random_uuid() from (values
    (2,b2,36,'PE16','PE16','NOV02-26',31,69.710,1.67,3,10,'PE20/PE09/JUN01-26 28 pcs + mix 3'),
    (3,null,37,'PE19','PE19','SEP01-26',30,99.570,2.46,3,10,'the sheet names cancelled PE19/P00286'),
    (5,null,38,'PE14','PE11','JUL02-26',30,264.340,5.80,6,10,'C1 on PE11 with 36 pcs, then PE14 with 30'),
    (6,null,39,'PE14','PE14','SEP01-26',7,77.320,1.91,3,20,'PE08-AUG01 2 pcs, PE04-MAY01 2, PE10-MAY02 3'),
    (7,b7,40,'PE05','PE05','FEB02-26',29,149.990,3.60,5,9,'label 149.97 ct'),
    (8,null,41,'PE01','PE01','APR02-26',28,190.120,3.61,5,10,'label 190.08 ct; 31 pcs at C1, 3 on hold'),
    (9,null,42,'PE21','PE21','JUL03-26',24,125.315,4.09,2,10,'C1 closed at 147.95 ct / 4.30 mm, then polished'),
    (11,null,43,'PE25','PE08','AUG02-26',30,297.785,3.86,6,10,'C1-C3 not in the scan; before C5 3 pcs on hold, 3 added from PE09-MAY02-26'),
    (13,null,44,'PE30','PE11','JUL03-26',46,187.960,3.05,4,10,'C1-C2 not in the scan'),
    (14,null,45,'PE21','PE21','JUL01-26',30,150.310,4.00,4,10,'PE07/JAN02-26; 42 pcs at C1, 34 at C2 (8 hold), 30 at C3 (4 hold)'),
    (15,b15,46,'PE09','PE02','OCT01-26',41,208.015,4.46,6,10,'PE23-FEB01-26')) v(p,b,k,mc,im,run,pcs,ct,h,nxt,size,src);
  -- cycles to add (IST): packet, cycle, machine, start, end, run hours, height in, out, ct in, out, remark
  create temp table cyc on commit drop as select v.p,v.no,v.mc,(v.s::timestamp at time zone 'Asia/Kolkata') s,(v.e::timestamp at time zone 'Asia/Kolkata') e,v.hrs::numeric,v.h0::numeric,v.h1::numeric,v.w0::numeric,v.w1::numeric,v.rem from (values
    (2,1,'PE16','2026-11-24 11:17','2026-11-27 00:53',61.42,0.60,1.03,28.375,46.680,null),
    (3,1,'PE19','2026-09-04 13:54','2026-09-10 15:06',144.80,0.72,1.56,27.960,62.690,null),
    (3,2,'PE19','2026-10-03 08:02','2026-10-11 06:34',190.00,1.21,2.46,43.205,99.570,null),
    (5,1,'PE11','2026-07-20 01:23','2026-07-24 22:12',116.50,0.78,1.64,41.320,96.680,'36 pcs'),
    (5,2,'PE14','2026-08-05 18:42','2026-08-12 03:20',152.63,1.41,2.67,60.250,124.240,'end = start + run hours'),
    (5,3,'PE14','2026-08-13 06:43','2026-08-16 08:58',74.25,2.67,3.15,124.240,154.980,'chiller issue; end = start + run hours'),
    (5,4,'PE14','2026-08-28 04:45','2026-09-05 09:17',196.53,2.67,4.42,114.595,207.720,'end = start + run hours'),
    (5,5,'PE14','2026-09-16 02:23','2026-09-24 14:33',204.17,4.22,5.80,173.690,264.340,'end = start + run hours'),
    (6,1,'PE14','2026-09-25 07:58','2026-09-30 18:45',130.43,0.77,1.67,31.295,68.535,'sheet writes the end as 30/8'),
    (6,2,'PE14','2026-10-20 06:50','2026-10-24 10:06',99.00,1.33,1.91,51.350,77.320,null),
    (7,2,'PE05','2026-04-17 04:11','2026-04-27 04:17',239.53,1.00,2.39,38.850,104.950,'29 pcs, 1 hold'),
    (7,3,'PE05','2026-05-11 07:33','2026-05-17 21:02',171.63,2.28,3.67,83.365,146.620,'29 pcs, 1 hold; hours as on the sheet (157:13 + 14:25)'),
    (7,4,'PE05','2026-05-29 15:56','2026-06-05 13:20',165.00,2.00,3.60,72.410,149.990,'29 pcs'),
    (8,1,'PE01','2026-04-16 16:40','2026-04-17 09:13',16.50,0.54,0.72,32.235,39.285,'31 pcs'),
    (8,2,'PE01','2026-04-18 06:31','2026-04-26 21:54',206.90,0.72,2.88,39.285,159.820,'31 pcs'),
    (8,3,'PE01','2026-05-11 07:42','2026-05-14 02:20',66.33,2.73,3.27,134.380,163.760,'30 pcs, 1 hold'),
    (8,4,'PE01','2026-05-26 00:11','2026-05-30 01:40',97.25,3.12,3.61,140.050,190.120,'28 pcs, 3 hold'),
    (9,1,'PE21','2026-08-25 02:00','2026-08-30 11:05',128.75,3.40,4.30,109.680,147.950,null),
    (11,1,'PE08','2026-09-16 12:00','2026-09-16 12:00',null,null,null,null,null,'placeholder'),
    (11,2,'PE08','2026-09-17 12:00','2026-09-17 12:00',null,null,null,null,null,'placeholder'),
    (11,3,'PE08','2026-09-18 12:00','2026-09-18 12:00',null,null,null,null,null,'placeholder'),
    (11,4,'PE25','2026-09-19 14:47','2026-09-26 07:20',160.08,1.77,2.55,132.500,203.740,null),
    (11,5,'PE25','2026-10-16 04:36','2026-10-23 19:13',182.12,2.24,3.86,167.880,297.785,null),
    (13,1,'PE11','2026-09-04 12:00','2026-09-04 12:00',null,null,null,null,null,'placeholder'),
    (13,2,'PE11','2026-09-05 12:00','2026-09-05 12:00',null,null,null,null,null,'placeholder'),
    (13,3,'PE30','2026-09-06 13:40','2026-09-16 21:32',247.67,1.91,3.05,111.715,187.960,'label says 241:40 hrs'),
    (14,1,'PE21','2026-07-17 08:20','2026-07-22 22:03',133.40,0.69,1.85,40.520,110.240,'42 pcs; closing ct may read 113.24'),
    (14,2,'PE21','2026-07-31 10:20','2026-08-10 00:34',229.70,1.89,3.78,82.395,178.290,'34 pcs, 8 hold'),
    (14,3,'PE21','2026-08-21 07:50','2026-08-24 12:52',76.83,3.40,4.00,123.780,150.310,'30 pcs, 4 hold; auto shut'),
    (15,3,'PE09','2026-10-11 05:40','2026-10-14 12:16',78.40,null,1.32,null,65.220,'missing in Kodllin: its C2 covered both runs')) v(p,no,mc,s,e,hrs,h0,h1,w0,w1,rem);

  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id not in (select bid from lot)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where batch_id not in (select bid from lot)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id not in (select bid from lot)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where box_id is null or box_id not in (select pkt from lot)) = %5$L,
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where chocolate_no not in ('CH_146','CH_500')),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%1$L and id not in (select pkt from lot)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where id not in (%2$L,%3$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x where id<>%2$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x))$q$, box5, pj, pj19, b2,
    (select md5(string_agg(to_jsonb(k)::text,'' order by id)) from blocks k where id not in (select block_id from batch_cells where batch_id=b2 and block_id is not null)));
  -- before the write the blocks part is not comparable (P1145's 31 blocks are still outside their packet): it is the only part that reads f before and t after
  execute q into snap;

  -- guards
  if (select sum(pcs) from lot)<>326 or (select count(*) from lot)<>11 then raise exception 'not 11 packets / 326 pcs'; end if;
  if (select last_value from number_sequences where kind='box_no' and scope='')<>4 or (select last_value from number_sequences where kind='packet_no' and scope='')<>35 then raise exception 'the next box / packet is not BOX-5 / PKT-36'; end if;
  select string_agg(l.im||' '||l.run,', ') into bad from lot l join machines m on m.code=l.im where (run_name_taken(l.run,m.id,site,l.bid)).id is not null; if bad is not null then raise exception 'name taken: %', bad; end if;
  if (select count(*)<>1 or min(cycle_no)<>1 or min(output_weight)<>69.71 from cycles where batch_id=b2) then raise exception 'P1145 changed'; end if;
  if (select string_agg(cycle_no||status,',' order by cycle_no) from cycles where batch_id=b7) is distinct from '1completed' or (select status from batches where id=b7)<>'completed' then raise exception 'PE05/P00114 changed'; end if;
  if (select string_agg(cycle_no||status,',' order by cycle_no) from cycles where batch_id=b15) is distinct from '1completed,2completed,4completed,5completed' or (select status from batches where id=b15)<>'completed' then raise exception 'PE02/P00323 changed'; end if;
  if (select status from chocolates where chocolate_no='CH_146')<>'available' or (select status from chocolates where chocolate_no='CH_500')<>'in_machine' then raise exception 'chocolates changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b2 and c.held_at_cycle is null and k.status='in_batch' and k.box_id is null)<>31 then raise exception 'P1145 pieces changed'; end if;

  -- 1. batches
  insert into batches(id,batch_no,machine_id,site_id,recipe_id,start_type,seed_size,total_pieces,total_weight,loaded_at,status,ident_machine_id,ident_run,former_nos,notes)
  select l.bid,'P'||next_number('batch_no'),null,site,'0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc','batch',l.size,l.pcs,coalesce((select w0 from cyc where cyc.p=l.p and no=1),0),(select min(s) from cyc where cyc.p=l.p),'growing',m.id,l.run,'[]'::jsonb,
    tag||' 26-12-2026: BOX-5 Lots for Loading #'||l.p||' ('||l.pno||'), next cycle C'||l.nxt||' · '||l.src from (select * from lot where isnew order by p) l join machines m on m.code=l.im;
  update batches b set status='growing', machine_id=null, ident_machine_id=m.id, ident_run=l.run, total_pieces=l.pcs, notes=concat_ws(' | ',b.notes,tag||' 26-12-2026: BOX-5 Lots for Loading #'||l.p||' ('||l.pno||'), next cycle C'||l.nxt||' · '||l.src)
    from lot l join machines m on m.code=l.im where b.id=l.bid and not l.isnew;

  -- 2. cycles: the saved ones first, then the missing ones
  update cycles set cycle_no=2, start_at='2026-12-09 07:54+05:30', end_at='2026-12-14 02:01+05:30', run_hours=113.67, weight_entering=34.285, net_weight=35.425, avg_batch_height=0.83, avg_growth=1.67, net_height=0.84, avg_growth_rate=7.39, output_type='pieces',
    end_remark=concat_ws(' · ',end_remark,tag||': C2 from the paper sheet (it writes growth 0.94 mm / 8.30)') where id=c2;
  update polish_jobs set after_cycle=2 where id=pj19;
  update cycles set end_at='2026-10-10 19:05+05:30', run_hours=24.20, end_remark=concat_ws(' · ',end_remark,tag||': C2 stopped after 24:12 h; Kodllin had C2 + C3 as one run to 14-10 12:16 (113.38 h), the result values here are after C3') where batch_id=b15 and cycle_no=2;
  update cycles set output_type='pieces' where id=c15;
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,start_at,start_entered_at,end_at,end_entered_at,status,is_final,output_type,output_weight,weight_entering,net_weight,avg_batch_height,avg_growth,net_height,avg_growth_rate,run_hours,end_remark)
  select gen_random_uuid(),l.bid,m.id,site,c.no,l.im||'/'||l.run,'batch',c.s,t,c.e,t,'completed',false,case when c.no=l.nxt-1 then 'pieces' else 'chocolate' end,c.w1,c.w0,c.w1-c.w0,c.h0,c.h1,c.h1-c.h0,round((c.h1-c.h0)*1000/c.hrs,2),c.hrs,
    case when c.rem='placeholder' then tag||': cycle not in the scan, dates are placeholders' else concat_ws(' · ',tag||': from the paper sheet',c.rem) end
    from cyc c join lot l on l.p=c.p join machines m on m.code=c.mc;
  update chocolates set status='consumed' where chocolate_no='CH_146';
  update chocolates set status='consumed', current_weight=0 where chocolate_no='CH_500';

  -- 3. pieces: one block per piece, with its share of the packet weight and the average height
  update batch_cells set held_at_cycle=2, hold_reason=tag||': 1 hold on the C2 sheet, which piece is not recorded', released_at=t, released_to='not in packet #7' where batch_id=b7 and cell_no=30;
  for r in select l.*, b.batch_no from lot l join batches b on b.id=l.bid order by l.p loop
    for n in 1..r.pcs loop
      perform set_config('app.event_note',tag||': '||r.pno||' BOX-5 #'||r.p||', '||r.batch_no||' cell '||n||' · weight and height are the packet average, not measured'
        ||coalesce((select ' · grown on '||coalesce(s.seed_no,k.block_no) from batch_cells c left join seeds s on s.id=c.seed_id left join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.cell_no=n and r.p<>2),''),true);
      if r.p=2 then
        update blocks set weight=trunc(r.ct/r.pcs,3)+case when n<=round((r.ct-trunc(r.ct/r.pcs,3)*r.pcs)*1000) then 0.001 else 0 end, height=r.h where id=(select block_id from batch_cells where batch_id=r.bid and cell_no=n);
      else
        sn := next_number('barcode_block'); kid := gen_random_uuid();
        insert into blocks(id,block_no,barcode,site_id,status,weight,height) values (kid,'B'||sn,'3'||lpad(sn::text,9,'0'),site,'in_batch',trunc(r.ct/r.pcs,3)+case when n<=round((r.ct-trunc(r.ct/r.pcs,3)*r.pcs)*1000) then 0.001 else 0 end,r.h);
        if r.isnew then insert into batch_cells(batch_id,cell_no,row,col,piece_type,block_id,added_at_cycle) values (r.bid,n,(n-1)/10+1,(n-1)%10+1,'block',kid,1);
        else update batch_cells set piece_type='block', block_id=kid, seed_id=null where batch_id=r.bid and cell_no=n; end if;
      end if;
    end loop;
  end loop;
  perform set_config('app.event_note','',true);
  insert into cycle_cell_heights(cycle_id,cell_id,final_height) select y.id,c.id,coalesce(y.avg_growth,l.h) from lot l join cycles y on y.batch_id=l.bid and y.cycle_no=l.nxt-1 join batch_cells c on c.batch_id=l.bid and c.held_at_cycle is null
    on conflict (cycle_id,cell_id) do update set final_height=excluded.final_height;

  -- 4. #9 came back from polish
  insert into polish_jobs(id,job_no,batch_id,site_id,after_cycle,sides,side,issued_at,issued_to,issued_by,status,received_at,received_by,returned_by,acid_status,notes)
  select pj,'PJ/'||lpad(next_number('polish_job')::text,4,'0'),bid,site,1,1,'growth','2026-08-31 10:00+05:30',satya,deena,'received','2026-09-01 10:00+05:30',deena,satya,'done',tag||': polished before BOX-5 (147.950 -> 125.315 ct, 4.30 -> 4.09 mm) · dates, side and people are placeholders' from lot where p=9;
  insert into polish_job_pieces(job_id,cell_id,cell_no,piece_type,piece_id,piece_no,height_before,height_after,sides,side,prev_status)
  select pj,c.id,c.cell_no,'block',k.id,k.block_no,4.30,4.09,1,'growth','in_batch' from lot l join batch_cells c on c.batch_id=l.bid join blocks k on k.id=c.block_id where l.p=9;
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id)
  select gen_random_uuid(),l.bid,1,l.ct,(select jsonb_object_agg(cell_no::text,l.h) from batch_cells where batch_id=l.bid),'[]','[]',t,deena from lot l where l.p=9;
  update handovers set status='accepted', done_at='2026-08-31 10:00+05:30', done_by=satya where id=pj;

  -- 5. BOX-5 and its packets
  j := box_create(jsonb_build_object('box_id',box5,'purpose','any','site_id',site,'name','Lots for Loading','note','Polished packets ready to make / load batches · '||tag),now());
  if j->>'box_no'<>'BOX-5' then raise exception 'got %', j->>'box_no'; end if;
  for r in select * from lot order by p loop
    j := box_create(jsonb_build_object('box_id',r.pkt,'purpose','packet','site_id',site,'name','Lot #'||r.p||' · '||r.mc||case when r.im<>r.mc then ' ('||r.im||' '||r.run||')' else ' '||r.run end||' · next C'||r.nxt||' ('||r.pcs||' pcs)',
      'note',case when r.p=9 then 'after polish' else 'before laser — operator to enter actual weight & height when making batch' end||' · '||tag,
      'block_ids',(select jsonb_agg(block_id order by cell_no) from batch_cells where batch_id=r.bid and held_at_cycle is null)),now());
    if j->>'box_no'<>r.pno then raise exception 'expected %, got %', r.pno, j->>'box_no'; end if;
    perform box_edit(jsonb_build_object('box_id',r.pkt,'in_box_id',box5),now());
  end loop;

  -- checks before commit
  for r in select * from lot order by p loop
    select count(*) n, sum(k.weight) w, avg(k.height) h, count(*) filter (where k.status='in_batch' and c.batch_id=r.bid and c.held_at_cycle is null) ok into x from blocks k join batch_cells c on c.block_id=k.id where k.box_id=r.pkt;
    if x.n<>r.pcs or x.ok<>r.pcs or x.w<>r.ct or x.h<>r.h then raise exception '#% packet: %', r.p, x; end if;
    if (select greatest(max(cycle_no),count(*))+1 from cycles where batch_id=r.bid and status='completed')<>r.nxt or (select count(*) from cycles where batch_id=r.bid)<>r.nxt-1 then raise exception '#% next cycle', r.p; end if;
    if batch_weight_now(r.bid) is distinct from r.ct then raise exception '#% weight now %', r.p, batch_weight_now(r.bid); end if;
    if (select count(*)<>r.pcs or avg(value::numeric)<>r.h from jsonb_each_text(batch_now_heights(r.bid))) then raise exception '#% heights %', r.p, batch_now_heights(r.bid); end if;
    if batch_route(r.bid)->>'at'<>'lab' or batch_route(r.bid) ? 'acid' then raise exception '#% route %', r.p, batch_route(r.bid); end if;
    if exists (select 1 from cycles a join cycles b on b.batch_id=a.batch_id and b.cycle_no=a.cycle_no+1 and b.start_at<a.end_at where a.batch_id=r.bid) then raise exception '#% cycles overlap', r.p; end if;
  end loop;
  if (select count(*) from storage_boxes where in_box_id=box5 and active)<>11 or exists (select 1 from chocolates where box_id=box5) then raise exception 'BOX-5'; end if;
  execute q into snap2;
  if replace(snap,'|f|','|t|') is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

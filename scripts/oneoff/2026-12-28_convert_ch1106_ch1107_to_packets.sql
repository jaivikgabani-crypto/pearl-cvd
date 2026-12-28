-- 28-12-2026 (owner): CH_1106 (P1150 / PE13 DEC01-26 C3) and CH_1107 (P1056 / PE07 NOV02-26 C2) were already separated by hand: each becomes a packet of single blocks in BOX-1. CUTOVER_BACKLOG.
--  · the owner asked for PKT-47 + PKT-48; PKT-47 was taken at 14:20 IST the same day (PE02 TR01-26, BOX-3). PE07 keeps PKT-48, PE13 gets the next free one, PKT-49
--  · no laser job and no backlog_laser row: that app record is only for chocolates made before 21-12 and would mark the laser work as finished; both lots are still to be re-weighed at laser / load
--  · block weights stay the even shares of the cycle-end weight. BOX-1's stock list: Sr 67 / 68 now name the packets, not the chocolates
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; box1 uuid := '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066'; r record; x record; j jsonb; pkt uuid; q text; snap text; snap2 text; pnote text;
begin
  create temp table lot on commit drop as select * from (values
    (1,'3921fe66-a778-4f42-bae2-4dd20e6ca7f8'::uuid,'CH_1107','b0ac4c16-1e5c-4156-95eb-15141c2be954'::uuid,'d34d2275-61e8-453b-b6eb-73e6c120a334'::uuid,'PE07','NOV02-26',22,121.275,3.12,33.42,'B21396','B21417','PKT-48',3),
    (2,'12569a45-6d2b-4741-811d-49a7d599b689'::uuid,'CH_1106','3fe7c90a-4b6a-4198-9d4d-df354be78630'::uuid,'bdeb7ac1-e05a-418b-9e89-5a8378318b2d'::uuid,'PE13','DEC01-26',36,96.605,1.57,35.03,'B23445','B23480','PKT-49',4)) v(o,ch,cno,bid,cyc,mc,run,pcs,ct,h,hrs,b0,b1,pno,nxt);

  -- everything that must not move
  q := $q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(k)::text,'' order by id)) from blocks k where block_no in ('B21418','B21419')),
    (select md5(string_agg(to_jsonb(c)::text,'' order by id)) from batch_cells c where batch_id in ('bd585029-f79a-4f3c-bc63-18c77c11bd3f','3fe7c90a-4b6a-4198-9d4d-df354be78630','b0ac4c16-1e5c-4156-95eb-15141c2be954')),
    (select md5(string_agg(to_jsonb(b)::text,'' order by id)) from batches b where id in ('bd585029-f79a-4f3c-bc63-18c77c11bd3f','3fe7c90a-4b6a-4198-9d4d-df354be78630','b0ac4c16-1e5c-4156-95eb-15141c2be954')),
    (select md5(string_agg(to_jsonb(s)::text,'' order by id)) from seeds s where id in (select seed_id from batch_cells where batch_id='bd585029-f79a-4f3c-bc63-18c77c11bd3f')),
    (select md5(string_agg((to_jsonb(c)-'output_type'-'updated_at'-'updated_by'-'device_id')::text,'' order by id)) from cycles c where batch_id in ('bd585029-f79a-4f3c-bc63-18c77c11bd3f','3fe7c90a-4b6a-4198-9d4d-df354be78630','b0ac4c16-1e5c-4156-95eb-15141c2be954')),
    (select md5(string_agg(to_jsonb(c)::text,'' order by id)) from chocolates c where chocolate_no='CH_1057' or (box_id='7b0c5e10-66aa-4c1e-9b0d-1a5e00000066' and chocolate_no not in ('CH_1106','CH_1107'))),
    (select md5(to_jsonb(l)::text) from laser_jobs l where job_no='LJ/0030'), (select md5(string_agg(to_jsonb(i)::text,'' order by id)) from laser_job_inputs i where job_id='b51adfbe-4b8c-4ea2-a3bd-38c842b61eb8'),
    (select md5(string_agg(to_jsonb(s)::text,'' order by id)) from storage_boxes s where box_no not in ('PKT-48','PKT-49') and (in_box_id='7b0c5e10-66aa-4c1e-9b0d-1a5e00000066' or box_no in ('BOX-1','PKT-47'))),
    (select md5(string_agg((to_jsonb(k)-'box_id'-'last_box_id'-'location_id'-'updated_at'-'updated_by'-'device_id')::text,'' order by id)) from blocks k where block_no between 'B21396' and 'B21417' or block_no between 'B23445' and 'B23480'))$q$;
  execute q into snap;

  for r in select * from lot order by o loop
    -- guards
    if not exists (select 1 from chocolates where id=r.ch and chocolate_no=r.cno and batch_id=r.bid and status='available' and box_id=box1 and current_weight=r.ct and deleted_at is null) then raise exception '% changed', r.cno; end if;
    if exists (select 1 from laser_job_inputs where piece_id=r.ch) then raise exception '% has a laser job', r.cno; end if;
    if not exists (select 1 from cycles where id=r.cyc and batch_id=r.bid and output_chocolate_id=r.ch and status='completed' and output_type='chocolate' and output_weight=r.ct and run_hours=r.hrs and deleted_at is null)
       or exists (select 1 from cycles where batch_id=r.bid and deleted_at is null and (status='running' or cycle_no>r.nxt-1)) then raise exception '% cycle changed', r.cno; end if;
    select array_agg(k.id order by c.cell_no) ids, count(*) n, sum(k.weight) w, min(k.height) h0, max(k.height) h1, min(k.block_no) a, max(k.block_no) z, count(k.box_id) boxed, count(*) filter (where k.status<>'in_batch' or k.deleted_at is not null) bad
      into x from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.held_at_cycle is null and c.deleted_at is null;
    if x.n<>r.pcs or x.w<>r.ct or x.h0<>r.h or x.h1<>r.h or x.a<>r.b0 or x.z<>r.b1 or x.boxed<>0 or x.bad<>0 then raise exception '% pieces changed: %', r.cno, x; end if;

    -- the packet, in BOX-1 first, so its blocks take BOX-1's place
    pkt := gen_random_uuid();
    pnote := 'CUTOVER_BACKLOG: From '||r.cno||'; pre-laser cycle-end weight ('||r.ct||' ct) — re-weigh at laser/load. Tag: Side DLC ✓, Same Ht Facing ✓, H.T OK.';
    j := box_create(jsonb_build_object('box_id',pkt,'purpose','packet','site_id',site,'name',r.mc||' '||r.run||' ('||r.pcs||' pcs)','note',pnote),now());
    if j->>'box_no'<>r.pno then raise exception 'expected %, got %', r.pno, j->>'box_no'; end if;
    perform box_edit(jsonb_build_object('box_id',pkt,'in_box_id',box1),now());
    perform box_put(jsonb_build_object('box_id',pkt,'block_ids',to_jsonb(x.ids)),now());

    -- the chocolate is used up, its cycle gave pieces; one 'separated' event on the chocolate and on each block
    perform app_event('separated');
    perform set_config('app.event_note','CUTOVER_BACKLOG: Physically already separated into '||r.pcs||' individual blocks (tag shows Separate ✓, Same Ht Facing ✓, Side DLC ✓, H.T OK.); converted to '||r.pno,true);
    update chocolates set status='consumed', current_weight=0 where id=r.ch;
    update blocks set status=status where id=any(x.ids);
    perform app_event(null); perform set_config('app.event_note','',true);
    update cycles set output_type='pieces' where id=r.cyc;

    -- BOX-1's stock list: the packet takes the chocolate's line
    update box_manifest set deleted_at=now() where chocolate_id=r.ch and kind='chocolate' and box_id=box1 and deleted_at is null;
    insert into box_manifest(id,box_id,sr,kind,code,machine,lot,pcs,ct,avg_h,sd_date,size_group,source,note,packet_id,chocolate_id)
      select pkt,box1,sr,'packet',replace(code,'CH · ','PK · '),machine,lot,pcs,ct,avg_h,sd_date,size_group,'app',pnote,pkt,r.ch from box_manifest where chocolate_id=r.ch and kind='chocolate' and box_id=box1 and deleted_at=now();
    insert into box_manifest(id,box_id,kind,code,machine,lot,pcs,ct,avg_h,size_group,source,seq,parent_id,packet_id,block_id,chocolate_id)
      select gen_random_uuid(),box1,'block',replace(m.code,'PK · ','B · ')||' · '||lpad(c.cell_no::text,2,'0'),m.machine,m.lot,1,k.weight,k.height,m.size_group,'app',c.cell_no,pkt,pkt,k.id,r.ch
        from box_manifest m, batch_cells c join blocks k on k.id=c.block_id where m.id=pkt and c.batch_id=r.bid and k.id=any(x.ids);

    -- checks before commit
    if not exists (select 1 from chocolates where id=r.ch and status='consumed' and current_weight=0 and weight=r.ct and box_id is null and last_box_id=box1) or chocolate_laser_pending(r.ch) then raise exception '% still a whole chocolate', r.cno; end if;
    if not exists (select 1 from storage_boxes where id=pkt and box_no=r.pno and purpose='packet' and active and in_box_id=box1 and note=pnote) then raise exception '% packet', r.pno; end if;
    if (select count(*)<>r.pcs or sum(weight)<>r.ct or avg(height)<>r.h or min(block_no)<>r.b0 or max(block_no)<>r.b1 or bool_or(status<>'in_batch') from blocks where box_id=pkt) then raise exception '% pieces', r.pno; end if;
    if (select count(*) from piece_events where event_type='separated' and at=now() and (piece_id=r.ch or piece_id=any(x.ids)))<>r.pcs+1 then raise exception '% events', r.pno; end if;
    if (select count(*) from jsonb_array_elements(box_manifest_list(box1)) e where (e->>'chocolate_id')::uuid=r.ch and e->>'kind'='packet' and e->>'packet_no'=r.pno and (e->>'in_box')::boolean and jsonb_array_length(e->'blocks')=r.pcs)<>1
       or exists (select 1 from jsonb_array_elements(box_manifest_list(box1)) e where (e->>'chocolate_id')::uuid=r.ch and e->>'kind'='chocolate') then raise exception '% BOX-1 list', r.pno; end if;
    j := floor_batch_json(r.bid);
    if j#>>'{last_cycle,output}'<>'pieces' or (j#>>'{last_cycle,cycle_no}')::int<>r.nxt-1 or j#>>'{route,at}'<>'lab' or (j->>'weight_now')::numeric<>r.ct or batch_weight_now(r.bid)<>r.ct or jsonb_array_length(j->'cells')<>r.pcs then raise exception '% floor %', r.pno, j-'cells'; end if;
  end loop;

  if exists (select 1 from laser_job_inputs i join lot l on l.ch=i.piece_id) then raise exception 'a laser job was made'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

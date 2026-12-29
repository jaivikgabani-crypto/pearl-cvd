-- 29-12-2026 (owner): the 3 "Unexpected" bags of the BOX-5 check are loose separated blocks -> PKT-55, PKT-56, PKT-57 in BOX-5. CUTOVER_BACKLOG.
--  · CH_1077 (P1098 / PE03 NOV01-26) and CH_1044 (P1043 / PE05 SEP01-26): C1 gave pieces, the chocolate is used up. CH_1047 (P1046 / PE07 OCT01-26) already was
--  · P1043, its C1, CH_1044 and its 44 blocks were deleted on 20-12 (BOX-2 stock load): restored. LJ/0039 stays cancelled
--  · no laser / polish job is made. No single block has a weight: the bag weight is kept as one weighing of the whole lot (weigh_lot, as the app does at a cycle end)
--  · BOX-5 confirmation (Admin PIN) is not written; the old stock lists of BOX-1 / BOX-2 are left as they are
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; box5 uuid := '653a662a-0f6d-4a6d-bdd0-cebca387ee7b'; r record; x record; j jsonb; pkt uuid; q text; snap text; snap2 text; n int;
begin
  set local lock_timeout = '10s';
  create temp table lot on commit drop as select * from (values
    (1,'4905da34-105a-4ddb-9df4-7c5cdffbaafa'::uuid,'CH_1077','246c17e3-4a4e-476f-aff7-ecd6e0454341'::uuid,'P1098','2449090d-e91a-40f8-841e-857310c81161'::uuid,'PE03 NOV01-26',34,124.560,2.45,'B22566','B22599','PKT-55',
      'CUTOVER_BACKLOG: From CH_1077 (LJ/0055 received; no polish job recorded — re-weigh at load)','CUTOVER_BACKLOG: Physically separated individual blocks in BOX-5 (34 pcs, 124.560 ct, 2.45 mm); packed into PKT-55'),
    (2,'3dba295f-bc30-5e4d-a6b2-3e283acbefa6','CH_1047','635b2b3d-9a59-48dc-a199-20fdd7774095','P1046','8321e65d-8733-40ef-9e72-bb37792b65b6','PE07 OCT01-26',41,210.530,3.87,'B21070','B21110','PKT-56',
      'CUTOVER_BACKLOG: From CH_1047 (LJ/0046 & PJ/0021 received; re-weigh at load)',null),
    (3,'038cedd5-ae41-5ae3-b30d-39e952309829','CH_1044','09676afc-fba2-48f1-af25-139b2649c4e1','P1043','a3fe9412-9796-43f6-a294-ac428e7b50e7','PE05 SEP01-26',44,194.750,3.50,'B20970','B21013','PKT-57',
      'CUTOVER_BACKLOG: Restored deleted P1043/CH_1044 found physically in BOX-5 as separated blocks (LJ/0039 cancelled; re-weigh and verify exact count at load)','CUTOVER_BACKLOG: Restored; physically separated individual blocks in BOX-5 (44 pcs, 194.750 ct, 3.50 mm); packed into PKT-57')
    ) v(o,ch,cno,bid,bno,cyc,ident,pcs,ct,h,b0,b1,pno,pnote,cnote);
  create temp table mine on commit drop as select c.block_id id from batch_cells c join lot l on l.bid=c.batch_id;

  -- everything that must not move (all other rows, and the other columns of these rows)
  q := $q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from storage_boxes t where box_no not in ('PKT-55','PKT-56','PKT-57')), (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from box_placements t),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from box_manifest t), (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from seeds t), (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from batch_cells t),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from laser_jobs t), (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from laser_job_inputs t),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from polish_jobs t), (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from polish_job_pieces t), (select md5(string_agg(to_jsonb(t)::text,'' order by machine_id)) from machine_state t),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from blocks t where id not in (select id from mine)),
    (select md5(string_agg((to_jsonb(t)-'box_id'-'deleted_at'-'updated_at'-'updated_by')::text,'' order by id)) from blocks t where id in (select id from mine)),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from chocolates t where chocolate_no not in ('CH_1077','CH_1044')),
    (select md5(string_agg((to_jsonb(t)-'status'-'current_weight'-'deleted_at'-'updated_at'-'updated_by')::text,'' order by id)) from chocolates t where chocolate_no in ('CH_1077','CH_1044')),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from cycles t where id not in (select cyc from lot where o<>2)),
    (select md5(string_agg((to_jsonb(t)-'output_type'-'deleted_at'-'updated_at'-'updated_by')::text,'' order by id)) from cycles t where id in (select cyc from lot where o<>2)),
    (select md5(string_agg(to_jsonb(t)::text,'' order by id)) from batches t where batch_no<>'P1043'),
    (select md5((to_jsonb(t)-'deleted_at'-'updated_at'-'updated_by')::text) from batches t where batch_no='P1043'))$q$;
  execute q into snap;

  -- guards
  if (select string_agg(box_no,',' order by box_no) from storage_boxes where in_box_id=box5 and active) is distinct from 'PKT-36,PKT-37,PKT-38,PKT-39,PKT-40,PKT-41,PKT-42,PKT-43,PKT-44,PKT-45,PKT-46' then raise exception 'BOX-5 changed'; end if;
  if (select count(*) from chocolates where (chocolate_no='CH_1077' and status='available' and box_id is null and deleted_at is null) or (chocolate_no='CH_1047' and status='consumed' and deleted_at is null)
      or (chocolate_no='CH_1044' and status='available' and box_id is null and deleted_at is not null))<>3 then raise exception 'chocolates changed'; end if;
  if exists (select 1 from batches where ident_run='SEP01-26' and ident_machine_id=(select ident_machine_id from batches where batch_no='P1043') and deleted_at is null) then raise exception 'another live PE05 SEP01-26'; end if;
  if (select count(*) from cycles c join lot l on l.cyc=c.id and l.bid=c.batch_id where c.output_chocolate_id=l.ch and c.output_weight=l.ct and c.status='completed' and c.output_type=case when l.o=2 then 'pieces' else 'chocolate' end)<>3
     or (select count(*) from cycles where batch_id in (select bid from lot))<>3 then raise exception 'cycles changed'; end if;
  if exists (select 1 from laser_job_inputs i join lot l on i.piece_id=l.ch where i.status='pending') or exists (select 1 from laser_job_inputs i join mine m on m.id=i.piece_id where i.status='pending') or exists (select 1 from polish_jobs p join lot l on l.bid=p.batch_id where p.status='issued') then raise exception 'still at laser / polish'; end if;

  -- P1043, its cycle and its blocks back
  update batches set deleted_at=null where batch_no='P1043' and deleted_at is not null;
  update blocks set deleted_at=null where id in (select c.block_id from batch_cells c join lot l on l.bid=c.batch_id where l.o=3) and deleted_at is not null;
  get diagnostics n = row_count; if n<>44 then raise exception '% blocks restored', n; end if;

  for r in select * from lot order by o loop
    select array_agg(k.id order by c.cell_no) ids, count(*) n, count(k.weight) w, min(k.height) h0, max(k.height) h1, min(k.block_no) a, max(k.block_no) z, count(k.box_id) boxed, count(*) filter (where k.status<>'in_batch' or k.deleted_at is not null) bad
      into x from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.held_at_cycle is null and c.deleted_at is null;
    if x.n<>r.pcs or x.w<>0 or x.h0<>r.h or x.h1<>r.h or x.a<>r.b0 or x.z<>r.b1 or x.boxed<>0 or x.bad<>0 then raise exception '% pieces changed: %', r.cno, x; end if;

    if r.o<>2 then
      update cycles set output_type='pieces', deleted_at=null where id=r.cyc;
      perform app_event('separated'); perform set_config('app.event_note', r.cnote, true);
      update chocolates set status='consumed', current_weight=0, deleted_at=null where id=r.ch;
      update blocks set status=status where id=any(x.ids);
      perform app_event(null); perform set_config('app.event_note','',true);
    end if;
    -- one weighing for the whole bag, dated at the cycle end; it is not a weight of the single blocks
    perform weigh_lot('cycle', r.cyc, site, (select end_at from cycles where id=r.cyc), r.ct, x.ids);

    pkt := gen_random_uuid();
    j := box_create(jsonb_build_object('box_id',pkt,'purpose','packet','site_id',site,'name',r.ident||' · next C2 ('||r.pcs||' pcs)','note',r.pnote), now());
    if j->>'box_no'<>r.pno then raise exception 'expected %, got %', r.pno, j->>'box_no'; end if;
    perform box_put(jsonb_build_object('box_id',pkt,'block_ids',to_jsonb(x.ids)), now());
    perform box_edit(jsonb_build_object('box_id',pkt,'in_box_id',box5), now());

    -- checks before commit
    if not exists (select 1 from chocolates where id=r.ch and status='consumed' and box_id is null and deleted_at is null and weight=r.ct and (r.o=2 or current_weight=0)) or chocolate_laser_pending(r.ch) then raise exception '% still a whole chocolate', r.cno; end if;
    if not exists (select 1 from storage_boxes where id=pkt and box_no=r.pno and purpose='packet' and active and in_box_id=box5 and note=r.pnote) then raise exception '% packet', r.pno; end if;
    if (select count(*)<>r.pcs or avg(height)<>r.h or min(block_no)<>r.b0 or max(block_no)<>r.b1 or count(weight)<>0 or bool_or(status<>'in_batch' or deleted_at is not null) from blocks where box_id=pkt) or (select (p).ct<>r.ct or (p).about or (p).missing<>0 from (select pieces_ct(x.ids) p) z) then raise exception '% pieces', r.pno; end if;
    j := floor_batch_json(r.bid);
    if j->>'status'<>'growing' or (j->>'cycles_done')::int<>1 or j#>>'{last_cycle,output}'<>'pieces' or (j#>>'{last_cycle,cycle_no}')::int<>1 or j#>>'{route,at}'<>'lab' or (j->>'weight_now')::numeric<>r.ct or batch_weight_now(r.bid)<>r.ct or jsonb_array_length(j->'cells')<>r.pcs
       or not exists (select 1 from batches where id=r.bid and batch_no=r.bno and deleted_at is null) then raise exception '% floor %', r.pno, j-'cells'; end if;
  end loop;

  if (select count(*) from storage_boxes where in_box_id=box5 and active)<>14 or (select count(*) from blocks k join storage_boxes s on s.id=k.box_id where s.in_box_id=box5 and k.deleted_at is null)<>445 then raise exception 'BOX-5 total'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

-- 28-12-2026 (owner): BOX-1 stock check by label scan. What is physically in BOX-1 but was not there in the app.
--  · CH_1019 (P1018 / PE10 APR03-26) is still a whole chocolate: 'consumed' on 21-12 was a wrong mark -> back in stock. PJ/0017 (its polish record) is left as it is
--  · P1131 (PE22 MAY01-26 C9) ended as one chocolate with a few loose pieces, not as separate pieces -> corrected with the app's own result_edit
--  · CH_1102, CH_1104, CH_1105 -> BOX-1
--  · loose pieces -> one packet each in BOX-1: P1120 (6), PE08/P00344 (52; its 17 held stay in PKT-17), P1121 (17), P1038 (30)
--  · CH_1048 stays at the laser (LJ/0062). No box confirmation is written: that needs an Admin's PIN
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; box1 uuid := '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066'; pkt17 uuid := 'fcd75876-9c61-4129-b0e0-4962abd83b5d';
  r record; x record; j jsonb; pkt uuid; ch chocolates; s1 text; s2 text; q text;
begin
  q := $q$select concat_ws('|', (select md5(string_agg(to_jsonb(k)::text,'' order by id)) from blocks k where box_id='fcd75876-9c61-4129-b0e0-4962abd83b5d'),
    (select md5(string_agg(to_jsonb(c)::text,'' order by id)) from chocolates c where chocolate_no='CH_1048' or (box_id='7b0c5e10-66aa-4c1e-9b0d-1a5e00000066' and chocolate_no not in ('CH_1019','CH_1102','CH_1104','CH_1105') and batch_id<>'cdaeaba2-4be4-4bdc-8a53-aeec0f0ffbdb')),
    (select md5(string_agg(to_jsonb(p)::text,'' order by id)) from polish_jobs p), (select md5(string_agg(to_jsonb(l)::text,'' order by id)) from laser_jobs l))$q$;
  execute q into s1;

  -- 1. CH_1019 back in stock
  perform set_config('app.event_note', 'Wrong mark of 21-12-2026 corrected: still a whole chocolate, found in BOX-1 (owner, 28-12-2026)', true);
  update chocolates set status='available' where chocolate_no='CH_1019' and status='consumed' and current_weight=240.165 and deleted_at is null;
  if not found then raise exception 'CH_1019 changed'; end if;
  perform set_config('app.event_note', '', true);

  -- 2. PE22 MAY01-26 C9 ended as a chocolate
  if exists (select 1 from chocolates where batch_id='cdaeaba2-4be4-4bdc-8a53-aeec0f0ffbdb') then raise exception 'P1131 already has a chocolate'; end if;
  perform result_edit(jsonb_build_object('cycle_id','9b96dbb5-1b8f-4e3d-8cd1-5b1873367c32','output','chocolate',
    'reason','Owner 28-12-2026: one chocolate with a few loose pieces in BOX-1, was entered as separate pieces'), now());
  select c.* into ch from chocolates c join cycles y on y.output_chocolate_id=c.id where y.id='9b96dbb5-1b8f-4e3d-8cd1-5b1873367c32' and y.output_type='chocolate' and y.output_weight=233.83;
  if ch.id is null or ch.current_weight<>233.83 or ch.total_pieces<>9 or ch.status<>'available' or batch_weight_now(ch.batch_id)<>233.83 then raise exception 'P1131 chocolate %', to_jsonb(ch); end if;

  -- 3. the chocolates into BOX-1
  perform box_put(jsonb_build_object('box_id',box1,'chocolate_ids',(select jsonb_agg(id) from chocolates where chocolate_no in ('CH_1019','CH_1102','CH_1104','CH_1105',ch.chocolate_no))), now());
  if (select count(*) from chocolates where chocolate_no in ('CH_1019','CH_1102','CH_1104','CH_1105',ch.chocolate_no) and box_id=box1 and status='available' and chocolate_laser_pending(id))<>5 then raise exception 'chocolates not in BOX-1'; end if;

  -- 4. a packet for each lot of loose pieces
  for r in select * from (values (1,'P1120','PE07 DEC01-26',6,2,46.26),(2,'PE08/P00344','PE08 NOV01-26',52,4,104.83),(3,'P1121','PE08 DEC01-26',17,1,62.865),(4,'P1038','PE17 OCT01-26',30,2,106.015)) v(o,bno,ident,pcs,cyc,ct) order by o loop
    select b.id bid, array_agg(k.id order by c.cell_no) ids, count(*) n, count(k.box_id) boxed, count(*) filter (where k.status<>'in_batch' or k.deleted_at is not null) bad, (pieces_ct(array_agg(k.id))).ct w
      into x from batches b join batch_cells c on c.batch_id=b.id and c.held_at_cycle is null and c.deleted_at is null join blocks k on k.id=c.block_id where b.batch_no=r.bno and b.deleted_at is null group by b.id;
    if x.n is distinct from r.pcs or x.boxed<>0 or x.bad<>0 or x.w is distinct from r.ct then raise exception '% changed: %', r.bno, x; end if;
    if (select max(cycle_no) from cycles where batch_id=x.bid and deleted_at is null and status<>'cancelled')<>r.cyc or exists (select 1 from cycles where batch_id=x.bid and status='running') then raise exception '% has a newer cycle', r.bno; end if;
    j := box_create(jsonb_build_object('purpose','packet','site_id',site,'name',r.ident||' ('||r.pcs||' pcs)','note','Loose pieces after C'||r.cyc||', '||r.ct||' ct. BOX-1 stock check 28-12-2026'), now());
    pkt := (j->>'box_id')::uuid;
    perform box_edit(jsonb_build_object('box_id',pkt,'in_box_id',box1), now());
    perform box_put(jsonb_build_object('box_id',pkt,'block_ids',to_jsonb(x.ids)), now());
    if (select count(*) from blocks where box_id=pkt and status='in_batch')<>r.pcs or not exists (select 1 from storage_boxes where id=pkt and in_box_id=box1 and active) or batch_weight_now(x.bid)<>r.ct then raise exception '% packet', r.bno; end if;
  end loop;

  if (select count(*) from blocks where box_id=pkt17)<>17 then raise exception 'PKT-17 changed'; end if;
  execute q into s2;
  if s1 is distinct from s2 then raise exception 'something else changed: % -> %', s1, s2; end if;
end $$;
commit;

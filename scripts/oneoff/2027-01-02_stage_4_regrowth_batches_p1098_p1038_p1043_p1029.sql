-- One-off CUTOVER_BACKLOG, 02-01-2027 (owner): 4 batches measured on the Main Sheets, ready for their next cycle on any free machine, none started.
-- P1098 (C2, 90.075 ct), P1038 (C3, 91.195 ct), P1043 (C2, 145.095 ct), P1029 (C2, 124.600 ct, 1 pc held). PJ/0038 received. P1075 not touched.
-- P1029: the measurements go to B20635-B20662 in SR order, as told; which block is which was not recorded. Holder size not on its sheet: left empty.
-- Dry run first, then committed once. It refuses to run twice.
BEGIN isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b98 uuid := '246c17e3-4a4e-476f-aff7-ecd6e0454341'; b38 uuid := '9e3fa06c-877a-4812-b537-8fbd1f3006bd'; b43 uuid := '09676afc-fba2-48f1-af25-139b2649c4e1'; b29 uuid := 'fddb4476-3e3b-492d-97c6-8876798eb62f';
  p55 uuid := 'a49b9e3d-ba71-4076-a31f-23f86d4a8022'; p57 uuid := '9c9929ab-8413-4eef-a266-3326259727d1'; pj uuid := 'e0010f07-8f9c-04a1-63a8-ca3dbc9a9f95'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; mainrun uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  t timestamptz := now(); cb text := 'CUTOVER_BACKLOG 02-01-2027: '; r record; h numeric[]; rw int[]; cells jsonb; ids uuid[]; allb uuid[]; n int; i int; q text := ''; tb text; snap text; snap2 text; j jsonb; hold29 text := 'CUTOVER_BACKLOG: 1 PCS Hold on C2 sheet, exact block ID unknown';
  -- P1029, SR 1-28: L, W, H, ct
  v numeric[] := array[[7.72,6.41,4.60,3.78],[8.45,8.11,4.45,4.03],[8.44,7.51,4.57,4.74],[8.25,7.99,4.40,4.84],[8.19,7.79,4.35,4.60],[8.92,8.68,4.33,4.24],[7.70,6.06,4.43,3.62],[8.64,8.08,4.41,5.06],[8.21,7.62,4.39,4.71],[8.01,6.75,4.22,3.77],
    [8.19,7.69,4.26,4.48],[8.11,7.95,4.18,4.47],[8.50,8.12,4.32,5.10],[8.17,7.87,4.58,3.95],[8.04,7.41,4.36,4.49],[8.19,7.64,4.26,4.59],[8.42,8.31,4.07,4.79],[7.47,6.34,4.12,3.42],[8.51,8.34,4.20,3.89],[8.41,8.37,4.32,4.97],
    [8.78,8.50,4.44,4.35],[8.28,7.72,4.40,4.80],[7.51,6.46,4.36,3.70],[8.04,8.01,4.27,4.74],[8.22,7.85,4.40,4.85],[8.06,7.67,4.58,4.62],[8.91,8.16,4.45,5.29],[7.74,7.42,4.47,4.50]];
begin
  set local lock_timeout = '10s';
  perform 1 from batches where id in (b98,b38,b43,b29) order by id for update; perform 1 from polish_jobs where id=pj for update;
  select array_agg(block_id) into allb from batch_cells where batch_id in (b98,b38,b43,b29);
  -- everything that must not move: every other batch (P1075 too), piece, job, packet and all machines and cycles
  foreach tb in array array['cycles','machine_state','seeds','chocolates','laser_jobs','laser_job_inputs','laser_job_outputs','polish_job_pieces','box_manifest','readings','handovers','cycle_stages','molies','batch_molies','checklist_runs'] loop
    q := q||format('(select md5(string_agg(to_jsonb(x)::text, '''' order by to_jsonb(x)::text)) from %I x),', tb); end loop;
  q := 'select concat_ws(''|'','||q||format($q$(select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>all(%1$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>all(%1$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%2$L::uuid[])),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>all(%4$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from weighed_lots x where created_at<now()), (select md5(string_agg(to_jsonb(x)::text,'' order by lot_id,piece_id)) from weighed_lot_pieces x where piece_id<>all(%2$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where created_at<now()),
    (select md5(string_agg(box_id::text||status||id,'' order by id)) from blocks x where id=any(%2$L::uuid[])))$q$, array[b98,b38,b43,b29], allb, pj, array[p55,p57]);
  execute q into snap;

  -- guards
  if (select string_agg(b.batch_no||':'||z.n||':'||z.lo||':'||z.hi||':'||z.ok,' ' order by b.batch_no) from batches b cross join lateral (select count(*) n, min(k.block_no) lo, max(k.block_no) hi, bool_and(right(k.block_no,5)::int-bc.cell_no=case b.id when b98 then 22565 when b38 then 20856 when b43 then 20969 else 20634 end and k.status='in_batch' and bc.held_at_cycle is null and bc.deleted_at is null) ok from batch_cells bc join blocks k on k.id=bc.block_id where bc.batch_id=b.id) z
      where b.id in (b98,b38,b43,b29) and b.status='growing' and b.deleted_at is null and b.layout is null) is distinct from 'P1029:29:B20635:B20663:true P1038:30:B20857:B20886:true P1043:44:B20970:B21013:true P1098:34:B22566:B22599:true' then raise exception 'batches are not as expected'; end if;
  if (select status||coalesce(acid_status,'-')||job_no from polish_jobs where id=pj) is distinct from 'issued-PJ/0038' then raise exception 'PJ/0038 is not open'; end if;
  if exists (select 1 from cycles where batch_id in (b98,b38,b43,b29) and status<>'completed') or exists (select 1 from machine_state where batch_id in (b98,b38,b43,b29)) or (select name from recipes where id=mainrun)<>'Main Run' then raise exception 'running, or recipe'; end if;

  -- P1029: back from polish (heights are on the C2 sheet, not per piece of this job), 1 pc held
  update polish_jobs set status='received', received_at=t, received_by=deena, returned_by=issued_to, notes=concat_ws(' · ',notes,cb||'returned for the C2 layout, no separate polish weight taken; measured on the C2 sheet') where id=pj;
  update batch_cells set held_at_cycle=2, hold_reason=hold29 where batch_id=b29 and cell_no=29;
  insert into piece_events(piece_type,piece_id,piece_no,event_type,at,batch_id,site_id,note,person_id) select 'block',k.id,k.block_no,'held',t,b29,k.site_id,hold29,deena from blocks k where k.block_no='B20663' and k.id=any(allb);
  get diagnostics n=row_count; if n<>1 then raise exception 'hold'; end if;

  -- layout, heights, weight of each batch
  for r in select * from (values (b98,1,34,90.075,2.20,80,'PE03 NOV01-26 C2 sheet'), (b38,2,30,91.195,2.04,80,'PE17 OCT01-26 C3 sheet'), (b43,1,44,145.095,3.20,80,'PE05 SEP01-26 C2 sheet'), (b29,1,28,124.600,4.35,80,'PE16 SEP01-26 C2 sheet')) x(b,done,pcs,ct,avgh,holder,nm) loop
    if r.b=b98 then rw := array[5,6,6,6,6,5]; h := array[2.32,2.18,2.18,2.18,2.32, 2.18,2.30,2.14,2.09,2.27,2.18, 2.18,2.27,2.09,1.97,2.23,2.30, 2.30,2.27,2.09,2.09,2.23,2.30, 2.18,2.27,2.14,2.23,2.27,2.18, 2.32,2.18,2.18,2.18,2.34];
    elsif r.b=b38 then rw := array[4,5,6,6,5,4]; h := array[2.13,2.10,2.09,2.18, 2.09,2.02,2.03,2.04,2.08, 2.05,1.98,1.93,1.98,1.98,2.08, 2.07,2.04,1.81,2.02,1.99,2.07, 2.06,2.02,2.06,2.03,2.06, 2.14,2.05,2.07,2.10];
    elsif r.b=b43 then rw := array[5,6,7,7,7,7,5]; h := array[3.18,3.20,3.25,3.15,3.20, 3.18,3.15,3.14,3.11,3.15,3.19, 3.20,3.14,3.10,2.90,3.09,3.15,3.20, 3.19,3.10,3.09,2.95,3.09,3.10,3.15, 3.19,3.11,3.10,3.03,3.09,3.10,3.19, 3.20,3.15,3.10,3.11,3.14,3.15,3.20, 3.20,3.15,3.15,3.15,3.20];
    else rw := array[3,5,6,6,5,3]; h := array(select v[g][3] from generate_series(1,28) g order by g); end if;
    if cardinality(h)<>r.pcs or (select sum(x) from unnest(rw) x)<>r.pcs then raise exception '% has % heights', r.nm, cardinality(h); end if;
    select jsonb_agg(jsonb_build_object('cell_id',bc.id,'row',p.rr,'col',p.cc,'x',(p.cc-(rw[p.rr]+1)/2.0)*10.5,'y',(p.rr-(cardinality(rw)+1)/2.0)*10.5)) into cells
      from (select rr, cc, row_number() over (order by rr,cc) no from generate_subscripts(rw,1) rr cross join lateral generate_series(1,rw[rr]) cc) p join batch_cells bc on bc.batch_id=r.b and bc.cell_no=p.no and bc.held_at_cycle is null;
    perform batch_layout_set(r.b, jsonb_build_object('layout',jsonb_build_object('off','[]'::jsonb,'rows',to_jsonb(rw),'size',10),'holder_size',r.holder,'cells',cells), cb||r.nm, true);
    perform app_event('measured'), set_config('app.event_note', cb||r.nm||', '||r.ct||' ct together', true);
    if r.b=b29 then update blocks k set length=v[bc.cell_no][1], width=v[bc.cell_no][2], height=v[bc.cell_no][3], weight=v[bc.cell_no][4], size_band_id=coalesce(band_for_height(v[bc.cell_no][3]),k.size_band_id) from batch_cells bc where bc.batch_id=b29 and bc.held_at_cycle is null and k.id=bc.block_id;
    else update blocks k set height=h[bc.cell_no], size_band_id=coalesce(band_for_height(h[bc.cell_no]),k.size_band_id) from batch_cells bc where bc.batch_id=r.b and k.id=bc.block_id; end if;
    get diagnostics n=row_count; if n<>r.pcs then raise exception '% blocks %', r.nm, n; end if;
    perform app_event(null), set_config('app.event_note','',true);
    -- P1038 keeps its two polish lots (73.695 + 17.500 = 91.195 ct), P1029 has a weight per piece
    if r.b in (b98,b43) then select array_agg(block_id order by cell_no) into ids from batch_cells where batch_id=r.b; perform weigh_lot('backlog', case when r.b=b98 then p55 else p57 end, (select site_id from batches where id=r.b), t, r.ct, ids); end if;
    insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
    values (gen_random_uuid(),r.b,r.done,r.ct,(select jsonb_object_agg(g::text,h[g]) from generate_series(1,r.pcs) g),case when r.b=b29 then jsonb_build_array(jsonb_build_object('cell_no',29,'reason',hold29)) else '[]'::jsonb end,'[]',t,deena,deena,deena);
  end loop;

  -- names, recipe, notes
  update batches set recipe_id=mainrun, seed_make=coalesce(seed_make,'MSV'), no_of_moly=2, moly_stacking_text='4mm Flat 80Ø / 4.0/0.5(40) 60Ø', notes=concat_ws(' | ',notes,cb||'ready for C2, 90.075 ct, avg 2.20 mm (grid 2.21). Recipe M-1, H2 500 sccm, Molys 4mm Flat 80 dia / 4.0/0.5(40) 60 dia, MSV, Microscope checked by sd') where id=b98;
  update batches set machine_id=null, notes=concat_ws(' | ',notes,cb||'ready for C3 on any machine, 91.195 ct, avg 2.04 mm (grid 2.05). Layout & Microscope checked by Gopal') where id=b38;
  update batches set recipe_id=mainrun, seed_make=coalesce(seed_make,'MSV'), no_of_moly=2, moly_stacking_text='4mm Flat 80Ø / 4.0/0.5(40) 64Ø', notes=concat_ws(' | ',notes,cb||'ready for C2, 145.095 ct, avg 3.20 mm (grid 3.14). Recipe M-1, H2 500 sccm, Molys 4mm Flat 80 dia / 4.0/0.5(40) 64 dia, MSV, sd No Belt, Inclusion + crack + Dust Tuch + polish mark mainer') where id=b43;
  -- the holder size is not on the P1029 sheet: left empty, the top moly gives it at the start
  update batches set total_pieces=28, holder_size=null, notes=concat_ws(' | ',notes,cb||'ready for C2, 28 pcs, 124.600 ct (28-row sum 124.390 ct), avg 4.35 mm (table 4.36). 1 PCS Hold, Seed Sidegrowth, Layout & Microscope checked by Gopal') where id=b29;
  update storage_boxes set note=replace(note,' — re-weigh at load','')||' · re-weighed 02-01-2027: 90.075 ct, avg 2.20 mm' where id=p55;
  update storage_boxes set note=replace(note,'; re-weigh and verify exact count at load','')||' · re-weighed 02-01-2027: 145.095 ct, 44 pcs, avg 3.20 mm' where id=p57;
  set constraints all immediate;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  for r in select * from (values (b98,2,34,90.075,2.21,'5-6-6-6-6-5','PE03 NOV01-26',null::text),(b38,3,30,91.195,2.05,'4-5-6-6-5-4','PE17 OCT01-26',null),(b43,2,44,145.095,3.14,'5-6-7-7-7-7-5','PE05 SEP01-26',null),(b29,2,28,124.600,4.36,'3-5-6-6-5-3','PE16 SEP01-26','B20663')) x(b,nxt,pcs,ct,havg,grid,nm,held) loop
    select z into j from jsonb_array_elements(floor_snapshot()->'batches') z where z->>'id'=r.b::text;
    -- the picker of Start: not final, on no machine, not blocked (lab, pieces, no acid, no final waiting)
    if j is null or (j->>'final')::boolean or j->'held_by'<>'null' or j->>'machine' is not null or coalesce(j#>>'{route,at}','lab')<>'lab' or j#>>'{last_cycle,output}'<>'pieces' or (j#>>'{last_cycle,final_pending}')::boolean or coalesce(j#>>'{route,acid}','false')<>'false' or (j->>'cycles_done')::int+1<>r.nxt then raise exception 'CHECK picker % %', r.nm, j-'cells'; end if;
    if jsonb_array_length(j->'cells')<>r.pcs or (j->>'weight_now')::numeric<>r.ct or batch_ident(r.b)<>r.nm then raise exception 'CHECK app % %', r.nm, j-'cells'; end if;
    if (select round(avg(e.value::numeric),2) from jsonb_each_text(j->'now_heights') e where e.key::int<=r.pcs)<>r.havg then raise exception 'CHECK heights % %', r.nm, j->'now_heights'; end if;
    if (select string_agg(z.n::text,'-' order by z.rr) from (select "row" rr,count(*) n from batch_cells where batch_id=r.b and held_at_cycle is null group by 1) z)<>r.grid or (select string_agg(k.block_no,',') from batch_cells bc join blocks k on k.id=bc.block_id where bc.batch_id=r.b and bc.held_at_cycle is not null) is distinct from r.held then raise exception 'CHECK grid %', r.nm; end if;
    if exists (select 1 from batch_cells bc where bc.batch_id=r.b and piece_at_work(bc.block_id)) then raise exception 'CHECK at work %', r.nm; end if;
  end loop;
  if (select sum(k.weight) from blocks k join batch_cells bc on bc.block_id=k.id where bc.batch_id=b29 and bc.held_at_cycle is null)<>124.390 then raise exception 'CHECK 28 rows %', (select sum(weight) from blocks k join batch_cells bc on bc.block_id=k.id where bc.batch_id=b29 and bc.held_at_cycle is null); end if;
  if (select string_agg(s.box_no||':'||z.pcs||':'||z.ct||':'||z.lots,' ' order by s.box_no) from storage_boxes s cross join lateral (select count(*) pcs, round(sum(l.part),3) ct, count(distinct l.lot_id) lots from blocks k join weighed_lot_pieces l on l.piece_id=k.id and l.is_current where k.box_id=s.id) z where s.box_no in ('PKT-53-A','PKT-53-B','PKT-55','PKT-57'))<>'PKT-53-A:21:73.695:1 PKT-53-B:9:17.500:1 PKT-55:34:90.075:1 PKT-57:44:145.095:1' then raise exception 'CHECK labels'; end if;
  if (select status from polish_jobs where id=pj)<>'received' or (select count(*) from weighed_lots where created_at=t)<>2 or (select count(*) from batch_continuations where created_at=t)<>4 then raise exception 'CHECK counts'; end if;
end $$;
COMMIT;

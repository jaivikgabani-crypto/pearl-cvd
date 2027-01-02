-- One-off CUTOVER_BACKLOG, 02-01-2027 (owner): P1016 (PE26 AUG02-26) ready for C2 on any free machine, not started.
-- 7 pcs B20336-B20342 (137.225 ct, rows 2-3-2) in the new PKT-74 in BOX-5; 3 held B20343-B20345 (57.970 ct) in PKT-9 in BOX-1.
-- Which block is which piece of the sheet is inferred (only B20345 by its weight). Holder size and molys are not on the sheet: left empty.
-- Dry run first, then committed once. It refuses to run twice.
BEGIN isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b16 uuid := '50843217-4bdd-492d-a069-4d891426a304'; p9 uuid := 'c7eac588-903e-43ec-87d9-ef15cfeffe2d'; box1 uuid := '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066'; box5 uuid := '653a662a-0f6d-4a6d-bdd0-cebca387ee7b'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; mainrun uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  t timestamptz := now(); cb text := 'CUTOVER_BACKLOG 02-01-2027: '; pk uuid; pkt text; k0 int; n int; allb uuid[]; q text := ''; tb text; snap text; snap2 text; j jsonb; cells jsonb; rw int[] := array[2,3,2]; holdj jsonb;
  -- cell 1-7 = on the sheet, 8-10 = HOLD-PC 1-3: L, W, H, ct
  v numeric[] := array[[18.46,18.40,3.07,18.780],[19.03,18.66,3.12,18.905],[19.60,19.19,3.40,22.600],[19.72,19.64,2.83,19.225],[19.67,19.15,3.31,22.145],[18.12,17.65,3.35,17.370],[17.81,17.57,3.05,18.200],[19.30,18.98,3.12,19.430],[18.47,18.39,3.53,19.905],[18.18,18.14,3.43,18.635]];
  why text[] := array['HOLD-PC 1 of the C2 sheet, which block is inferred','HOLD-PC 2 of the C2 sheet, which block is inferred','HOLD-PC 3 of the C2 sheet (18.635 ct, PJ/0023 18.630 ct)'];
begin
  set local lock_timeout = '10s';
  perform 1 from batches where id=b16 for update; perform 1 from storage_boxes where id=p9 for update;
  select array_agg(block_id) into allb from batch_cells where batch_id=b16;
  select max(substring(box_no from '^PKT-([0-9]+)')::int) into k0 from storage_boxes where box_no ~ '^PKT-[0-9]+';
  foreach tb in array array['cycles','machine_state','seeds','chocolates','laser_jobs','laser_job_inputs','laser_job_outputs','polish_jobs','polish_job_pieces','readings','handovers','cycle_stages','molies','batch_molies','checklist_runs','weighed_lots'] loop
    q := q||format('(select md5(string_agg(to_jsonb(x)::text, '''' order by to_jsonb(x)::text)) from %I x),', tb); end loop;
  q := 'select concat_ws(''|'','||q||format($q$(select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%2$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%3$L and created_at<now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x where id<>%3$L and parent_id is distinct from %3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by lot_id,piece_id)) from weighed_lot_pieces x where piece_id<>all(%2$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where created_at<now()))$q$, b16, allb, p9);
  execute q into snap;

  -- guards
  if not exists (select 1 from batches where id=b16 and batch_no='P1016' and status='growing' and machine_id is null and layout is null and deleted_at is null and batch_ident(id)='PE26 AUG02-26') or (select name from recipes where id=mainrun)<>'Main Run' then raise exception 'P1016 is not as expected'; end if;
  if (select string_agg(k.block_no||bc.cell_no||k.status||coalesce(k.box_id::text,'-'),' ' order by bc.cell_no) from batch_cells bc join blocks k on k.id=bc.block_id where bc.batch_id=b16 and bc.held_at_cycle is null)
     is distinct from (select string_agg('B'||(20335+g)||g||case when g<10 then 'finished'||p9 else 'in_batch-' end,' ' order by g) from generate_series(1,10) g) then raise exception 'blocks are not as expected'; end if;
  if (select count(*) from cycles where batch_id=b16 and status='completed' and deleted_at is null)<>1 or exists (select 1 from cycles where batch_id=b16 and status<>'completed') or exists (select 1 from unnest(allb) x where piece_at_work(x)) or (select count(*) from polish_jobs where job_no in ('PJ/0023','PJ/0030') and status='received')<>2 then raise exception 'cycle or job'; end if;

  -- 1. three held pieces, then the rows of the other seven
  update batch_cells set held_at_cycle=2, held_ct=v[cell_no][4], hold_reason='CUTOVER_BACKLOG: '||why[cell_no-7] where batch_id=b16 and cell_no>7; get diagnostics n=row_count; if n<>3 then raise exception 'held %', n; end if;
  select jsonb_agg(jsonb_build_object('cell_id',bc.id,'row',p.rr,'col',p.cc,'x',(p.cc-(rw[p.rr]+1)/2.0)*20.5,'y',(p.rr-2)*20.5)) into cells from (select rr, cc, row_number() over (order by rr,cc) no from generate_subscripts(rw,1) rr cross join lateral generate_series(1,rw[rr]) cc) p join batch_cells bc on bc.batch_id=b16 and bc.cell_no=p.no and bc.held_at_cycle is null;
  perform batch_layout_set(b16, jsonb_build_object('layout',jsonb_build_object('off','[]'::jsonb,'rows',to_jsonb(rw),'size',20),'holder_size',80,'cells',cells), cb||'PE26 AUG02-26 C2 sheet', true);

  -- 2. the new packet, and the measured pieces in the right one (each has its own weight, so no weighed-together lot)
  n := next_number('packet_no'); if n<>k0+1 then raise exception 'packet number % after %', n, k0; end if; pkt := 'PKT-'||n;
  insert into storage_boxes(box_no,name,note,site_id,purpose,active) values (pkt,'PE26 AUG02-26 · next C2 (7 pcs)','CUTOVER_BACKLOG: 137.225 ct, avg 3.16 mm, 20x20, C2 sheet 02-01-2027. 3 more held in PKT-9',site,'packet',true) returning id into pk;
  perform app_event('measured'), set_config('app.event_note', cb||'PE26 AUG02-26 C2 sheet, packed in '||pkt, true);
  update blocks k set status='in_batch', box_id=pk, length=v[bc.cell_no][1], width=v[bc.cell_no][2], height=v[bc.cell_no][3], weight=v[bc.cell_no][4], size_band_id=coalesce(band_for_height(v[bc.cell_no][3]),k.size_band_id) from batch_cells bc where bc.batch_id=b16 and bc.cell_no<=7 and k.id=bc.block_id; get diagnostics n=row_count; if n<>7 then raise exception 'active %', n; end if;
  perform app_event('held'), set_config('app.event_note', cb||'HOLD-PC of the PE26 AUG02-26 C2 sheet, in PKT-9', true);
  update blocks k set status='in_batch', box_id=p9, length=v[bc.cell_no][1], width=v[bc.cell_no][2], height=v[bc.cell_no][3], weight=v[bc.cell_no][4], size_band_id=coalesce(band_for_height(v[bc.cell_no][3]),k.size_band_id) from batch_cells bc where bc.batch_id=b16 and bc.cell_no>7 and k.id=bc.block_id; get diagnostics n=row_count; if n<>3 then raise exception 'hold pcs %', n; end if;
  perform app_event(null), set_config('app.event_note','',true);
  update storage_boxes set in_box_id=box5 where id=pk;
  update storage_boxes set name='PE26 AUG02-26 · HOLD (3 pcs)', note=concat_ws(' · ',note,'CUTOVER_BACKLOG: 3 HOLD-PC, 57.970 ct, avg 3.36 mm, 02-01-2027; 7 pcs moved to '||pkt) where id=p9;
  -- the stock list of BOX-1
  update box_manifest set pcs=3, ct=57.970, avg_h=3.36, note=concat_ws(' · ',note,cb||'3 held, 7 moved to '||pkt) where id=p9 and deleted_at is null; get diagnostics n=row_count; if n<>1 then raise exception 'list %', n; end if;
  update box_manifest set ct=v[seq][4], avg_h=v[seq][3] where parent_id=p9 and seq between 8 and 10 and deleted_at is null; get diagnostics n=row_count; if n<>3 then raise exception 'list held %', n; end if;
  update box_manifest set deleted_at=t, note=concat_ws(' · ',note,cb||'moved to '||pkt||' in BOX-5') where parent_id=p9 and seq<=7 and deleted_at is null; get diagnostics n=row_count; if n<>7 then raise exception 'list moved %', n; end if;

  -- 3. weight and heights going into C2; the holder size is not on the sheet, the top moly gives it at the start
  select jsonb_agg(jsonb_build_object('cell_no',cell_no,'weight',held_ct,'reason',hold_reason) order by cell_no) into holdj from batch_cells where batch_id=b16 and held_at_cycle=2;
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by) values (gen_random_uuid(),b16,1,137.225,(select jsonb_object_agg(g::text,v[g][3]) from generate_series(1,7) g),holdj,'[]',t,deena,deena,deena);
  update batches set recipe_id=mainrun, total_pieces=7, holder_size=null, notes=concat_ws(' | ',notes,cb||'ready for C2 on any machine, '||pkt||' in BOX-5: 7 active pcs 137.225 ct, avg 3.16 mm + 3 HOLD-PC 57.970 ct, avg 3.36 mm (PKT-9) = 195.195 ct, dated 02-01-2027, WS, 20x20') where id=b16;
  set constraints all immediate;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  select z into j from jsonb_array_elements(floor_snapshot()->'batches') z where z->>'id'=b16::text;
  if j is null or (j->>'final')::boolean or j->'held_by'<>'null' or j->>'machine' is not null or j->>'status'<>'growing' or coalesce(j#>>'{route,at}','lab')<>'lab' or j#>>'{last_cycle,output}'<>'pieces' or (j#>>'{last_cycle,final_pending}')::boolean or coalesce(j#>>'{route,acid}','false')<>'false' or (j->>'cycles_done')::int<>1
     or jsonb_array_length(j->'cells')<>7 or (j->>'weight_now')::numeric<>137.225 or j->>'recipe'<>'Main Run' or j#>'{layout,rows}'<>'[2,3,2]'::jsonb or (select round(avg(e.value::numeric),2) from jsonb_each_text(j->'now_heights') e where e.key::int<=7)<>3.16 then raise exception 'CHECK picker %', j-'cells'; end if;
  if (select string_agg(concat_ws(':',s.box_no,o.box_no,z.n,z.ct,z.h,z.b,z.held),' ' order by z.held) from storage_boxes s join storage_boxes o on o.id=s.in_box_id cross join lateral (select count(*) n, round(sum(k.weight),3) ct, round(avg(k.height),2) h, min(k.block_no)||'-'||max(k.block_no) b, count(bc.held_at_cycle) held from blocks k join batch_cells bc on bc.block_id=k.id and bc.batch_id=b16 where k.box_id=s.id and k.status='in_batch') z where s.id in (pk,p9))
     is distinct from pkt||':BOX-5:7:137.225:3.16:B20336-B20342:0 PKT-9:BOX-1:3:57.970:3.36:B20343-B20345:3' then raise exception 'CHECK packets'; end if;
  if exists (select 1 from weighed_lot_pieces where piece_id=any(allb) and is_current) or (select count(*) from blocks where box_id in (pk,p9))<>10 then raise exception 'CHECK weights'; end if;
  perform set_config('app.oneoff_result', pkt||' '||pk, true);
end $$;
select current_setting('app.oneoff_result', true) as result;
COMMIT;

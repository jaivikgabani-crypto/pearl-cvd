-- 29-12-2026: P1170 = PE16 DEC01-26, 27 seeds from the paper sheet, loaded and ready for C1 (owner request, one transaction). CUTOVER_BACKLOG.
--  · PE16 still runs P1126 C3: batches.machine_id stays empty (as the other waiting batches), PE16 is only its name (ident). The start of C1 sets the machine
--  · 27 fresh seed rows S20484-S20510, each linked to its source batch (from_batch_id); no source lot, block or job is changed
--  · the sheet gives only the counts per source (16 / 9 / 1 / 1), not which piece is which. Assigned here:
--      14 = PE04/P00064 (same size and weight as B136: 10.97x9.93, 1.82 ct) · 11-13, 15, 16, 19-22 = PE06/P00117 (the 9 other low pieces, 0.76-0.99 mm)
--      9 = PE01/P00065 (no match found, assumed) · the other 16 (1.04-1.14 mm) = P1146. All but 14 are assumed; seeds.lot_no says so
--  · weight: bulk 44.785 ct on the batch, row sum 44.610 ct · treatment and pre-leak are on the batch only (the prep steps have no times)
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe16 uuid := '21ab2d20-7d55-4000-8880-e34eb428d554'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  p1146 uuid := '4b73b146-3df7-4e37-a5b8-2cb5dd4cf423'; pe06 uuid := 'f391c149-5200-408b-b0e7-4441a092fa2d'; pe01 uuid := '1916ceb8-ea2d-496f-9427-496f7cb53eb3'; pe04 uuid := '75f4f263-b668-4ecd-8f40-8070095dc85c';
  bid uuid := gen_random_uuid(); no text; sn bigint; sd uuid; i int := 0; r int; k int; f uuid; rws int[] := array[4,6,7,6,4]; j jsonb; q text; snap text; snap2 text;
  v numeric[] := array[[9.61,9.23,1.10,1.82],[10.11,9.77,1.08,1.99],[8.83,8.46,1.11,1.51],[9.97,9.72,1.10,2.01],
    [9.54,9.38,1.07,1.84],[9.68,9.59,1.06,1.87],[8.86,8.82,1.06,1.58],[8.84,7.80,1.06,1.45],[9.01,8.05,1.01,1.43],[9.67,9.42,1.08,1.90],
    [8.51,8.16,0.99,1.27],[8.48,8.37,0.97,1.21],[8.76,8.68,0.76,1.10],[11.01,9.94,0.90,1.82],[10.16,8.83,0.91,1.49],[10.36,9.05,0.95,1.58],[9.41,9.29,1.08,1.81],
    [10.10,9.69,1.09,2.02],[8.89,8.53,0.92,1.28],[9.14,7.93,0.95,1.23],[9.63,8.30,0.92,1.35],[9.14,8.85,0.97,1.40],[9.79,9.60,1.04,1.88],
    [9.74,9.59,1.09,1.87],[9.83,9.45,1.04,1.83],[9.88,9.87,1.08,1.91],[10.18,10.01,1.14,2.16]];
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id not in (select seed_id from batch_cells where batch_id=%1$L)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from machines x))$q$, bid);
  execute q into snap;

  -- guards
  if exists (select 1 from batches where batch_no='P1170' or (ident_machine_id=pe16 and ident_run ilike 'DEC01%')) then raise exception 'P1170 or PE16 DEC01-26 exists already'; end if;
  if not exists (select 1 from machine_state s join cycles c on c.id=s.cycle_id where s.machine_id=pe16 and s.state='operational' and s.batch_id='821b73a3-e3e3-4d17-8bee-674ffdfabde0' and c.status='running') then raise exception 'PE16 is not running P1126'; end if;
  if (select string_agg(batch_no,',' order by batch_no) from batches where id in (p1146,pe06,pe01,pe04) and deleted_at is null) is distinct from 'P1146,PE01/P00065,PE04/P00064,PE06/P00117' then raise exception 'source batches'; end if;
  if (select name from recipes where id=main_run and deleted_at is null) is distinct from 'Main Run' then raise exception 'Main Run'; end if;

  -- 1. batch
  no := 'P'||next_number('batch_no'); if no<>'P1170' then raise exception 'the next batch number is %, not P1170', no; end if;
  insert into batches(id,batch_no,site_id,recipe_id,start_type,moly_stacking_text,no_of_moly,seed_size,holder_size,treatment_time,notes,total_pieces,total_weight,loaded_at,status,seed_make,ident_machine_id,ident_run,layout,layout_version)
  values (bid,no,site,main_run,'batch','5mm Flat 80Ø / 4.0/0.5(48) 60Ø',2,10,80,'11:05 + 11:06 min',
    'CUTOVER_BACKLOG: Loaded / ready for C1 (PE16 currently shows P1126 C3 running — start after closing P1126); Sheet recipe M-1 (H2 500 sccm, using default Main Run); Treatment 11:05+11:06; PLR 0.0150 -> 0.0297 (30 min, 0.49 mTorr/min); Microscope/Layout Gopal, Window/Chamber/Moly/Put/Condition SP, Pre-leak sd.; Seed sources (fresh rows created, source lots untouched): PE26 DEC02-26 P1146 (16 pcs), PE06 Mar01-26 P00117 (9 pcs), PE01/P00065 (1 pc), PE04/P00064/BP36 ~B136 (1 pc).',
    27,44.785,now(),'loaded','MSV',pe16,'DEC01-26',jsonb_build_object('off','[]'::jsonb,'rows',to_jsonb(rws),'size',10),1);

  -- 2. the 27 seeds
  perform set_config('app.event_note','CUTOVER_BACKLOG: PE16 DEC01-26 (P1170), from the paper sheet; source lot by the sheet count, source lot unchanged',true);
  for r in 1..5 loop for k in 1..rws[r] loop
    i := i+1; sn := next_number('barcode_seed'); if sn<>20483+i then raise exception 'seed number %', sn; end if;
    f := case when i=14 then pe04 when i=9 then pe01 when i in (11,12,13,15,16,19,20,21,22) then pe06 else p1146 end;
    insert into seeds(seed_no,barcode,lot_no,site_id,size_band_id,length,width,height,weight,status,origin,from_batch_id)
    values ('S'||sn,'1'||lpad(sn::text,9,'0'),case f when pe04 then 'PE04/P00064/B136' when pe01 then 'PE01/P00065 (piece assumed)' when pe06 then 'PE06/MAR01-26 (piece assumed)' else 'PE26/DEC02-26 (piece assumed)' end,
      site,band_for_height(v[i][3]),v[i][1],v[i][2],v[i][3],v[i][4],'available','slice',f) returning id into sd;
    insert into batch_cells(batch_id,cell_no,"row",col,piece_type,seed_id,start_weight,start_length,start_width,start_height,x_mm,y_mm)
    values (bid,i,r,k,'seed',sd,v[i][4],v[i][1],v[i][2],v[i][3],(k-(rws[r]+1)/2.0)*10.5,(r-3)*10.5);
    update seeds set status='in_batch' where id=sd;
  end loop; end loop;
  perform set_config('app.event_note','',true);

  -- checks before commit
  j := floor_batch_json(bid);
  if j->>'batch_no'<>'P1170' or j->>'ident_machine'<>'PE16' or j->>'ident_run'<>'DEC01-26' or j->>'status'<>'loaded' or j->>'recipe'<>'Main Run' or (j->>'cycles_done')::int<>0 or j->'last_cycle'<>'null' or (j->>'history_last') is not null
     or (j->>'weight_now')::numeric<>44.785 or jsonb_array_length(j->'cells')<>27 or exists (select 1 from cycles where batch_id=bid) then raise exception 'CHECK app view %', j-'cells'; end if;
  if (select count(*)<>27 or sum(c.start_weight)<>44.610 or sum(c.start_height)<>27.53 or round(avg(c.start_height),4)<>1.0196 or min(s.seed_no)<>'S20484' or max(s.seed_no)<>'S20510' or bool_or(s.status<>'in_batch' or s.weight<>c.start_weight or s.height<>c.start_height or s.box_id is not null)
      from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=bid and c.held_at_cycle is null) then raise exception 'CHECK pieces'; end if;
  if (select string_agg(n::text,'-' order by z.r) from (select "row" r,count(*) n from batch_cells where batch_id=bid group by 1) z) is distinct from '4-6-7-6-4' then raise exception 'CHECK layout'; end if;
  if (select count(*) filter (where s.from_batch_id=p1146)<>16 or count(*) filter (where s.from_batch_id=pe06)<>9 or count(*) filter (where s.from_batch_id=pe01)<>1 or count(*) filter (where s.from_batch_id=pe04)<>1 from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=bid) then raise exception 'CHECK sources'; end if;
  if (select count(*) from recipes)<>5 then raise exception 'CHECK recipes'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

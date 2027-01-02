-- One-off, 02-01-2027 (owner, step 2 cutover): PE09 JAN-01-27 (P1175) ready for cycle 1, NOT started; 51 new seeds (38 loaded, 13 held in lab stock); LJ/0061 and LJ/0050 closed.
-- Dry run first, then committed once: P1175 = 897bed4f-30ed-4fde-a772-9db0c2323edb, S20562-S20599 loaded, S20600-S20612 held. It refuses to run twice.
-- PE09 stays available with its checklist done; the operator starts C1 in the app. Molys are in the text only. Laser weights of the last parts were not taken, so the job totals are left as they were.
BEGIN isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe09 uuid := '5f5b9600-356a-4003-8c85-c1a5ccff75ec'; p29 uuid := 'fddb4476-3e3b-492d-97c6-8876798eb62f'; p46 uuid := '4b73b146-3df7-4e37-a5b8-2cb5dd4cf423'; l61 uuid := '49a7e9da-dd3d-46da-b4c0-f3534bbf0e6d'; l50 uuid := 'bd616e52-f295-4148-a35a-f566d306c276';
  mainrun uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; t timestamptz := now();
  nb uuid := gen_random_uuid(); no text; sn bigint; s1 bigint; sd uuid; i int; r int; c int; n int; src uuid; lj uuid; lot text; ids uuid[]; i61 uuid; i50 uuid; q text; snap text; snap2 text; j jsonb; ms text; rows int[] := array[5,7,7,7,7,5];
  -- L, W, H, ct: 1-38 = SR of the sheet, 39-51 = hold 1-13
  v numeric[] := array[[8.78,8.00,0.80,1.130],[8.01,7.93,0.78,1.045],[8.24,8.20,0.77,1.050],[7.91,7.54,0.78,0.995],[8.05,7.75,0.78,0.970],
    [8.07,7.52,0.76,0.975],[7.58,7.28,0.76,0.825],[7.90,7.20,0.75,0.960],[7.38,6.24,0.75,0.760],[7.85,7.21,0.75,0.960],[8.05,7.48,0.75,1.020],[7.57,6.45,0.76,0.820],
    [9.71,7.69,0.64,1.000],[9.61,9.39,0.57,1.105],[10.00,9.63,0.48,0.920],[10.04,9.70,0.48,0.985],[9.63,9.40,0.57,1.100],[10.54,9.64,0.59,1.205],[9.07,8.59,0.58,0.860],
    [9.97,7.81,0.61,1.005],[10.53,9.64,0.63,1.320],[9.52,9.06,0.50,0.970],[9.64,9.36,0.52,1.090],[9.64,9.05,0.57,1.055],[9.49,9.44,0.60,1.170],[9.73,7.78,0.67,1.030],
    [7.85,7.52,0.77,0.970],[7.36,6.04,0.76,0.730],[8.51,7.87,0.74,1.020],[10.03,7.82,0.51,0.910],[8.10,8.03,0.74,1.015],[7.55,5.96,0.74,0.715],[7.40,6.21,0.76,0.760],
    [8.32,8.02,0.76,1.105],[8.30,7.33,0.77,1.005],[8.09,7.73,0.80,1.020],[7.94,7.89,0.80,1.035],[8.01,7.58,0.82,1.050],
    [8.80,7.58,0.62,0.870],[7.93,7.76,0.84,0.845],[8.45,8.09,0.84,1.170],[8.36,8.27,0.78,0.865],[8.37,8.20,0.83,0.860],[8.27,7.94,0.82,0.670],
    [9.68,9.41,0.75,1.125],[9.63,9.20,0.76,1.115],[10.53,9.65,0.81,1.185],[9.66,9.13,0.73,0.993],[10.08,9.71,0.67,0.975],[9.75,7.35,0.74,0.815],[9.76,8.66,0.81,0.855]];
begin
  set local lock_timeout = '10s';
  perform 1 from machine_state where machine_id=pe09 for update; perform 1 from laser_jobs where id in (l61,l50) for update;
  select to_jsonb(x)::text into ms from machine_state x where machine_id=pe09;
  select array_agg(piece_id) into ids from laser_job_inputs where job_id in (l61,l50) and status='pending';
  -- everything that must not move (all machines, every other batch, cycle, job, box and piece)
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L and block_id<>all(%3$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L and seed_id is not null),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%3$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where created_at<now()), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id not in (%4$L,%5$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where piece_id<>all(%3$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_outputs x where created_at<now()),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_job_pieces x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from molies x), (select md5(string_agg(to_jsonb(x)::text,'' order by batch_id,position)) from batch_molies x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x), (select md5(string_agg(to_jsonb(x)::text,'' order by lot_id,piece_id)) from weighed_lot_pieces x), batch_weight_now(%6$L), batch_weight_now(%2$L))$q$, nb, p46, ids, l61, l50, p29);
  execute q into snap;

  -- guards
  if not exists (select 1 from machine_state x join checklist_runs k on k.id=x.checklist_run_id and k.status='completed' where x.machine_id=pe09 and x.state='available' and x.batch_id is null and x.cycle_id is null) then raise exception 'PE09 is not free: %', ms; end if;
  if exists (select 1 from batches where deleted_at is null and ident_machine_id=pe09 and ident_run ~ '^JAN-?01-27$') then raise exception 'PE09 JAN-01-27 exists already'; end if;
  if (select name from recipes where id=mainrun) is distinct from 'Main Run' or not exists (select 1 from batches where id=p29 and batch_no='P1029' and deleted_at is null) or not exists (select 1 from batches where id=p46 and batch_no='P1146' and total_pieces=15 and deleted_at is null) then raise exception 'sources changed'; end if;
  if (select string_agg(k.block_no,' ' order by k.block_no) from laser_job_inputs x join blocks k on k.id=x.piece_id where x.job_id=l61 and x.status='pending' and k.status='at_laser') is distinct from 'B20635 B20636 B20637 B20638 B20639 B20640 B20641 B20642 B20643 B20644 B20645 B20651 B20656 B20657'
     or (select count(*)||min(k.block_no)||max(k.block_no) from laser_job_inputs x join blocks k on k.id=x.piece_id where x.job_id=l50 and x.status='pending' and k.status='at_laser') is distinct from '15B23286B23300' or (select count(*) from laser_jobs where id in (l61,l50) and status='partly_received')<>2 then raise exception 'laser jobs changed'; end if;
  select id into strict i61 from laser_job_inputs where job_id=l61 and piece_type='chocolate'; select id into strict i50 from laser_job_inputs where job_id=l50 and piece_type='chocolate';

  -- 1. the batch, waiting for cycle 1 (on no machine until the operator starts it, as P1168)
  no := 'P'||next_number('batch_no');
  insert into batches(id,batch_no,machine_id,site_id,recipe_id,start_type,no_of_moly,moly_stacking_text,seed_size,holder_size,notes,total_pieces,total_weight,loaded_at,status,seed_make,ident_machine_id,ident_run,layout,layout_version)
  values (nb,no,pe09,site,mainrun,'batch',2,'4mm Flat 80Ø / 4.0/0.5(45) 60Ø',10,80,'CUTOVER_BACKLOG 02-01-2027: C1 ready to start. Recipe M-1, H2 500 sccm, Molys 4mm Flat 80 dia / 4.0/0.5(45) 60 dia (not linked: moly stock does not match), MSV, Layout & Microscope checked by sd (Sharad), 38-row sum 37.660 ct / header 37.40 ct. Avg height 0.69 mm (sheet header 0.68 mm). Sources: PE16-SEP-01-26 (P1029) 23 pcs + PE26-DEC-02-26 (P1146) 15 pcs; 13 more held back in lab stock.',
    38,37.400,t,'growing','MSV',pe09,'JAN-01-27','{"off": [], "rows": [5,7,7,7,7,5], "size": 10}',1);

  -- 2. the 51 seeds
  r := 1; c := 0;
  for i in 1..51 loop
    if i between 13 and 26 or i=30 or i>=45 then src := p46; lj := l50; lot := 'PE26/DEC02-26'; else src := p29; lj := l61; lot := 'PE16/SEP01-26'; end if;
    sn := next_number('barcode_seed'); s1 := coalesce(s1,sn); if sn<>s1+i-1 then raise exception 'seed numbers are not in a row at %', sn; end if;
    perform set_config('app.event_note', 'CUTOVER_BACKLOG: '||case when i<=38 then 'SR '||i||' of PE09 JAN-01-27' else 'hold pc from PE09 JAN-01-27 batching, 02-01-2027 (hold '||(i-38)||')' end||' · from '||lot||' ('||case when lj=l61 then 'LJ/0061' else 'LJ/0050' end||')', true);
    insert into seeds(seed_no,barcode,lot_no,site_id,size_band_id,length,width,height,weight,status,origin,from_batch_id)
    values ('S'||sn,'1'||lpad(sn::text,9,'0'),lot||case when i>38 then ' · hold pc from PE09 JAN-01-27 batching, 02-01-2027' else '' end,site,band_for_height(v[i][3]),v[i][1],v[i][2],v[i][3],v[i][4],'available','slice',src) returning id into sd;
    if i<=38 then
      c := c+1; if c>rows[r] then r := r+1; c := 1; end if;
      insert into batch_cells(batch_id,cell_no,"row",col,piece_type,seed_id,start_weight,start_length,start_width,start_height,x_mm,y_mm)
      values (nb,i,r,c,'seed',sd,v[i][4],v[i][1],v[i][2],v[i][3],(c-(rows[r]+1)/2.0)*10.5,(r-3.5)*10.5);
      update seeds set status='in_batch' where id=sd;
    end if;
    -- sizes are of the batching sheet, not of the laser return, so the job lines carry the seed numbers only
    insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no) values (lj,case when lj=l61 then i61 else i50 end,'child_plate','seed',sd,'S'||sn);
  end loop;

  -- 3. LJ/0061: the last 14 blocks are back (not weighed or measured yet, so no height or ct is written)
  perform app_event('separated'), set_config('app.event_note','CUTOVER_BACKLOG: back from LJ/0061, seed removed, 02-01-2027; not measured yet (height shown is before laser)',true);
  update blocks set status='in_batch' where id in (select piece_id from laser_job_inputs where job_id=l61 and status='pending');
  insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no) select l61,i61,'cell_piece','block',k.id,k.block_no,bc.cell_no from laser_job_inputs x join blocks k on k.id=x.piece_id join batch_cells bc on bc.block_id=k.id and bc.batch_id=p29 where x.job_id=l61 and x.status='pending';
  get diagnostics n = row_count; if n<>14 then raise exception 'LJ/0061 lines %', n; end if;
  -- 4. LJ/0050: 14 blocks sliced, B23300 held
  perform app_event('sliced'), set_config('app.event_note','CUTOVER_BACKLOG: sliced at LJ/0050, closed 02-01-2027',true);
  update batch_cells bc set held_at_cycle=2, hold_reason='Sliced into seeds', released_at=t, released_to='sliced' from blocks k where k.id=bc.block_id and bc.batch_id=p46 and k.block_no between 'B23286' and 'B23299' and k.id=any(ids);
  update blocks set status='consumed' where block_no between 'B23286' and 'B23299' and id=any(ids);
  get diagnostics n = row_count; if n<>14 then raise exception 'sliced %', n; end if;
  perform app_event('held'), set_config('app.event_note','CUTOVER_BACKLOG: 1 pc held, not sliced (LJ/0050), 02-01-2027',true);
  update batch_cells bc set held_at_cycle=2, hold_reason='CUTOVER_BACKLOG: 1 pc held, not sliced (LJ/0050), owner 02-01-2027. Which piece is not known: the last number was taken' from blocks k where k.id=bc.block_id and bc.batch_id=p46 and k.block_no='B23300';
  update blocks set status='in_batch' where block_no='B23300' and id=any(ids);
  insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no) select l50,i50,'cell_piece','block',k.id,k.block_no,26 from blocks k where k.block_no='B23300' and k.id=any(ids);
  perform app_event(null), set_config('app.event_note','',true);
  update batches set total_pieces=0 where id=p46;
  update laser_job_inputs set status='received', received_at=t, received_by=deena, returned_by=(select issued_to_person from laser_jobs where id=job_id) where job_id in (l61,l50) and status='pending';
  -- job weights are left as they are: nothing of this last part was weighed at the laser, a new total would show a false loss
  update laser_jobs set status='received', received_at=t, notes=concat_ws(' · ',notes,case id when l61 then 'CUTOVER_BACKLOG: closed 02-01-2027 (owner): all 29 seeds removed (23 in '||no||' PE09 JAN-01-27, 6 held in lab stock). Last 14 blocks back, not weighed: output and loss are of the first 15 blocks only.'
    else 'CUTOVER_BACKLOG: closed 02-01-2027 (owner): 25 of 26 pcs sliced into about 100 pcs, 88 now in the app, about 12 not batched yet; 1 pc held (B23300). 22 new: 15 in '||no||' PE09 JAN-01-27, 7 held in lab stock. Slices not weighed at laser.' end) where id in (l61,l50);

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  if (select to_jsonb(x)::text from machine_state x where machine_id=pe09) is distinct from ms or exists (select 1 from cycles where batch_id=nb) then raise exception 'CHECK PE09'; end if;
  if (select concat_ws(',',count(*),round(sum(s.weight),3),round(avg(s.height),2),count(*) filter (where s.from_batch_id=p29),count(*) filter (where s.from_batch_id=p46)) from batch_cells bc join seeds s on s.id=bc.seed_id where bc.batch_id=nb and s.status='in_batch' and s.seed_no='S'||(s1+bc.cell_no-1) and s.size_band_id is not null) is distinct from '38,37.660,0.69,23,15' then raise exception 'CHECK loaded'; end if;
  if (select concat_ws(',',count(*),round(sum(weight),3),count(*) filter (where from_batch_id=p29),count(*) filter (where from_batch_id=p46)) from seeds s where s.seed_no between 'S'||(s1+38) and 'S'||(s1+50) and length(s.seed_no)=6 and status='available' and box_id is null) is distinct from '13,12.343,6,7' then raise exception 'CHECK held'; end if;
  if (select string_agg(z.n::text,'-' order by z.rw) from (select "row" rw,count(*) n from batch_cells where batch_id=nb group by 1) z)<>'5-7-7-7-7-5' then raise exception 'CHECK rows'; end if;
  perform layout_check((select jsonb_agg(jsonb_build_object('row',"row",'col',col,'x',x_mm,'y',y_mm)) from batch_cells where batch_id=nb),80);
  if (select count(*) from laser_jobs where id in (l61,l50) and status='received')<>2 or exists (select 1 from laser_job_inputs where job_id in (l61,l50) and status<>'received') or (select string_agg(status||':'||z.n,',' order by status) from (select status,count(*) n from blocks where id=any(ids) group by 1) z)<>'consumed:14,in_batch:15' then raise exception 'CHECK jobs'; end if;
  if (select count(*) from batch_cells where batch_id=p46 and held_at_cycle is not null and released_at is null)<>1 or not exists (select 1 from piece_holds('block') h join blocks k on k.id=h.piece_id where k.block_no='B23300') or (select count(*) from polish_jobs where job_no='PJ/0038' and status='issued')<>1 then raise exception 'CHECK hold'; end if;
  select z into j from jsonb_array_elements(floor_snapshot()->'batches') z where z->>'id'=nb::text;
  if j is null or j->>'status'<>'growing' or j->>'recipe'<>'Main Run' or (j->>'cycles_done')::int<>0 or j->'last_cycle'<>'null' or j->>'history_last' is not null or j->'held_by'<>'null' or (j->>'final')::boolean or (j->>'weight_now')::numeric<>37.4 or j->>'ident_machine'<>'PE09' or j->>'ident_run'<>'JAN-01-27' or jsonb_array_length(j->'cells')<>38 then raise exception 'CHECK app view %', j-'cells'; end if;
  perform set_config('app.oneoff_result', no||' '||nb||' S'||s1||'-S'||sn, true);
end $$;
select current_setting('app.oneoff_result', true) as result;
COMMIT;

-- 25-12-2026: PE12/P00171 (Kodllin 175) re-opened as PE12 APR01-26, ready for Cycle 2 on PE12. Cycle 2 is NOT started.
--  · CH_236 165.880 -> 24 active pcs 117.755 ct bulk (rows 118.020) + 6 held REJECT (unweighed), laser + polish recorded as received (pattern: P1080)
--  · machine_id = null like every waiting batch (P1080 too): the floor list hides Kodllin batches with a machine whose last cycle ended > 30 days ago
--  · held_at_cycle = 1 as asked (the app's own holds after C1 use 2); reason starts with REJECT because hold_decision reads the start
--  · laser / polish dates are placeholders after C1's end: the real dates are not known
--  · C1 final heights of cells 1-24 are replaced by the sheet's; the Kodllin ones were:
--    2.54 2.58 2.67 2.64 2.67 2.60 2.64 2.57 2.62 2.60 2.62 2.59 2.51 2.60 2.54 2.41 2.60 2.65 2.54 2.58 2.63 2.64 2.67 2.60 (25-30 untouched)
--  · C1 fields before: run_hours 232.28, avg_growth 2.59, net_height 2.15, avg_growth_rate 9.28, weight_entering 165.88, net_weight 0
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bid uuid := '7dded8b4-1e1e-47dd-bed4-2d67ea597abe'; cid uuid := 'b005a77b-b549-4569-8784-c62ee0cf89d8'; chid uuid := '9db1a69d-1998-43a3-9e88-fe613fda8bcd';
  pe12 uuid := '8911cb85-ecb9-487b-ab4c-b0625c7a0715'; site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; jay uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12'; satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  l_out timestamptz := '2026-05-02 10:00+05:30'; l_in timestamptz := '2026-05-03 10:00+05:30'; p_out timestamptz := '2026-05-03 11:00+05:30'; p_in timestamptz := '2026-05-04 10:00+05:30';
  lj uuid := gen_random_uuid(); li uuid := gen_random_uuid(); pj uuid := gen_random_uuid(); r record; snap text; snap2 text; q text; n int;
begin
  -- everything that must not move
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>%2$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>%3$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id not in (select block_id from batch_cells where batch_id=%1$L and block_id is not null)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id not in (select seed_id from batch_cells where batch_id=%1$L and seed_id is not null)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where batch_id is distinct from %1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x where batch_id is distinct from %1$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x where id not in (%4$L,%5$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x))$q$, bid, cid, chid, lj, pj);
  execute q into snap;

  -- guards
  if (select status from batches where id=bid and deleted_at is null) is distinct from 'completed' or (select count(*) from cycles where batch_id=bid)<>1
     or (select status||cycle_no||output_type from cycles where id=cid) <> 'completed1chocolate' then raise exception 'batch changed'; end if;
  if (select status||weight||current_weight from chocolates where id=chid) is distinct from (select 'available'||weight||weight from chocolates where id=chid) or (select weight from chocolates where id=chid)<>165.88 then raise exception 'CH_236 changed'; end if;
  if (select count(*) from batch_cells c left join blocks k on k.id=c.block_id left join seeds s on s.id=c.seed_id where c.batch_id=bid and c.held_at_cycle is null and coalesce(k.status,s.status)='consumed')<>30 then raise exception 'pieces changed'; end if;
  if exists (select 1 from laser_jobs where batch_id=bid) or exists (select 1 from polish_jobs where batch_id=bid) or exists (select 1 from laser_job_inputs where piece_id=chid) then raise exception 'job exists'; end if;
  if (run_name_taken('APR01-26', pe12, site, bid)).id is not null then raise exception 'name taken'; end if;
  if (select state from machine_state where machine_id=pe12)<>'available' then raise exception 'PE12 not available'; end if;

  -- 1. batch + cycle 1
  update batches set status='growing', machine_id=null, ident_machine_id=pe12, ident_run='APR01-26', seed_make='MSU', total_pieces=24, seed_size=10, holder_size=80, no_of_moly=2,
    moly_stacking_text='4mm flat 80Ø & 3.0/0.5 (25) 64Ø', layout='{"rows":[4,5,6,5,4],"size":10}'::jsonb,
    notes=notes||' | CUTOVER_BACKLOG 25-12-2026: re-opened as PE12 APR01-26 for C2: 24 pcs, 117.755 ct bulk (row sum 118.020), avg 2.4517 mm, 4-5-6-5-4; 6 pcs Hold REJECT, details pending | C1 moly per sheet: 5mm flat 80Ø + 4.0/0.5(40) 64Ø (Kodllin: '||coalesce(moly_stacking_text,'')||')'
   where id=bid;
  update cycles set output_type='pieces', is_final=false, run_hours=231.68, avg_growth=2.57, net_height=2.14, avg_growth_rate=9.24, weight_entering=31.825, net_weight=134.055,
    end_remark=concat_ws(' · ', end_remark, 'Result Data sheet: 31.825 -> 165.880 ct, 0.43 -> 2.57 mm, 9.24 um/h, run 231:41 h (232.28 h by the clock) · Approved Gopal / AY')
   where id=cid;

  -- 2. laser: CH_236 separated
  insert into laser_jobs(id,job_no,batch_id,site_id,operation,issued_to_person,issued_by,issued_at,received_at,status,input_weight,processes,notes)
  values (lj,'LJ/'||lpad(next_number('laser_job')::text,4,'0'),bid,site,'facing',jay,deena,l_out,l_in,'issued',165.88,array['Separate'],
    'CUTOVER_BACKLOG: pre-C2 laser separation from CH_236; 6 held pcs REJECT pending details · output 117.755 ct bulk for 24 active pcs (row sum 118.020); the loss includes the 6 held pcs · dates are placeholders');
  insert into laser_job_inputs(id,job_id,piece_type,piece_id,piece_no,issue_weight,issue_height,status,received_at,mode,received_by,returned_by)
  values (li,lj,'chocolate',chid,'CH_236',165.88,2.57,'received',l_in,'separate',deena,jay);
  perform set_config('app.event_note','Separated at laser (CUTOVER_BACKLOG): 24 pcs 117.755 ct + 6 held REJECT',true);
  update chocolates set status='consumed', current_weight=0 where id=chid;

  -- 3. the 30 pieces: free the old places first, then 24 in 4-5-6-5-4 (rowSlots, 10 + 0.5 mm) and 6 held below
  update batch_cells set "row"="row"+100 where batch_id=bid;
  for r in select v.*, c.id cell, c.block_id, c.seed_id, c.piece_type from (values
    (1,1,2,-15.75,-21,11.11,10.77,2.58,5.520),(2,1,3,-5.25,-21,10.99,10.69,2.53,5.210),(3,1,4,5.25,-21,10.69,10.46,2.54,4.895),(4,1,5,15.75,-21,11.23,10.88,2.56,4.955),
    (5,2,1,-21,-10.5,10.91,10.72,2.47,4.255),(6,2,2,-10.5,-10.5,10.78,10.73,2.44,5.035),(7,2,3,0,-10.5,11.00,10.91,2.21,4.940),(8,2,4,10.5,-10.5,10.85,10.83,2.39,4.870),(9,2,5,21,-10.5,10.40,10.38,2.49,4.570),
    (10,3,1,-26.25,0,10.78,10.70,2.51,5.145),(11,3,2,-15.75,0,11.04,10.70,2.47,5.145),(12,3,3,-5.25,0,10.90,10.49,2.26,4.705),(13,3,4,5.25,0,10.80,10.68,2.18,4.755),(14,3,5,15.75,0,10.84,10.78,2.14,4.180),(15,3,6,26.25,0,10.97,10.96,2.52,5.355),
    (16,4,1,-21,10.5,10.63,10.60,2.51,5.105),(17,4,2,-10.5,10.5,10.29,10.26,2.49,4.595),(18,4,3,0,10.5,10.76,10.60,2.39,4.940),(19,4,4,10.5,10.5,10.81,10.77,2.47,5.095),(20,4,5,21,10.5,11.04,10.78,2.49,5.255),
    (21,5,2,-15.75,21,10.43,10.38,2.55,4.820),(22,5,3,-5.25,21,10.91,10.57,2.54,4.725),(23,5,4,5.25,21,11.19,10.73,2.52,5.380),(24,5,5,15.75,21,10.34,10.22,2.59,4.570)
    ) v(sr,rw,cl,x,y,l,w,h,ct) join batch_cells c on c.batch_id=bid and c.cell_no=v.sr order by v.sr loop
    update batch_cells set "row"=r.rw, col=r.cl, x_mm=r.x, y_mm=r.y where id=r.cell;
    update blocks set status='in_batch', weight=r.ct, length=r.l, width=r.w, height=r.h where id=r.block_id;
    update seeds set status='in_batch', weight=r.ct, length=r.l, width=r.w, height=r.h where id=r.seed_id;
    update cycle_cell_heights set final_height=r.h where cycle_id=cid and cell_id=r.cell;
    insert into laser_job_outputs(job_id,input_id,role,piece_type,piece_id,piece_no,cell_no,weight,length,width,height)
    select lj,li,'cell_piece',r.piece_type,coalesce(r.block_id,r.seed_id),coalesce((select block_no from blocks where id=r.block_id),(select seed_no from seeds where id=r.seed_id)),r.sr,r.ct,r.l,r.w,r.h;
  end loop;
  update batch_cells set held_at_cycle=1, hold_reason='REJECT · 6 pcs Hold (CUTOVER_BACKLOG: details pending from floor)', "row"=6, col=cell_no-24, x_mm=null, y_mm=null where batch_id=bid and cell_no between 25 and 30;
  perform set_config('app.event_note','Held before C2: REJECT, separated from CH_236, details pending from floor (CUTOVER_BACKLOG)',true);
  update blocks set status='in_batch' where id in (select block_id from batch_cells where batch_id=bid and cell_no>24);
  update seeds set status='in_batch' where id in (select seed_id from batch_cells where batch_id=bid and cell_no>24);
  perform set_config('app.event_note','',true);
  perform laser_job_totals(lj,l_in);
  update laser_jobs set output_weight=117.755, loss_weight=48.125, loss_pct=29.01 where id=lj;   -- bulk weight, not the row sum
  update handovers set status='accepted', done_at=l_out, done_by=jay where id=lj;

  -- 4. polish
  insert into polish_jobs(id,job_no,batch_id,site_id,after_cycle,sides,side,issued_at,issued_to,issued_by,status,received_at,received_by,returned_by,acid_status,notes)
  values (pj,'PJ/'||lpad(next_number('polish_job')::text,4,'0'),bid,site,1,1,'growth',p_out,satya,deena,'received',p_in,deena,satya,'done','CUTOVER_BACKLOG: pre-C2 polish completed · dates are placeholders');
  insert into polish_job_pieces(job_id,cell_id,cell_no,piece_type,piece_id,piece_no,height_before,height_after,sides,side,prev_status)
  select pj,c.id,c.cell_no,c.piece_type,coalesce(k.id,s.id),coalesce(k.block_no,s.seed_no),coalesce(k.height,s.height),coalesce(k.height,s.height),1,'growth','in_batch'
    from batch_cells c left join blocks k on k.id=c.block_id left join seeds s on s.id=c.seed_id where c.batch_id=bid and c.held_at_cycle is null;
  update handovers set status='accepted', done_at=p_out, done_by=satya where id=pj;

  -- checks before commit
  if batch_weight_now(bid)<>117.755 then raise exception 'weight %', batch_weight_now(bid); end if;
  if (select count(*)<>24 or sum(value::numeric)<>58.84 from jsonb_each_text(batch_now_heights(bid))) then raise exception 'heights %', batch_now_heights(bid); end if;
  if (select sum(weight) from laser_job_outputs where job_id=lj)<>118.020 then raise exception 'row sum'; end if;
  if batch_route(bid)->>'at'<>'lab' or batch_route(bid) ? 'acid' then raise exception 'route %', batch_route(bid); end if;
  if (select count(*) from batch_cells where batch_id=bid and held_at_cycle=1 and hold_decision='REJECT')<>6 then raise exception 'held'; end if;
  if (select string_agg(cnt::text,'-' order by rw) from (select "row" rw,count(*) cnt from batch_cells where batch_id=bid and held_at_cycle is null group by 1) z)<>'4-5-6-5-4' then raise exception 'rows'; end if;
  select count(*) into n from handovers where id in (lj,pj) and status='accepted'; if n<>2 then raise exception 'handovers %', n; end if;
  if (select status from laser_jobs where id=lj)<>'received' or (select status from chocolates where id=chid)<>'consumed' then raise exception 'laser'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;

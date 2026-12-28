-- 28-12-2026 (owner): PE26 DEC02-26 (P1146). "22 already and 9 given" at polish are SEEDS sliced from its blocks, about 3 seeds per block.
--  · 31 seeds / 3 = ~11 blocks sliced (8 for the 22, 3 for the 9): ESTIMATE; the lowest cells 1-11 are taken; 15 blocks stay on LJ/0050 for slicing
--  · the seeds know their batch, not their block (not known); no weight or height. CUTOVER_BACKLOG: the even share 11/26 of 220.2 ct stands in as laser output, so no false loss
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; jay uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12'; satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  bid uuid := '4b73b146-3df7-4e37-a5b8-2cb5dd4cf423'; lj uuid; ci laser_job_inputs; ch chocolates; ids uuid[] := '{}'; sid uuid; sn bigint; i int; w numeric := round(220.2*11/26,4);
begin
  select id into lj from laser_jobs where job_no='LJ/0050' and status='issued';
  select * into ci from laser_job_inputs where job_id=lj and piece_no='CH_1101' and status='pending' for update;
  select * into ch from chocolates where id=ci.piece_id and status='at_laser' and current_weight=220.2 and batch_id=bid;
  if ci.id is null or ch.id is null or (select count(*) from laser_job_inputs where job_id=lj)<>1
     or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.held_at_cycle is null and k.status='in_batch')<>26
     or exists (select 1 from polish_jobs where batch_id=bid) then raise exception 'P1146 changed'; end if;

  -- 1. CH_1101 separated: 11 blocks sliced, 15 stay at laser
  perform app_event('separated'); perform set_config('app.event_note','26 pieces, each keeps its number · about 11 sliced into 31 seeds, 15 still at laser (owner 28-12-2026)',true);
  update chocolates set status='consumed', current_weight=0 where id=ch.id;
  perform app_event('sliced'); perform set_config('app.event_note','Sliced into seeds at laser (LJ/0050) · which 11 blocks is an estimate, about 3 seeds per block',true);
  update blocks set status='consumed' where id in (select block_id from batch_cells where batch_id=bid and cell_no<=11);
  perform app_event(null); perform set_config('app.event_note','',true);
  update batch_cells set held_at_cycle=2, hold_reason='Sliced into seeds', released_at=now(), released_to='sliced' where batch_id=bid and cell_no<=11;
  insert into laser_job_inputs(id,job_id,piece_type,piece_id,piece_no,issue_length,issue_width,issue_height,part_of)
    select gen_random_uuid(),lj,'block',k.id,k.block_no,k.length,k.width,k.height,ci.id from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.deleted_at is null and c.cell_no>11;
  perform app_event('issued'); update blocks set status='at_laser' where id in (select piece_id from laser_job_inputs where part_of=ci.id); perform app_event(null);
  update laser_job_inputs set full_weight=issue_weight, issue_weight=w, status='received', received_at=now(), mode='lean', received_by=deena, returned_by=jay where id=ci.id;
  insert into laser_job_outputs(id,job_id,input_id,role,piece_type,piece_id,piece_no,weight) values (gen_random_uuid(),lj,ci.id,'same_piece','chocolate',ch.id,ch.chocolate_no,w);

  -- 2. the 31 seeds
  perform app_event('sliced'); perform set_config('app.event_note','Sliced from P1146 (PE26 DEC02-26) at laser, LJ/0050 · weight and height not known',true);
  for i in 1..31 loop
    sn := next_number('barcode_seed');
    insert into seeds(seed_no,barcode,lot_no,site_id,status,origin,from_batch_id) values ('S'||sn,'1'||lpad(sn::text,9,'0'),'PE26/DEC02-26',site,'available','slice',bid) returning id into sid;
    insert into laser_job_outputs(id,job_id,input_id,role,piece_type,piece_id,piece_no) values (gen_random_uuid(),lj,ci.id,'child_plate','seed',sid,'S'||sn);
    ids := ids || sid;
  end loop;
  perform app_event(null); perform set_config('app.event_note','',true);

  -- 3. the lot goes on with its 15 blocks
  perform set_config('app.lot_moves','on',true);
  update cycles set output_type='pieces', output_weight=220.2-w where id=ch.origin_cycle_id and output_type='chocolate';
  perform set_config('app.lot_moves','',true);
  update batches set total_pieces=15 where id=bid;
  update laser_jobs set processes=array['Separate','Slice'], notes=concat_ws(' · ',notes,'28-12-2026: about 11 of 26 blocks sliced into 31 seeds (at polish), 15 blocks still here · CUTOVER_BACKLOG: block count estimated at 3 seeds per block, seed weight not known') where id=lj;
  perform laser_job_totals(lj,now());

  -- 4. polish: 22 already there, 9 given now
  perform polish_issue(jsonb_build_object('job_id',gen_random_uuid(),'side','growth','issued_to',satya,'notes','PE26 DEC02-26 · 22 seeds sliced from its blocks (LJ/0050), already at polish before 28-12-2026; real issue date not known','pieces',(select jsonb_agg(jsonb_build_object('piece_type','seed','piece_id',u)) from unnest(ids[1:22]) u)),now());
  perform polish_issue(jsonb_build_object('job_id',gen_random_uuid(),'side','growth','issued_to',satya,'notes','PE26 DEC02-26 · 9 more seeds sliced from its blocks (LJ/0050), given 28-12-2026','pieces',(select jsonb_agg(jsonb_build_object('piece_type','seed','piece_id',u)) from unnest(ids[23:31]) u)),now());

  if (select count(*) from seeds where from_batch_id=bid and status='at_polish')<>31 or (select count(*) from laser_job_inputs where job_id=lj and status='pending')<>15
     or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and c.held_at_cycle is null and k.status='at_laser')<>15
     or (select status from laser_jobs where id=lj)<>'partly_received' then raise exception 'P1146 count check'; end if;
  if abs(batch_weight_now(bid)-(220.2-w))>0.001 then raise exception 'P1146 weight % not %', batch_weight_now(bid), 220.2-w; end if;
end $$;
commit;

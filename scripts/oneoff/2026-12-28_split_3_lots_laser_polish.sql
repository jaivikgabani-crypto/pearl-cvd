-- 28-12-2026 (owner): floor sheet; the polish count is at polish, laser = lot total minus polish. Which piece numbers went where is not on the sheet: the lowest cells are taken for polish.
--  · P1089 PE02 AUG01-26: 35 = 20 polish + 15 laser  · P1154 PE19 DEC02-26: 12 = 3 + 9  · P1090 PE08 OCT01-26: 41 = 29 + 12, CH_1072 is separated, the 12 stay on LJ/0058 (as the app does for a part return)
--  · CUTOVER_BACKLOG: after-laser weight of P1090's 29 not known: their even share (251.6846 of 355.830 ct) stands in as output, so no false loss is shown. Laser person of the 2 new jobs = Jayesh (not on the sheet)
--  · P1146 PE26 DEC02-26 is not touched: 22+9 at polish is more than its 26 pcs
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; jay uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12'; satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  r record; lj uuid; ci laser_job_inputs; ch chocolates;
begin
  -- 1. P1090: CH_1072 separated, 29 out, 12 stay on LJ/0058
  select id into lj from laser_jobs where job_no='LJ/0058' and status='issued';
  select * into ci from laser_job_inputs where job_id=lj and piece_no='CH_1072' and status='pending' for update;
  select * into ch from chocolates where id=ci.piece_id and status='at_laser' and current_weight=355.83;
  if ci.id is null or ch.id is null or (select count(*) from laser_job_inputs where job_id=lj)<>1 then raise exception 'LJ/0058 changed'; end if;
  perform app_event('separated'); perform set_config('app.event_note','41 pieces, each keeps its number · 29 to polish, 12 still at laser (floor sheet 28-12-2026)',true);
  update chocolates set status='consumed', current_weight=0 where id=ch.id;
  perform app_event(null); perform set_config('app.event_note','',true);
  update cycles set output_type='pieces' where id=ch.origin_cycle_id and output_type='chocolate';
  insert into laser_job_inputs(id,job_id,piece_type,piece_id,piece_no,issue_length,issue_width,issue_height,part_of)
    select gen_random_uuid(),lj,'block',k.id,k.block_no,k.length,k.width,k.height,ci.id from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=ch.batch_id and c.held_at_cycle is null and c.deleted_at is null and c.cell_no>29;
  perform app_event('issued'); update blocks set status='at_laser' where id in (select piece_id from laser_job_inputs where part_of=ci.id); perform app_event(null);
  update laser_job_inputs set full_weight=issue_weight, issue_weight=round(issue_weight*29/41,4), status='received', received_at=now(), mode='lean', received_by=deena, returned_by=jay where id=ci.id;
  insert into laser_job_outputs(id,job_id,input_id,role,piece_type,piece_id,piece_no,weight) values (gen_random_uuid(),lj,ci.id,'same_piece','chocolate',ch.id,ch.chocolate_no,round(355.83*29/41,4));
  update laser_jobs set batch_id=ch.batch_id, notes=concat_ws(' · ',notes,'28-12-2026: 29 of 41 pcs moved to polish, 12 still here · CUTOVER_BACKLOG: after-laser weight of the 29 not known, their issued share stands in') where id=lj;
  perform laser_job_totals(lj,now());

  -- 2. P1089 and P1154: a laser job for the rest of the lot
  for r in select b.id bid,b.batch_no,v.pol,v.pcs,v.pr,v.nt from (values ('P1089',20,35,null::text[],'PE02 AUG01-26 · 15 of 35 pcs, other 20 at polish'),('P1154',3,12,array['Same Ht Facing'],'PE19 DEC02-26 · 9 of 12 pcs, other 3 at polish')) v(bno,pol,pcs,pr,nt) join batches b on b.batch_no=v.bno and b.deleted_at is null loop
    if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.held_at_cycle is null and c.deleted_at is null and not piece_at_work(k.id) and k.status in ('finished','at_polish'))<>r.pcs
       or exists (select 1 from cycles where batch_id=r.bid and status='running') then raise exception '% changed', r.batch_no; end if;
    -- P1154's pieces were left "at polish" after PJ/0025 came back
    perform set_config('app.importing','on',true); update blocks set status='in_batch' where status='at_polish' and id in (select block_id from batch_cells where batch_id=r.bid and held_at_cycle is null); perform set_config('app.importing','off',true);
    lj := gen_random_uuid();
    insert into laser_jobs(id,job_no,site_id,operation,issued_to_person,issued_by,issued_at,status,processes,batch_id,notes)
      values (lj,'LJ/'||lpad(next_number('laser_job')::text,4,'0'),site,'facing',jay,deena,now(),'issued',r.pr,r.bid,r.nt||' · floor sheet 28-12-2026');
    insert into laser_job_inputs(id,job_id,piece_type,piece_id,piece_no,issue_weight,issue_length,issue_width,issue_height,was_finished)
      select gen_random_uuid(),lj,'block',k.id,k.block_no,k.weight,k.length,k.width,k.height,k.status='finished' from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.held_at_cycle is null and c.deleted_at is null and c.cell_no>r.pol;
    perform app_event('issued'); update blocks set status='at_laser' where id in (select piece_id from laser_job_inputs where job_id=lj); perform app_event(null);
    update laser_jobs set input_weight=coalesce((select sum(issue_weight) from laser_job_inputs where job_id=lj), round(batch_weight_now(r.bid)*(r.pcs-r.pol)/r.pcs,4)) where id=lj;
  end loop;

  -- 3. the polish jobs
  for r in select b.id bid,b.batch_no,v.pol,v.pcs,v.nt from (values ('P1089',20,35,'PE02 AUG01-26 · 20 of 35 pcs, other 15 at laser'),('P1090',29,41,'PE08 OCT01-26 · 29 of 41 pcs, other 12 at laser (LJ/0058)'),('P1154',3,12,'PE19 DEC02-26 · 3 of 12 pcs, other 9 at laser')) v(bno,pol,pcs,nt) join batches b on b.batch_no=v.bno and b.deleted_at is null loop
    perform polish_issue(jsonb_build_object('job_id',gen_random_uuid(),'batch_id',r.bid,'cells',(select jsonb_agg(g) from generate_series(1,r.pol) g),'side','growth','issued_to',satya,'notes',r.nt||' · floor sheet 28-12-2026'),now());
    if (select count(*) from polish_job_pieces x join polish_jobs p on p.id=x.job_id where p.batch_id=r.bid and p.status='issued')<>r.pol
       or (select count(*) from laser_job_inputs i join laser_jobs j on j.id=i.job_id join batch_cells c on c.block_id=i.piece_id where c.batch_id=r.bid and i.status='pending' and j.status in ('issued','partly_received'))<>r.pcs-r.pol
       or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=r.bid and c.held_at_cycle is null and k.status='at_laser')<>r.pcs-r.pol then raise exception '% split', r.batch_no; end if;
  end loop;
  if (select batch_weight_now(id) from batches where batch_no='P1090')<>355.83 or (select batch_weight_now(id) from batches where batch_no='P1089')<>231.72 or (select batch_weight_now(id) from batches where batch_no='P1154')<>57.225 then raise exception 'a lot weight moved'; end if;
end $$;
commit;

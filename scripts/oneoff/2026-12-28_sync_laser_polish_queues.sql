-- CUTOVER_BACKLOG 28-12-2026 (owner): open Laser and Polish queues = floor sheet of 28-12-2026.
--  1. PE13 SEP01-26 (P1049): CH_1050 separated, its 10 blocks on a new polish job (Satyaban), handover accepted
--  2. 7 jobs that were finished on the floor earlier are closed as received: LJ/0053 LJ/0055 LJ/0056, PJ/0021 PJ/0022 PJ/0024 PJ/0028
--  · no photo, no after-work weight or height: output/loss stay empty. Pieces keep the packet they are in (PKT-2, PKT-5, PKT-35); the rest go to the lab with no box
--  · CH_1077 (LJ/0055) goes to the lab with no box: it was not in the BOX-1 scan of 28-12
--  · P1046 and P1003 are loose pieces since 23-12, their cycle still said chocolate -> pieces, so the lot shows in the lab and can go on
--  · open polish pcs are 103 (1+9+20+29+3+22+9+10); the request said 113, a sum slip
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba'; p1049 uuid := '06446a81-390d-4966-85fe-a38903bd8832';
  nt text := 'CUTOVER_BACKLOG: Job was completed physically prior to 28-12-2026 sheet audit; closed to sync live Laser/Polish queues (re-weigh on next scan/load)';
  ljs uuid[] := array['a7bc2e61-78a5-4fa3-9613-77a207e5175e','32099aea-c4ad-47c2-9e9d-b528486e4047','a647341c-551b-4efa-94f7-db77fe4d47b7']::uuid[];
  pjs uuid[] := array['2f17934e-3f93-493c-ae0d-1aec34bc55d1','fb3cf7b2-aac6-4af6-bc94-5e74d88b2bc5','e20ce03c-6b89-44e7-8d7d-e5c1f12d4468','03ac540f-6fa1-4948-ba87-2cf7cb6fd787']::uuid[];
  ch chocolates; pj uuid := gen_random_uuid(); n int; q text; s1 text; s2 text;
begin
  -- everything that must not change
  q := $q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(j)::text,'' order by id)) from laser_jobs j where job_no not in ('LJ/0053','LJ/0055','LJ/0056')),
    (select md5(string_agg(to_jsonb(i)::text,'' order by i.id)) from laser_job_inputs i join laser_jobs j on j.id=i.job_id where j.job_no not in ('LJ/0053','LJ/0055','LJ/0056')),
    (select md5(string_agg(to_jsonb(p)::text,'' order by id)) from polish_jobs p where job_no not in ('PJ/0021','PJ/0022','PJ/0024','PJ/0028') and batch_id is distinct from '06446a81-390d-4966-85fe-a38903bd8832'),
    (select md5(string_agg(to_jsonb(c)::text,'' order by id)) from cycles c where status='running'),
    (select md5(string_agg(concat(id,status,box_id,weight),'' order by id)) from blocks k where exists (select 1 from laser_job_inputs i join laser_jobs j on j.id=i.job_id where i.piece_id=k.id and i.status='pending' and j.job_no not in ('LJ/0053','LJ/0055','LJ/0056'))))$q$;
  execute q into s1;

  if (select count(*) from laser_jobs where id=any(ljs) and status='issued')<>3 or (select count(*) from laser_job_inputs where job_id=any(ljs) and status='pending' and vault_status is null)<>36
     or (select count(*) from laser_job_inputs where job_id=any(ljs))<>36 or (select count(*) from polish_jobs where id=any(pjs) and status='issued')<>4 or (select count(*) from polish_job_pieces where job_id=any(pjs))<>121 then raise exception 'one of the 7 jobs changed'; end if;
  if exists (select 1 from cycles where status='running' and batch_id in (select batch_id from polish_jobs where id=any(pjs) union select p1049)) then raise exception 'a lot is growing'; end if;

  -- 1. PE13 SEP01-26 to polish
  select * into ch from chocolates where chocolate_no='CH_1050' and batch_id=p1049 and status='available' and current_weight=248.97 for update;
  if ch.id is null or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=p1049 and c.held_at_cycle is null and c.deleted_at is null and k.status='in_batch')<>10 then raise exception 'P1049 changed'; end if;
  perform app_event('separated'); perform set_config('app.event_note','CUTOVER_BACKLOG: Physically at Polish (28-12 floor sheet shows PE13/Sep01-26 = 10 pcs at Polish)',true);
  update chocolates set status='consumed', current_weight=0 where id=ch.id;
  perform app_event(null); perform set_config('app.event_note','',true);
  update cycles set output_type='pieces' where id=ch.origin_cycle_id and output_type='chocolate' and output_weight=248.97;
  perform polish_issue(jsonb_build_object('job_id',pj,'batch_id',p1049,'side','growth','issued_to',satya,'notes','CUTOVER_BACKLOG: Synced to 28-12-2026 floor sheet (10 pcs at Polish)'),now());
  update handovers set status='accepted', done_at=now(), done_by=deena, received_note='CUTOVER_BACKLOG: accepted by the 28-12-2026 queue sync, pieces were already at Polish' where id=pj and status='pending_receipt';
  get diagnostics n = row_count; if n<>1 then raise exception 'no handover for the new polish job'; end if;
  if polish_weight_in(pj) is distinct from 248.97 then raise exception 'pre-polish weight is %', polish_weight_in(pj); end if;

  -- 2a. the 3 laser jobs
  perform set_config('app.event_note',nt,true);
  update blocks k set status=case when i.was_finished then 'finished' else 'in_batch' end from laser_job_inputs i where i.job_id=any(ljs) and i.piece_type='block' and k.id=i.piece_id and k.status='at_laser';
  get diagnostics n = row_count; if n<>35 then raise exception 'laser gave back % blocks', n; end if;
  update chocolates set status='available' where chocolate_no='CH_1077' and status='at_laser';
  if not found then raise exception 'CH_1077 changed'; end if;
  update laser_job_inputs i set status='received', received_at=now(), received_by=deena, returned_by=j.issued_to_person from laser_jobs j where j.id=i.job_id and i.job_id=any(ljs);
  update laser_jobs set status='received', received_at=now(), notes=concat_ws(' · ',notes,nt) where id=any(ljs);

  -- 2b. the 4 polish jobs
  update cycles set output_type='pieces' where output_type='chocolate' and status='completed' and output_chocolate_id in (select id from chocolates where chocolate_no in ('CH_1047','CH_1004') and status='consumed');
  get diagnostics n = row_count; if n<>2 then raise exception 'P1046/P1003 cycles: %', n; end if;
  update blocks k set status=case when x.cell_id is null then 'available' else 'in_batch' end from polish_job_pieces x where x.job_id=any(pjs) and k.id=x.piece_id and k.status='at_polish';
  get diagnostics n = row_count; if n<>87 then raise exception 'polish gave back % blocks', n; end if;
  perform set_config('app.event_note','',true);
  update polish_jobs set status='received', received_at=now(), received_by=deena, returned_by=satya,
    notes=concat_ws(' · ',notes,nt,case when job_no='PJ/0022' then 'the 28-12 sheet lists 40 pcs / 3.62 mm / 150.65 ct at the bottom, the app has 42: count again' end) where id=any(pjs);

  -- 3. checks
  if (select count(*) from laser_jobs where status in ('issued','partly_received') and deleted_at is null)<>7 or (select sum(coalesce(c.total_pieces,1)) from laser_job_inputs i join laser_jobs j on j.id=i.job_id left join chocolates c on c.id=i.piece_id where i.status='pending' and j.status in ('issued','partly_received') and j.deleted_at is null)<>146 then raise exception 'open laser is not 7 jobs / 146 pcs'; end if;
  if (select count(*) from polish_jobs where status='issued' and deleted_at is null)<>8 or (select count(*) from polish_job_pieces x join polish_jobs j on j.id=x.job_id where j.status='issued' and j.deleted_at is null)<>103 then raise exception 'open polish is not 8 jobs / 103 pcs'; end if;
  if exists (select 1 from laser_jobs where id=any(ljs) and status<>'received') or exists (select 1 from polish_jobs where id=any(pjs) and status<>'received') then raise exception 'a job is still open'; end if;
  if exists (select 1 from laser_jobs where id=any(ljs) and (output_weight is not null or loss_weight is not null)) then raise exception 'a weight was made up'; end if;
  if (select count(*) from polish_job_pieces where job_id=pj)<>10 or not exists (select 1 from chocolates where id=ch.id and status='consumed' and box_id is null) then raise exception 'P1049 check'; end if;
  execute q into s2; if s1 is distinct from s2 then raise exception 'something outside changed'; end if;
end $$;
commit;

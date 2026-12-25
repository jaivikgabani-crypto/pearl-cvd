-- Phase 4: the real PE20 family flow (KODLLIN_STUDY §6A) end to end through sync_push, with numbering, parent links and rules.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; laser uuid; adm uuid; s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_las uuid := gen_random_uuid();
  mach uuid := (select id from machines where code = 'PE07'); party uuid;
  s1 uuid; s2 uuid; bx blocks; bat uuid := gen_random_uuid(); bno text; cyc1 uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  choc1 uuid; choc2 uuid; j uuid; r jsonb; b2 blocks; n int; inp uuid; loc uuid; c cycles; rid uuid; jo laser_jobs;
  passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  -- fixtures
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST laser phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into laser;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;   -- a Final needs an Admin's PIN (0149)
  insert into parties(name, kind) values ('TEST Laser Party', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values
    (s_op, op, dev, now() - interval '400 hours', now() + interval '1 hour'), (s_sup, sup, dev, now() - interval '400 hours', now() + interval '1 hour'),
    (s_las, laser, dev, now() - interval '400 hours', now() + interval '1 hour');
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values
    ('TEST/SEED/1', '1999999991', masma, 1.33, 11.05, 9.53, 0.82, 'available') returning id into s1;
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values
    ('TEST/SEED/2', '1999999992', masma, 1.20, 10.90, 9.40, 0.80, 'available') returning id into s2;
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values
    ('TEST/P00001/B9', '3999999991', masma, 5.77, 9.8, 9.6, 4.43, 'available') returning * into bx;
  select id into loc from stock_locations where site_id = masma and name like '%Laser' limit 1;
  insert into person_permissions(person_id, code, allowed) values (laser, 'laser.issue', true);   -- 0157: not a right of the laser role any more; here one person issues and takes the lots
  -- 0157: every return waits for the Lab Office admin (tested in laser_send_test.sql); here it is accepted at once
  create or replace function pg_temp.lab_accepts() returns trigger language plpgsql as $f$ begin new.status := 'accepted'; return new; end $f$;
  create trigger trg_test_lab_accepts before insert on handovers for each row when (new.kind = 'laser_return') execute function pg_temp.lab_accepts();
  -- machine ready: completed checklist
  rid := gen_random_uuid();
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
  values (rid, mach, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '400 hours', now() - interval '399 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = mach;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- load: cell 1 seed s1, cell 2 seed s2, cell 3 existing block bx → cycle 1 (not final)
  r := sync_push(jsonb_build_array(
    jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', now() - interval '398 hours',
      'payload', jsonb_build_object('batch_id', bat, 'machine_id', mach, 'seed_size', 10, 'holder_size', 80,
        'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1),
                                   jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2),
                                   jsonb_build_object('cell_no', 3, 'row', 5, 'col', 4, 'piece_type', 'block', 'piece_id', bx.id)))),
    jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now() - interval '397 hours',
      'payload', jsonb_build_object('cycle_id', cyc1, 'machine_id', mach, 'start_at', now() - interval '397 hours', 'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')))),
    jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', now() - interval '200 hours',
      'payload', jsonb_build_object('cycle_id', cyc1, 'end_at', now() - interval '200 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'),
        'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":5.9}]'::jsonb,
        'chocolate', '{"weight": 140.145, "length": 70, "width": 70, "height": 3.08}'::jsonb, 'is_final', false,
        'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/2.jpg'))))));
  select batch_no into bno from batches where id = bat;
  select output_chocolate_id into choc1 from cycles where id = cyc1;
  if (select count(*) from jsonb_array_elements(r) e where e->>'status' = 'applied') = 3 and choc1 is not null then passed := passed + 1;
  else failed := failed || ('T0 setup ' || r::text); end if;

  -- T1 a non-final chocolate cannot go to PKT
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '199 hours',
         'payload', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', choc1))))))->0;
  if r->>'error' like 'ONLY_FINAL_CHOCOLATES_GO_TO_PKT%' then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;

  -- T2 FACING between cycles: issue chocolate → locked (cannot issue again, cannot start the next cycle)
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '199 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', choc1))))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '199 hours',
         'payload', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'facing', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', choc1))))))->0;
  if (select status from chocolates where id = choc1) = 'at_laser' and r->>'error' like 'NOT_AVAILABLE%' and (select job_no from laser_jobs where id = j) ~ '^LJ/\d{4}$'
  then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;
  -- fresh checklist so only the laser lock can stop the start
  rid := gen_random_uuid();
  reset role;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
  values (rid, mach, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '198 hours', now() - interval '198 hours', 'completed');
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = mach;
  set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now() - interval '197 hours',
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', mach, 'start_at', now() - interval '197 hours', 'photos', '[{"id":"00000000-0000-4000-8000-000000000009","path":"x"}]'::jsonb))))->0;
  if r->>'error' like 'CHOCOLATE_NOT_AVAILABLE%' then passed := passed + 1; else failed := failed || ('T3 start while at laser ' || r::text); end if;

  -- T4 facing receive: weight cannot grow
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_las, 'device_time', now() - interval '197 hours',
         'payload', jsonb_build_object('job_id', j, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 150, 'height', 2.92))))))->0;
  if r->>'error' like 'WEIGHT_CANNOT_GROW%' then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;

  -- T5 facing receive (real CH_517 numbers: 140.145 → 107.32 ct, 3.08 → 2.92 mm) → same chocolate back, loss tracked, event 'faced'
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_las, 'device_time', now() - interval '196 hours',
         'payload', jsonb_build_object('job_id', j, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 107.32, 'length', 70, 'width', 70, 'height', 2.92))))))->0;
  select * into jo from laser_jobs where id = j;
  if (select status from chocolates where id = choc1) = 'available' and (select current_weight from chocolates where id = choc1) = 107.32
     and jo.status = 'received' and jo.loss_weight = 32.825 and jo.loss_pct = 23.42
     and exists (select 1 from piece_events where piece_id = choc1 and event_type = 'faced')
  then passed := passed + 1; else failed := failed || format('T5 %s loss=%s pct=%s', r, jo.loss_weight, jo.loss_pct); end if;

  -- T6 next cycle starts from the faced height (2.92) in every cell; then end it as FINAL (159.71 ct)
  r := sync_push(jsonb_build_array(
    jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now() - interval '195 hours',
      'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', mach, 'start_at', now() - interval '195 hours', 'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/3.jpg')))),
    jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', now() - interval '10 hours',
      'payload', jsonb_build_object('cycle_id', cyc2, 'end_at', now() - interval '10 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'),
        'heights', '[{"cell_no":1,"final":4.5},{"cell_no":2,"final":4.6},{"cell_no":3,"final":7.1}]'::jsonb,
        'chocolate', '{"weight": 159.71, "length": 72, "width": 72, "height": 4.6}'::jsonb, 'is_final', true, 'final_approved_by', adm,
        'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/4.jpg'))))));
  select output_chocolate_id into choc2 from cycles where id = cyc2;
  if (select min(start_height) = 2.92 and max(start_height) = 2.92 from cycle_cell_heights where cycle_id = cyc2) and choc2 is not null
     and (select status from batches where id = bat) = 'completed'
  then passed := passed + 1; else failed := failed || ('T6 ' || r::text); end if;

  -- T7 PKT chocolate → blocks. Someone already has <batch>/B1, so the seed cells get the next free numbers B2, B3; the block cell keeps its number.
  reset role;
  insert into blocks(block_no, barcode, site_id, weight, status) values (bno || '/B1', '3999999990', masma, 1, 'available');
  set local role authenticated;
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '9 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', choc2))))));
  select id into inp from laser_job_inputs where job_id = j;
  -- more out than in is refused
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_chocolate', 'person_session_id', s_las, 'device_time', now() - interval '8 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'rows', '[{"cell_no":1,"weight":100},{"cell_no":2,"weight":100}]'::jsonb))))->0;
  if r->>'error' like 'OUTPUT_WEIGHT_MORE_THAN_CHOCOLATE%' then passed := passed + 1; else failed := failed || ('T7a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_chocolate', 'person_session_id', s_las, 'device_time', now() - interval '8 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'rows', jsonb_build_array(
            jsonb_build_object('cell_no', 1, 'weight', 5.77, 'length', 9.9, 'width', 9.7, 'height', 4.43),
            jsonb_build_object('cell_no', 2, 'weight', 6.10, 'length', 9.8, 'width', 9.6, 'height', 4.50),
            jsonb_build_object('cell_no', 3, 'weight', 7.20, 'length', 9.9, 'width', 9.7, 'height', 6.90),
            jsonb_build_object('kind', 'scrap', 'weight', 0.40))))))->0;
  if r->>'status' = 'applied'
     and r->'result'->'blocks' @> jsonb_build_array(jsonb_build_object('cell_no', 1, 'block_no', bno || '/B2'), jsonb_build_object('cell_no', 2, 'block_no', bno || '/B3'),
                                                   jsonb_build_object('cell_no', 3, 'block_no', 'TEST/P00001/B9'))
     and (select seed_id from blocks where block_no = bno || '/B2') = s1
     and (select grow_count from blocks where id = bx.id) = bx.grow_count + 1 and (select status from blocks where id = bx.id) = 'available'
     and (select status from chocolates where id = choc2) = 'consumed'
     and (select size_band_id from blocks where block_no = bno || '/B2') = band_for_height(4.43)
     and (select c2.code from blocks b join colors c2 on c2.id = b.color_id where b.block_no = bno || '/B2') = 'WHITE'
     and (select loss_weight from laser_jobs where id = j) = round(159.71 - 5.77 - 6.10 - 7.20 - 0.40, 4)
  then passed := passed + 1; else failed := failed || ('T7 ' || r::text); end if;

  -- T8 PKT on B2 (grown on purchased seed s1): seed separated → seed back to available seeds with new size; block marked seed separated
  select * into b2 from blocks where block_no = bno || '/B2';
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '7 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'taken_by', laser, 'processes', '["Separate","Side DLC"]'::jsonb, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b2.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '6 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'seed_removal', 'returned_by', laser,
           'main', '{"weight": 4.40, "height": 3.60}'::jsonb, 'other', '{"weight": 1.28, "length": 9.30, "width": 8.85, "height": 0.83}'::jsonb))))->0;
  if r->>'status' = 'applied' and (select status from seeds where id = s1) = 'available' and (select weight from seeds where id = s1) = 1.28
     and (select seed_separated from blocks where id = b2.id) and (select size_band_id from seeds where id = s1) = band_for_height(0.83)
     and exists (select 1 from piece_events where piece_id = s1 and event_type = 'seed_recovered')
  then passed := passed + 1; else failed := failed || ('T8 ' || r::text); end if;

  perform set_config('request.headers', json_build_object('x-person-session', s_las)::text, true);
  -- T8b register: processes + 4 signatures (lab out = issuer, laser in = taken_by, laser out = returned_by, lab in = receiver)
  if exists (select 1 from jsonb_array_elements(laser_register(30)) x where x->>'id' = j::text and x->'processes' = '["Separate","Side DLC"]'::jsonb
             and x->>'laser_in' = (select name from people where id = laser) and x->>'lab_out' is not null
             and x->'lots'->0->>'laser_out' = (select name from people where id = laser) and x->'lots'->0->>'lab_in' is not null)
  then passed := passed + 1; else failed := failed || ('T8b register ' || left((select x::text from jsonb_array_elements(laser_register(30)) x where x->>'id' = j::text), 300)); end if;

  -- T9 the recovered seed can be loaded again (status available) — and B2 has no seed any more: seed removal refused, plate slicing → B2/1
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '5 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b2.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '4 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'seed_removal', 'main', '{"weight": 3}'::jsonb, 'other', '{"weight": 1}'::jsonb))))->0;
  if r->>'error' like 'NO_SEED_ATTACHED%' then passed := passed + 1; else failed := failed || ('T9a ' || r::text); end if;
  -- real numbers: 4.40 ct ×3.60 → parent 3.86 mm + new plate 0.57 mm
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '4 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'plate', 'main', '{"weight": 3.50, "height": 3.00}'::jsonb, 'other', '{"weight": 0.84, "height": 0.57}'::jsonb))))->0;
  -- since 0060 (owner 06-12-2026) a slice becomes a new seed (S…), linked back to its block
  if r->'result'->>'child_no' like 'S%' and (select from_block_id from seeds where seed_no = r->'result'->>'child_no') = b2.id
     and (select height from blocks where id = b2.id) = 3.00 and (select status from seeds where seed_no = r->'result'->>'child_no') = 'available'
  then passed := passed + 1; else failed := failed || ('T9 ' || r::text); end if;

  -- T10 a second slice gives a second new seed
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '3 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b2.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '2 hours',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'plate', 'main', '{"weight": 2.80}'::jsonb, 'other', '{"weight": 0.60}'::jsonb))))->0;
  if r->'result'->>'child_no' like 'S%' and (select count(*) from seeds where from_block_id = b2.id) = 2 then passed := passed + 1; else failed := failed || ('T10 ' || r::text); end if;

  -- T10b many slices in one go (owner 02-12-2026): block keeps its number, each slice is a new seed
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '2 hours',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b2.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '90 minutes',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'slice', 'main', '{"weight": 1.50, "height": 1.2}'::jsonb,
           'slices', '[{"weight": 0.40, "height": 0.5}, {"weight": 0.40, "height": 0.5}, {"weight": 0.30, "height": 0.4}]'::jsonb))))->0;
  if jsonb_array_length(r->'result'->'children') = 3 and (r->'result'->'children'->>0) like 'S%'
     and (select count(*) from seeds where from_block_id = b2.id) = 5 and (select weight from blocks where id = b2.id) = 1.50
     and (select mode from laser_job_inputs where id = inp) = 'slice' and (select loss_weight from laser_jobs where id = j) = 0.20
  then passed := passed + 1; else failed := failed || ('T10b ' || r::text); end if;
  -- a slice without weight is refused
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '80 minutes',
         'payload', jsonb_build_object('job_id', j, 'operation', 'pkt', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b2.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_pkt_block', 'person_session_id', s_las, 'device_time', now() - interval '70 minutes',
         'payload', jsonb_build_object('job_id', j, 'input_id', inp, 'mode', 'slice', 'main', '{"weight": 1.0}'::jsonb, 'slices', '[{"weight": 0.2}, {"height": 0.3}]'::jsonb))))->0;
  if r->>'error' like 'WEIGHT_REQUIRED%' then passed := passed + 1; else failed := failed || ('T10c ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.cancel', 'person_session_id', s_sup, 'device_time', now() - interval '65 minutes',
         'payload', jsonb_build_object('job_id', j, 'reason', 'test'))));

  -- T11 cancel: operator refused; supervisor cancels → piece unlocked
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now() - interval '1 hour',
         'payload', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', laser, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', bx.id))))));
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.cancel', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('job_id', j, 'reason', 'wrong piece'))))->0;
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T11a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.cancel', 'person_session_id', s_sup, 'device_time', now(),
         'payload', jsonb_build_object('job_id', j, 'reason', 'wrong piece'))))->0;
  if r->>'status' = 'applied' and (select status from blocks where id = bx.id) = 'available' and (select status from laser_jobs where id = j) = 'cancelled'
  then passed := passed + 1; else failed := failed || ('T11 ' || r::text); end if;

  -- T12 outside party, per-ct rate: charge = rate × input weight; challan stored; gate-in set on receive
  j := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('job_id', j, 'operation', 'facing', 'party_id', party, 'challan_no', 'CH-77', 'rate_basis', 'per_ct', 'rate', 10, 'gate_out_at', now(),
           'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', bx.id))))));
  select id into inp from laser_job_inputs where job_id = j;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('job_id', j, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 6.9, 'height', 6.5))))))->0;
  select * into jo from laser_jobs where id = j;
  if jo.charge = 72.00 and jo.challan_no = 'CH-77' and jo.gate_in_at is not null then passed := passed + 1;
  else failed := failed || format('T12 charge=%s %s', jo.charge, r); end if;

  -- T13 department transfer: seed moves to the Laser vault, ledger 'transferred'; a piece at the laser cannot move
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'transfer.dept', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('transfer_id', gen_random_uuid(), 'to_location_id', loc, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'seed', 'piece_id', s1))))))->0;
  if (r->'result'->>'transfer_no') ~ '^DT/\d{4}$' and (select location_id from seeds where id = s1) = loc
     and exists (select 1 from piece_events where piece_id = s1 and event_type = 'transferred') then passed := passed + 1;
  else failed := failed || ('T13 ' || r::text); end if;

  -- T14 full genealogy of the family is in the ledger
  if exists (select 1 from piece_events where piece_id = choc2 and event_type = 'cut')
     and exists (select 1 from piece_events where piece_id = b2.id and event_type = 'cut_from_chocolate')
     and exists (select 1 from piece_events where piece_id = b2.id and event_type = 'seed_removed')
     and exists (select 1 from piece_events where piece_id = b2.id and event_type = 'sliced')
     and exists (select 1 from piece_events e join seeds sd on sd.id = e.piece_id where sd.from_block_id = b2.id and e.event_type = 'sliced')
     and exists (select 1 from piece_events where piece_id = bx.id and event_type = 'received_grown')
  then passed := passed + 1; else failed := failed || ('T14 ledger: choc2=' || (select string_agg(event_type, ',') from piece_events where piece_id = choc2) || ' b2=' || (select string_agg(event_type, ',') from piece_events where piece_id = b2.id) || ' bx=' || (select string_agg(event_type, ',') from piece_events where piece_id = bx.id))::text; end if;

  -- T15 laser snapshot + loss report work for the device (report needs the reports right: supervisor)
  perform set_config('request.headers', json_build_object('x-person-session', s_sup)::text, true);
  r := laser_snapshot();
  if r ? 'pending' and jsonb_array_length(r->'operators') >= 1 and (laser_loss_report(current_date - 30, current_date)->'jobs') is not null then passed := passed + 1;
  else failed := failed || 'T15 snapshot/report'::text; end if;
  reset role;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

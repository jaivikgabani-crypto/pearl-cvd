-- After a cycle (owner 03/05-12-2026): chocolate → laser SEPARATE (pieces keep their numbers, one held) → POLISH (height after)
-- → next cycle starts from the polished pieces. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid(); pp uuid; s_pp uuid := gen_random_uuid(); h uuid;
  m1 uuid := (select id from machines where code = 'PE05'); m2 uuid := (select id from machines where code = 'PE06');
  tpl uuid := (select id from checklist_templates where name = 'Machine Cleaning' and active order by site_id nulls last limit 1);
  run1 uuid := gen_random_uuid(); run2 uuid := gen_random_uuid();
  s1 seeds; s2 seeds; s3 seeds; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  job uuid := gen_random_uuid(); inp uuid := gen_random_uuid(); pol uuid := gen_random_uuid(); choc uuid;
  reason uuid := (select id from closure_reasons where active limit 1);
  r jsonb; snap jsonb; bj jsonb; t0 timestamptz := now() - interval '60 hours';
  passed int := 0; failed text[] := '{}';
  photo jsonb := '[{"id":"00000000-0000-4000-8000-0000000000c1","path":"x"}]'::jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST route phone') returning id into dev;
  update people set active = false where role = 'admin' and not coalesce(is_owner, false);   -- only TEST Route is the Lab Office here
  insert into people(name, role, home_site_id) values ('TEST Route', 'admin', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Route polish', 'polish', masma) returning id into pp;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_pp, pp, dev, now() - interval '100 hours', now() + interval '1 hour');
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '100 hours', now() + interval '1 hour');
  select * into s1 from seeds where status = 'available' and site_id = masma and width is not null order by seed_no limit 1;
  select * into s2 from seeds where status = 'available' and site_id = masma and width is not null and id <> s1.id order by seed_no limit 1;
  select * into s3 from seeds where status = 'available' and site_id = masma and width is not null and id not in (s1.id, s2.id) order by seed_no limit 1;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, status, completed_at) values
    (run1, m1, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours'), (run2, m2, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run1 where machine_id = m1;
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run2 where machine_id = m2;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id),
                                      jsonb_build_object('cell_no', 3, 'row', 4, 'col', 6, 'piece_type', 'seed', 'piece_id', s3.id))))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'batch_id', bat, 'start_at', t0, 'photos', photo))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '40 hours',
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', t0 + interval '40 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000c2","path":"y"}]'::jsonb,
           'free_machine', true, 'is_final', false, 'result', 'chocolate', 'chocolate', jsonb_build_object('weight', 3.0),
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 2.10), jsonb_build_object('cell_no', 2, 'final', 2.20), jsonb_build_object('cell_no', 3, 'final', 2.30))))))->0;
  choc := (select output_chocolate_id from cycles where id = cyc);

  -- T1 chocolate to the laser: the batch shows "at laser"
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_op, 'device_time', t0 + interval '41 hours',
         'payload', jsonb_build_object('job_id', job, 'operation', 'facing', 'person_id', op, 'processes', '["Separate","Side DLC","Same Ht Facing","Seed Remove"]'::jsonb,
           'pieces', jsonb_build_array(jsonb_build_object('input_id', inp, 'piece_type', 'chocolate', 'piece_id', choc))))))->0;
  reset role; bj := floor_batch_json(bat); set local role authenticated;
  if r->>'status' = 'applied' and bj->'route'->>'at' = 'laser' then passed := passed + 1; else failed := failed || ('T1 ' || r::text || ' ' || coalesce(bj->>'route', '-')); end if;

  -- T2 back from the laser as separate pieces (piece 3 cracked → held); no per-piece weights, total 2.8 ct
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_separate', 'person_session_id', s_op, 'device_time', t0 + interval '44 hours',
         'payload', jsonb_build_object('job_id', job, 'input_id', inp, 'total_weight', 2.8,
           'rows', jsonb_build_array(jsonb_build_object('cell_no', 1, 'height', 2.00, 'weight', 1.5), jsonb_build_object('cell_no', 2, 'height', 2.05, 'weight', 1.3),
                                     jsonb_build_object('cell_no', 3, 'hold', true, 'reason', 'crack'))))))->0;
  reset role; bj := floor_batch_json(bat); set local role authenticated;
  if r->>'status' = 'applied' and (select status from chocolates where id = choc) = 'consumed' and (select output_type from cycles where id = cyc) = 'pieces'
     and (select output_weight from cycles where id = cyc) = 2.8 and (select held_at_cycle from batch_cells where batch_id = bat and cell_no = 3) = 2
     and bj->'route'->>'at' = 'lab' and (bj->'now_heights'->>'2')::numeric = 2.05 and bj->'now_heights'->'3' is null
     and (select loss_weight from laser_jobs where id = job) = 0.2
  then passed := passed + 1; else failed := failed || ('T2 ' || r::text || ' ' || bj::text); end if;
  -- T2b (owner 05-12-2026) first separation: every seed became a new block B + n (the held one too) with its laser height; the cells point to the blocks;
  -- Seed Remove was ticked, so each seed got back its own number and is available again, and the block has seed attached = no
  if jsonb_array_length(r->'result'->'new_blocks') = 3
     and exists (select 1 from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = bat and bc.cell_no = 1 and k.block_no ~ '^B[1-9]\d*$'
                  and k.seed_id = s1.id and k.seed_separated and k.height = 2.00 and k.status = 'in_batch')
     and (select count(*) from batch_cells where batch_id = bat and piece_type = 'block') = 3
     and (select status from seeds where id = s1.id) = 'available'
     and exists (select 1 from piece_events where piece_id = s1.id and event_type = 'grown_into_block')
     and exists (select 1 from piece_events where piece_id = s1.id and event_type = 'seed_removed')
     and (select piece_type from laser_job_outputs where job_id = job and cell_no = 1 and role = 'cell_piece') = 'block'
  then passed := passed + 1; else failed := failed || ('T2b ' || r::text); end if;
  -- T2c batch page pieces list: the new block number and the seed it grew on
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true); bj := batch_detail(bat);
  if exists (select 1 from jsonb_array_elements(bj->'pieces') x where (x->>'cell_no')::int = 1 and x->>'no' ~ '^B[1-9]\d*$' and x->>'from_seed' is not null)
  then passed := passed + 1; else failed := failed || ('T2c ' || coalesce(bj->'pieces', 'null'::jsonb)::text); end if;

  -- T3 the batch is still waiting (separated chocolate does not end the batch)
  snap := floor_snapshot();
  if exists (select 1 from jsonb_array_elements(snap->'batches') x where x->>'id' = bat::text) then passed := passed + 1; else failed := failed || 'T3 not waiting'::text; end if;

  -- T4 to polish (1 side): route says polish, height before = laser height; the next cycle cannot start while at polish
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_op, 'device_time', t0 + interval '45 hours',
         'payload', jsonb_build_object('job_id', pol, 'batch_id', bat, 'sides', 1))))->0;
  reset role; bj := floor_batch_json(bat); set local role authenticated;
  if r->>'status' = 'applied' and bj->'route'->>'at' = 'polish' and (select count(*) from polish_job_pieces where job_id = pol) = 2
     and (select height_before from polish_job_pieces where job_id = pol and cell_no = 1) = 2.00
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0 + interval '46 hours',
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', m2, 'batch_id', bat, 'start_at', t0 + interval '46 hours', 'photos', photo))))->0;
  if r->>'status' <> 'applied' and r::text like '%BATCH_AT_POLISH%' then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;

  perform sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.confirm', 'person_session_id', s_pp, 'device_time', t0 + interval '46 hours 30 minutes', 'payload', jsonb_build_object('id', pol))));
  -- T6 back from polish: heights after; route back in lab; history has "polished"
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.receive', 'person_session_id', s_pp, 'device_time', t0 + interval '47 hours',
         'payload', jsonb_build_object('job_id', pol, 'rows', jsonb_build_array(jsonb_build_object('cell_no', 1, 'after', 1.95), jsonb_build_object('cell_no', 2, 'after', 1.98))))))->0;
  h := (select id from handovers where job_id = pol and kind = 'polish_return');   -- the Lab Office accepts it, then the acid boil
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.confirm', 'person_session_id', s_op, 'device_time', t0 + interval '47 hours 10 minutes', 'payload', jsonb_build_object('id', h))))->0;
  perform sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'acid.boil', 'person_session_id', s_op, 'device_time', t0 + interval '47 hours 20 minutes', 'payload', jsonb_build_object('id', gen_random_uuid(), 'job_id', pol, 'receiver_id', op))));
  reset role; bj := floor_batch_json(bat); set local role authenticated;
  if r->>'status' = 'applied' and bj->'route'->>'at' = 'lab' and (bj->'now_heights'->>'1')::numeric = 1.95 and jsonb_array_length(bj->'route'->'steps') = 2
     and exists (select 1 from piece_events where piece_id = (select block_id from batch_cells where batch_id = bat and cell_no = 1) and event_type = 'polished')
  then passed := passed + 1; else failed := failed || ('T6 ' || r::text || ' ' || bj::text); end if;

  -- T7 next cycle: same pieces (2, the held one stays out), start heights = after polish, weight entering = 2.8
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0 + interval '48 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', m2, 'batch_id', bat, 'start_at', t0 + interval '48 hours', 'photos', photo))))->0;
  if r->>'status' = 'applied' and (select input_type from cycles where id = cyc2) = 'batch'
     and (select h.start_height from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc2 and bc.cell_no = 2) = 1.98
     and not exists (select 1 from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc2 and bc.cell_no = 3)
  then passed := passed + 1; else failed := failed || ('T7 ' || r::text || ' cells ' || (select count(*) from cycle_cell_heights where cycle_id = cyc2)); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

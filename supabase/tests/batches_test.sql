-- Movable batches (owner 03-12-2026): a batch is made without a machine, started on any cleaned machine,
-- the machine is freed at the end, and the next cycle can run on another machine. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE05'); m2 uuid := (select id from machines where code = 'PE06');
  tpl uuid := (select id from checklist_templates where name = 'Machine Cleaning' and active order by site_id nulls last limit 1);
  run1 uuid := gen_random_uuid(); run2 uuid := gen_random_uuid();
  s1 seeds; s2 seeds; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  reason uuid := (select id from closure_reasons where active limit 1);
  r jsonb; b batches; ms machine_state; snap jsonb; t0 timestamptz := now() - interval '50 hours';
  passed int := 0; failed text[] := '{}';
  photo jsonb := '[{"id":"00000000-0000-4000-8000-0000000000b1","path":"x"}]'::jsonb;
  push jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST batches phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'supervisor', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '100 hours', now() + interval '1 hour');
  select * into s1 from seeds where status = 'available' and site_id = masma and width is not null order by seed_no limit 1;
  select * into s2 from seeds where status = 'available' and site_id = masma and width is not null and id <> s1.id order by seed_no limit 1;
  -- both machines cleaned and free
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, status, completed_at) values
    (run1, m1, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours'), (run2, m2, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run1 where machine_id = m1;
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run2 where machine_id = m2;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 batch made in the Batches area (no machine): simple number P + n (owner 05-12-2026), pieces taken from stock
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id))))))->0;
  select * into b from batches where id = bat;
  if r->>'status' = 'applied' and b.batch_no ~ '^P[1-9]\d*$' and b.machine_id is null and (select status from seeds where id = s1.id) = 'in_batch'
  then passed := passed + 1; else failed := failed || ('T1 ' || r::text || ' ' || coalesce(b.batch_no, '-')); end if;

  -- T2 the new batch is listed as waiting in the board snapshot
  snap := floor_snapshot();
  if exists (select 1 from jsonb_array_elements(snap->'batches') x where x->>'id' = bat::text and x->>'machine' is null) then passed := passed + 1; else failed := failed || 'T2 not in batches list'::text; end if;

  -- T3 start it on PE05 → the number stays P + n (no machine prefix), batch on PE05
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'batch_id', bat, 'start_at', t0, 'photos', photo))))->0;
  select * into b from batches where id = bat;
  if r->>'status' = 'applied' and b.batch_no ~ '^P[1-9]\d*$' and b.machine_id = m1 and b.status = 'growing' then passed := passed + 1;
  else failed := failed || ('T3 ' || r::text || ' ' || coalesce(b.batch_no, '-')); end if;

  -- T4 the same batch cannot start on PE06 while it runs on PE05; it is not in the waiting list
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', m2, 'batch_id', bat, 'start_at', t0, 'photos', photo))))->0;
  snap := floor_snapshot();
  if r->>'error' like 'BATCH_ALREADY_RUNNING%' and not exists (select 1 from jsonb_array_elements(snap->'batches') x where x->>'id' = bat::text)
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;

  -- T5 end (not final) with free_machine → PE05 needs cleaning and holds no batch; the batch waits
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '40 hours',
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', t0 + interval '40 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000b2","path":"y"}]'::jsonb,
           'free_machine', true, 'is_final', false, 'chocolate', jsonb_build_object('weight', 3.1),
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', coalesce(s1.height, 1) + 1), jsonb_build_object('cell_no', 2, 'final', coalesce(s2.height, 1) + 1))))))->0;
  select * into ms from machine_state where machine_id = m1; snap := floor_snapshot();
  if r->>'status' = 'applied' and ms.state = 'prep_needed' and ms.batch_id is null
     and exists (select 1 from jsonb_array_elements(snap->'batches') x where x->>'id' = bat::text and (x->>'cycles_done')::int = 1 and x->>'machine' = 'PE05')
  then passed := passed + 1; else failed := failed || ('T5 ' || r::text || ' state ' || ms.state); end if;

  -- T6 next cycle on another machine (PE06): cycle 2 from the chocolate, number kept, batch now on PE06
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0 + interval '45 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', m2, 'batch_id', bat, 'start_at', t0 + interval '45 hours', 'photos', photo))))->0;
  select * into b from batches where id = bat;
  if r->>'status' = 'applied' and (select cycle_no from cycles where id = cyc2) = 2 and (select input_type from cycles where id = cyc2) = 'chocolate'
     and b.batch_no ~ '^P[1-9]\d*$' and b.machine_id = m2 and (select state from machine_state where machine_id = m2) = 'operational'
  then passed := passed + 1; else failed := failed || ('T6 ' || r::text); end if;

  -- T7 a machine without a picked batch cannot start
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', m1, 'start_at', t0, 'photos', photo))))->0;
  if r->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T7 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

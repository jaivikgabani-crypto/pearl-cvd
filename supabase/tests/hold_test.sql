-- Hold pieces box (owner 03/05-12-2026). Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE05'); m2 uuid := (select id from machines where code = 'PE06');
  tpl uuid := (select id from checklist_templates where name = 'Machine Cleaning' and active order by site_id nulls last limit 1);
  run1 uuid := gen_random_uuid(); run2 uuid := gen_random_uuid();
  s1 seeds; s2 seeds; s3 seeds; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  reason uuid := (select id from closure_reasons where active limit 1);
  r jsonb; box jsonb; c2 uuid; c3 uuid; t0 timestamptz := now() - interval '80 hours';
  passed int := 0; failed text[] := '{}';
  photo jsonb := '[{"id":"00000000-0000-4000-8000-0000000000d1","path":"x"}]'::jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST hold phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Hold', 'admin', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '100 hours', now() + interval '1 hour');
  select * into s1 from seeds where status = 'available' and site_id = masma and width is not null order by seed_no limit 1;
  select * into s2 from seeds where status = 'available' and site_id = masma and width is not null and id <> s1.id order by seed_no limit 1;
  select * into s3 from seeds where status = 'available' and site_id = masma and width is not null and id not in (s1.id, s2.id) order by seed_no limit 1;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, status, completed_at) values
    (run1, m1, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours'), (run2, m2, masma, tpl, t0 - interval '3 hours', 'completed', t0 - interval '2 hours');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run1 where machine_id = m1;
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = run2 where machine_id = m2;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  set local role authenticated;

  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id),
                                      jsonb_build_object('cell_no', 3, 'row', 4, 'col', 6, 'piece_type', 'seed', 'piece_id', s3.id))))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'batch_id', bat, 'start_at', t0, 'photos', photo))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '30 hours',
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', t0 + interval '30 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000d2","path":"y"}]'::jsonb,
           'free_machine', true, 'is_final', false, 'result', 'pieces', 'pieces_weight', 5.8,
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 2.10), jsonb_build_object('cell_no', 2, 'final', 1.40), jsonb_build_object('cell_no', 3, 'final', 2.30))))))->0;
  -- cycle 2 starts with piece 2 held (height not suited)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0 + interval '35 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', m2, 'batch_id', bat, 'start_at', t0 + interval '35 hours', 'photos', photo,
           'hold', jsonb_build_array(jsonb_build_object('cell_no', 2, 'reason', 'low height'))))))->0;
  box := hold_box();
  c2 := (select id from batch_cells where batch_id = bat and cell_no = 2);
  -- T1 the held piece is in the box with its last height and reason
  if exists (select 1 from jsonb_array_elements(box) x where (x->>'cell_id')::uuid = c2 and (x->>'height')::numeric = 1.40 and x->>'reason' = 'low height' and (x->>'batch_waiting')::boolean = false)
  then passed := passed + 1; else failed := failed || ('T1 ' || r::text || ' ' || box::text); end if;
  -- T2 cannot go back into the batch while it grows
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'hold.release', 'person_session_id', s_op, 'device_time', t0 + interval '36 hours',
         'payload', jsonb_build_object('cell_id', c2, 'to', 'batch'))))->0;
  if r->>'status' <> 'applied' and r::text like '%BATCH_NOT_WAITING%' then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;
  -- T3 scrap needs a reason
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'hold.release', 'person_session_id', s_op, 'device_time', t0 + interval '36 hours',
         'payload', jsonb_build_object('cell_id', c2, 'to', 'scrap'))))->0;
  if r->>'status' <> 'applied' and r::text like '%SCRAP_REASON_REQUIRED%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;
  -- T4 back to stock: available with its grown height, out of the box, history says released
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'hold.release', 'person_session_id', s_op, 'device_time', t0 + interval '36 hours',
         'payload', jsonb_build_object('cell_id', c2, 'to', 'stock'))))->0;
  -- (cycle 1 ended as separate pieces, so piece 2 is now a block grown on seed 2, owner 05-12-2026)
  if r->>'status' = 'applied' and (select k.status || ' ' || k.height from blocks k join batch_cells bc on bc.block_id = k.id where bc.id = c2) = 'available 1.40'
     and not exists (select 1 from jsonb_array_elements(hold_box()) x where (x->>'cell_id')::uuid = c2)
     and exists (select 1 from piece_events where piece_id = (select block_id from batch_cells where id = c2) and event_type = 'released')
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;
  -- T5 cycle 2 ends; piece 3 is held by hand, then goes back into the waiting batch (its spot is free)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '60 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'end_at', t0 + interval '60 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000d3","path":"z"}]'::jsonb,
           'free_machine', true, 'is_final', false, 'result', 'pieces', 'pieces_weight', 5.8,
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 2.90), jsonb_build_object('cell_no', 3, 'final', 3.00))))))->0;
  reset role; update batch_cells set held_at_cycle = 3, hold_reason = 'check' where batch_id = bat and cell_no = 3; set local role authenticated;
  c3 := (select id from batch_cells where batch_id = bat and cell_no = 3);
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'hold.release', 'person_session_id', s_op, 'device_time', t0 + interval '61 hours',
         'payload', jsonb_build_object('cell_id', c3, 'to', 'batch'))))->0;
  if r->>'status' = 'applied' and (select held_at_cycle from batch_cells where id = c3) is null and (select total_pieces from batches where id = bat) = 2
  then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;
  -- T6 the piece page growth: piece 1 ran 2 cycles with its own heights
  -- (the seed may also have older cycles from Kodllin: they come first)
  if (select count(*) from jsonb_array_elements(piece_growth(s1.id)) x where x->>'batch_id' = bat::text) = 2
     and (select (x->>'start')::numeric || '>' || (x->>'final')::numeric from jsonb_array_elements(piece_growth(s1.id)) x where x->>'batch_id' = bat::text and x->>'cycle_no' = '2') = '2.10>2.90'
     and (piece_growth(s1.id)->-1->>'cycle_no') = '2'
  then passed := passed + 1; else failed := failed || ('T6 n=' || jsonb_array_length(piece_growth(s1.id)) || ' ' || (select string_agg((x->>'cycle_no') || ':' || coalesce(x->>'start','-') || '>' || coalesce(x->>'final','-'), ',') from jsonb_array_elements(piece_growth(s1.id)) x)); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

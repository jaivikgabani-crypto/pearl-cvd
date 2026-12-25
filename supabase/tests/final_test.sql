-- Final cycle → finished pieces → final details → issue to owner (owner 05-12-2026). Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE05'); m2 uuid := (select id from machines where code = 'PE06');
  tpl uuid := (select id from checklist_templates where name = 'Machine Cleaning' and active order by site_id nulls last limit 1);
  run1 uuid := gen_random_uuid(); run2 uuid := gen_random_uuid();
  s1 seeds; s2 seeds; s3 seeds; k1 uuid; k2 uuid; k3 uuid; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  reason uuid := (select id from closure_reasons where active limit 1);
  r jsonb; box jsonb; c2 uuid; c3 uuid; iss uuid := gen_random_uuid(); fb jsonb; col uuid := (select id from colors where code = 'WHITE'); sl jsonb; t0 timestamptz := now() - interval '80 hours';
  passed int := 0; failed text[] := '{}';
  photo jsonb := '[{"id":"00000000-0000-4000-8000-0000000000d1","path":"x"}]'::jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST final phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Final', 'admin', masma) returning id into op;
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
           'free_machine', true, 'is_final', true, 'result', 'pieces', 'pieces_weight', 4.6,
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 2.05, 'weight', 1.85), jsonb_build_object('cell_no', 2, 'final', 1.35, 'weight', 1.20), jsonb_build_object('cell_no', 3, 'final', 2.30, 'weight', 1.55))))))->0;
  -- (owner 05-12-2026) each seed became a new block when the cycle ended as separate pieces: the cells now hold blocks
  k1 := (select block_id from batch_cells where batch_id = bat and cell_no = 1); k2 := (select block_id from batch_cells where batch_id = bat and cell_no = 2);
  k3 := (select block_id from batch_cells where batch_id = bat and cell_no = 3);
  -- T1 the final cycle ended as separate pieces: the pieces (now blocks) are finished (not back to stock)
  if r->>'status' = 'applied' and (select count(*) from blocks where id in (k1, k2, k3) and status = 'finished') = 3 and (select status from batches where id = bat) = 'completed'
  then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;
  -- T2 the Final board shows the batch with its 3 pieces
  fb := (select x from jsonb_array_elements(final_board()->'batches') x where x->>'batch_id' = bat::text);
  if jsonb_array_length(fb->'pieces') = 3 and fb->'pieces'->0->>'status' = 'finished' then passed := passed + 1; else failed := failed || ('T2 ' || coalesce(fb::text, 'missing')); end if;
  -- T3 a piece cannot be issued before its final details are recorded
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.issue', 'person_session_id', s_op, 'device_time', t0 + interval '31 hours',
         'payload', jsonb_build_object('issue_id', gen_random_uuid(), 'owner_name', 'TEST Owner Final', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1))))))->0;
  if r->>'status' <> 'applied' and r::text like '%FINAL_DETAILS_MISSING%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;
  -- T4 final details for pieces 1 and 2
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'final.details', 'person_session_id', s_op, 'device_time', t0 + interval '32 hours',
         'payload', jsonb_build_object('batch_id', bat, 'rows', jsonb_build_array(
            jsonb_build_object('cell_no', 1, 'weight', 1.85, 'length', 10.1, 'width', 9.6, 'height', 2.05, 'color_id', col, 'grade', 'A', 'note', 'clean'),
            jsonb_build_object('cell_no', 2, 'weight', 1.20, 'length', 10.0, 'width', 9.5, 'height', 1.35))))))->0;
  if r->>'status' = 'applied' and (select weight || ' ' || height || ' ' || grade from blocks where id = k1) = '1.8500 2.05 A' and (select final_at from blocks where id = k2) is not null
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text || ' ' || (select weight || ' ' || height || ' ' || coalesce(grade,'-') from blocks where id = k1)); end if;
  -- T5 issue pieces 1 and 2 to a new owner: numbered slip, pieces issued, totals
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.issue', 'person_session_id', s_op, 'device_time', t0 + interval '33 hours',
         'payload', jsonb_build_object('issue_id', iss, 'owner_name', 'TEST Owner Final', 'received_by', 'Mr Test', 'pieces', jsonb_build_array(
            jsonb_build_object('piece_type', 'block', 'piece_id', k1), jsonb_build_object('piece_type', 'block', 'piece_id', k2))))))->0;
  if r->>'status' = 'applied' and (select count(*) from blocks where id in (k1, k2) and status = 'issued') = 2
     and (select total_pieces || ' ' || total_weight from owner_issues where id = iss) = '2 3.0500' and (select issue_no from owner_issues where id = iss) like 'OI/%'
     and exists (select 1 from piece_events where piece_id = k1 and event_type = 'issued_to_owner')
  then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;
  -- T6 the same issue sent again (phone retry) does nothing more; an issued piece cannot be issued again
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.issue', 'person_session_id', s_op, 'device_time', t0 + interval '33 hours',
         'payload', jsonb_build_object('issue_id', iss, 'owner_name', 'TEST Owner Final', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1))))))->0;
  if r->>'status' = 'applied' and (select count(*) from owner_issue_pieces where issue_id = iss) = 2 and (select count(*) from parties where name = 'TEST Owner Final') = 1 then
    r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.issue', 'person_session_id', s_op, 'device_time', t0 + interval '34 hours',
           'payload', jsonb_build_object('issue_id', gen_random_uuid(), 'owner_name', 'TEST Owner Final', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1))))))->0;
    if r->>'status' <> 'applied' and r::text like '%PIECE_NOT_READY%' then passed := passed + 1; else failed := failed || ('T6b ' || r::text); end if;
  else failed := failed || ('T6 ' || r::text); end if;
  -- T7 the slip: owner, receiver, both pieces with details and their batch
  sl := owner_issue_slip(iss);
  if sl->'owner'->>'name' = 'TEST Owner Final' and sl->>'received_by' = 'Mr Test' and jsonb_array_length(sl->'pieces') = 2
     and (select x->>'color' || ' ' || (x->>'cell_no') || ' ' || (x->>'cycles') from jsonb_array_elements(sl->'pieces') x where x->>'piece_id' = k1::text) = 'WHITE 1 1'
  then passed := passed + 1; else failed := failed || ('T7 ' || coalesce(sl::text, 'null')); end if;

  -- T8 cancel needs a reason; with one the slip is CANCELLED and the pieces are ready to issue again
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.cancel', 'person_session_id', s_op, 'device_time', t0 + interval '35 hours',
         'payload', jsonb_build_object('issue_id', iss))))->0;
  if r->>'status' <> 'applied' and r::text like '%CANCEL_REASON_REQUIRED%' then
    r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.cancel', 'person_session_id', s_op, 'device_time', t0 + interval '35 hours',
           'payload', jsonb_build_object('issue_id', iss, 'reason', 'wrong owner'))))->0;
    if r->>'status' = 'applied' and (select count(*) from blocks where id in (k1, k2) and status = 'finished') = 2
       and owner_issue_slip(iss)->>'status' = 'cancelled' and owner_issue_slip(iss)->>'cancel_reason' = 'wrong owner'
       and exists (select 1 from piece_events where piece_id = k1 and event_type = 'issue_cancelled')
    then passed := passed + 1; else failed := failed || ('T8b ' || r::text); end if;
  else failed := failed || ('T8 ' || r::text); end if;
  -- T9 the pieces can be issued again (to another owner)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'owner.issue', 'person_session_id', s_op, 'device_time', t0 + interval '36 hours',
         'payload', jsonb_build_object('issue_id', gen_random_uuid(), 'owner_name', 'TEST Owner Final 2', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1))))))->0;
  if r->>'status' = 'applied' and (select status from blocks where id = k1) = 'issued' then passed := passed + 1; else failed := failed || ('T9 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

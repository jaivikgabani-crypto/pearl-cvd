-- 0214: a piece that is already in the run, added again, is a no-op success in batch.pieces and batch.next; cycle N+1 then starts
-- with the same pieces, all of them counted, cycle 1 kept. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid(); m1 uuid := (select id from machines where code = 'PE04');
  rid uuid := gen_random_uuid(); mo uuid; sd uuid[] := '{}'; x uuid; i int; v int; b1 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); n1 uuid := gen_random_uuid();
  r jsonb; hts jsonb; adds jsonb; ev int; w numeric; rs uuid := (select id from closure_reasons where active order by name limit 1);
  ph jsonb := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST rerun phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '400 hours', now() + interval '1 hour');
  for i in 1..4 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/RR/' || i, '1999965' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30, 'available') returning id into x; sd := sd || x; end loop;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TRR-1', (select t.id from moly_types t where t.diameter = 80 and t.deleted_at is null order by t.code limit 1), masma, 'available') returning id into mo;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) select rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed';
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);

  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b1, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[2,2],"size":10}'::jsonb, 'moly_ids', jsonb_build_array(mo), 'total_weight', 4, 'photos', ph, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 1 + (k - 1) / 2, 'col', 1 + (k - 1) % 2, 'x', ((k - 1) % 2) * 10.5, 'y', ((k - 1) / 2) * 10.5, 'piece_type', 'seed', 'piece_id', sd[k])) from generate_series(1, 4) k)), now() - interval '120 hours');
  if r->>'status' <> 'applied' then raise exception 'load: %', r; end if;
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'run_no', 'PE04/RR01',
    'moly_ids', jsonb_build_array(mo), 'recipe_id', (select id from recipes order by name limit 1), 'run_id', rid), now() - interval '100 hours');
  if r->>'status' <> 'applied' then raise exception 'start: %', r; end if;

  -- A1 while cycle 1 grows: adding a piece of the run again succeeds and changes nothing
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'add', 'batch_id', b1, 'piece_type', 'seed', 'piece_id', sd[1], 'row', 1, 'col', 1));
  if r->>'status' = 'applied' and (r#>>'{result,already}')::boolean and (r#>>'{result,pieces}')::int = 4 then passed := passed + 1; else failed := failed || ('A1 ' || r::text); end if;

  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'end_at', now() - interval '60 hours', 'reason_id', rs, 'result', 'pieces', 'free_machine', true,
    'layout_version', (select layout_version from batches where id = b1), 'photos', ph, 'heights', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 2.0, 'weight', 1.5)) from batch_cells where batch_id = b1)), now() - interval '60 hours');
  if r->>'status' <> 'applied' then raise exception 'end: %', r; end if;
  select array_agg(coalesce(seed_id, block_id) order by cell_no) into sd from batch_cells where batch_id = b1;   -- grown: they are blocks now

  -- A2 between cycles, a stale layout number and a taken place: still a no-op success, no event, no second cell
  ev := (select count(*) from piece_events where piece_id = any(sd));
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'add', 'batch_id', b1, 'piece_type', 'block', 'piece_id', sd[2], 'row', 1, 'col', 1, 'layout_version', -1));
  if r->>'status' = 'applied' and (r#>>'{result,already}')::boolean and (select count(*) from batch_cells where batch_id = b1) = 4 and (select count(*) from piece_events where piece_id = any(sd)) = ev then passed := passed + 1; else failed := failed || ('A2 ' || r::text); end if;

  -- N1 next cycle with every piece of the run also listed under "add": saved, nothing taken out or doubled, the typed weight kept
  v := (select layout_version from batches where id = b1);
  hts := (select jsonb_object_agg(coalesce(seed_id, block_id)::text, 2.01) from batch_cells where batch_id = b1);
  adds := (select jsonb_agg(jsonb_build_object('piece_type', piece_type, 'piece_id', coalesce(seed_id, block_id))) from batch_cells where batch_id = b1);
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n1, 'batch_id', b1, 'layout_version', v, 'total_weight', 6.1, 'photos', ph, 'heights', hts, 'hold', '[]'::jsonb, 'add', adds, 'holder_size', 80));
  select total_weight into w from batch_continuations where id = n1;
  if r->>'status' = 'applied' and (r#>>'{result,pieces}')::int = 4 and (r#>>'{result,added}')::int = 0 and (r#>>'{result,cycle}')::int = 2 then passed := passed + 1; else failed := failed || ('N1 ' || r::text); end if;
  if w = 6.1 and (select count(*) from batch_cells where batch_id = b1) = 4 and (select count(*) from batch_cells where batch_id = b1 and held_at_cycle is null and released_at is null) = 4
     and (select total_pieces from batches where id = b1) = 4 and (select count(*) from piece_events where piece_id = any(sd) and event_type = 'held') = 0 then passed := passed + 1; else failed := failed || ('N2 weight ' || coalesce(w::text, '-')); end if;

  -- S1 cycle 2 starts on the same pieces; cycle 1 and its heights stay
  update checklist_runs set status = 'completed' where id = rid;
  rid := gen_random_uuid();
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) select rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '2 hours', now() - interval '1 hour', 'completed';
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = m1;
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now(), 'photos', ph, 'run_no', 'PE04/RR02',
    'moly_ids', jsonb_build_array(mo), 'recipe_id', (select id from recipes order by name limit 1), 'run_id', rid));
  if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('S1 ' || r::text); end if;
  if (select count(*) from cycles where batch_id = b1 and deleted_at is null) = 2 and (select status from cycles where id = c1) = 'completed'
     and (select count(*) from cycle_cell_heights where cycle_id = c1) = 4 and (select count(*) from batch_cells where batch_id = b1 and held_at_cycle is null and deleted_at is null) = 4 then passed := passed + 1; else failed := failed || 'S2'; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

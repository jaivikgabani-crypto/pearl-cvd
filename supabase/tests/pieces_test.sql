-- Separate pieces (owner 04-12-2026): a batch is made without a machine, started on any cleaned machine,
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
  insert into people(name, role, home_site_id) values ('TEST Op', 'admin', masma) returning id into op;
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

  -- make + start on PE05
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id))))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'batch_id', bat, 'start_at', t0, 'photos', photo))))->0;

  -- T1 short cycle ends as separate pieces: no chocolate weight needed, no chocolate made, heights + weights per piece kept
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '30 hours',
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', t0 + interval '30 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000b2","path":"y"}]'::jsonb,
           'free_machine', true, 'is_final', false, 'result', 'pieces',
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 2.10, 'weight', 1.5), jsonb_build_object('cell_no', 2, 'final', 2.20, 'weight', 1.6))))))->0;
  if r->>'status' = 'applied' and (select output_type from cycles where id = cyc) = 'pieces' and (select output_chocolate_id from cycles where id = cyc) is null
     and not exists (select 1 from chocolates where origin_cycle_id = cyc) and (select output_weight from cycles where id = cyc) = 3.1
     and (select final_weight from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc and bc.cell_no = 1) = 1.5
  then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;
  -- T1b (owner 05-12-2026) each seed became a new block B + n: seed attached, same colour, final height + weight; seed used; the cell points to the block
  if jsonb_array_length(r->'result'->'new_blocks') = 2
     and exists (select 1 from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = bat and bc.cell_no = 1 and bc.piece_type = 'block' and bc.seed_id is null
                  and k.block_no ~ '^B[1-9]\d*$' and k.short_code = k.block_no and k.barcode like '3%' and k.seed_id = s1.id and not k.seed_separated
                  and k.height = 2.10 and k.weight = 1.5 and k.color_id is not distinct from s1.color_id and k.block_no = r->'result'->'new_blocks'->0->>'block_no')
     and (select status from seeds where id = s1.id) = 'consumed'
     and exists (select 1 from piece_events where piece_id = s1.id and event_type = 'grown_into_block' and note like 'Grown into block B%')
  then passed := passed + 1; else failed := failed || ('T1b ' || r::text); end if;

  -- T2 the batch waits; the board says the last cycle gave separate pieces
  snap := floor_snapshot();
  if exists (select 1 from jsonb_array_elements(snap->'batches') x where x->>'id' = bat::text and x->'last_cycle'->>'output' = 'pieces' and x->'last_cycle'->'chocolate' = 'null'::jsonb)
  then passed := passed + 1; else failed := failed || 'T2 not waiting as pieces'::text; end if;

  -- T3 next cycle on PE06: the same pieces go in (input batch, no chocolate), start heights = the pieces' final heights, weight entering = 3.1
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', t0 + interval '35 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', m2, 'batch_id', bat, 'start_at', t0 + interval '35 hours', 'photos', photo))))->0;
  if r->>'status' = 'applied' and (select input_type from cycles where id = cyc2) = 'batch' and (select cycle_no from cycles where id = cyc2) = 2
     and (select h.start_height from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc2 and bc.cell_no = 2) = 2.20
  then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 final cycle as separate pieces: the pieces are finished (ready for final details and issue to owner, owner 05-12-2026) with their grown height; batch completed
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0 + interval '48 hours',
         'payload', jsonb_build_object('cycle_id', cyc2, 'end_at', t0 + interval '48 hours', 'reason_id', reason, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000b3","path":"z"}]'::jsonb,
           'free_machine', true, 'is_final', true, 'result', 'pieces', 'pieces_weight', 4.0,
           'heights', jsonb_build_array(jsonb_build_object('cell_no', 1, 'final', 3.00), jsonb_build_object('cell_no', 2, 'final', 3.10))))))->0;
  if r->>'status' = 'applied' and (select weight_entering from cycles where id = cyc2) = 3.1 and (select status from batches where id = bat) = 'completed'
     and (select k.status || ' ' || k.height from blocks k join batch_cells bc on bc.block_id = k.id where bc.batch_id = bat and bc.cell_no = 1) = 'finished 3.00'
     and r->'result'->'new_blocks' = '[]'::jsonb   -- already blocks since cycle 1: they keep their number
  then passed := passed + 1; else failed := failed || ('T4 ' || replace(r::text, '"', '') || ' went ' || coalesce((select weight_entering::text from cycles where id = cyc2), '-') || ' batch ' || (select status from batches where id = bat) || ' block ' || (select k.status || ' ' || coalesce(k.height::text, '-') from blocks k join batch_cells bc on bc.block_id = k.id where bc.batch_id = bat and bc.cell_no = 1)); end if;

  -- T5 a chocolate end still needs the chocolate weight
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', t0,
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'end_at', t0, 'reason_id', reason, 'photos', photo))))->0;
  if r->>'status' <> 'applied' then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

-- Full machine cycle through sync_push (the same path phones use), plus the rules that must reject bad entries.
-- Aborts at the end so nothing is left behind; the message carries "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; s_op uuid := gen_random_uuid();
  mach uuid := (select id from machines where code = 'PE05');
  s1 seeds; s2 seeds; s3 seeds; s4 seeds; moly uuid;
  run uuid := gen_random_uuid(); bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  r jsonb; c cycles; ms machine_state; n int; t0 timestamptz := now() - interval '211 hours';
  passed int := 0; failed text[] := '{}';
  item jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST floor phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '300 hours', now() + interval '1 hour');
  select * into s1 from seeds where status = 'available' and site_id = masma and width is not null order by seed_no limit 1;
  select * into s2 from seeds where status = 'available' and site_id = masma and width is not null and id <> s1.id order by seed_no limit 1;
  select * into s3 from seeds where status = 'available' and site_id = masma and width is not null and id not in (s1.id, s2.id) order by seed_no limit 1;
  select * into s4 from seeds where status = 'available' and site_id = masma and width is not null and id not in (s1.id, s2.id, s3.id) order by seed_no limit 1;
  update seeds set height = 1.0 where id in (s1.id, s2.id, s3.id); update seeds set height = 0.9 where id = s4.id;   -- a start height comes from the piece itself (owner 16-12-2026): a typed one is ignored
  select mo.id into moly from molies mo join moly_types mt on mt.id = mo.moly_type_id where mo.status = 'available' and mo.site_id = masma and mt.diameter = 80 limit 1;
  update machine_state set state = 'prep_needed', batch_id = null, cycle_id = null, checklist_run_id = null where machine_id = mach;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- helper inline: push one item and return the result object
  -- T1 starting a cycle before cleaning is rejected
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', mach, 'start_at', now(), 'photos', '[{"id":"00000000-0000-4000-8000-000000000001","path":"x"}]'::jsonb))))->0;
  if r->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;

  -- T2 an action without a person session is rejected
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'checklist.start', 'device_time', now(),
         'payload', jsonb_build_object('run_id', run, 'machine_id', mach))))->0;
  if r->>'error' like 'NO_VALID_PERSON_SESSION%' then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 checklist: start + 8 PIN-signed steps → machine available
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'checklist.start', 'person_session_id', s_op, 'device_time', t0 - interval '2 hours',
         'payload', jsonb_build_object('run_id', run, 'machine_id', mach))));
  for i in 1..8 loop
    r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'checklist.step', 'person_session_id', s_op,
           'device_time', t0 - interval '2 hours' + (i || ' minutes')::interval,
           'payload', jsonb_build_object('run_id', run, 'step_no', i, 'done_by', case when i = 8 then sup else op end, 'remark', 'ok', 'value', case when i = 7 then 2.5 end))));
  end loop;
  select * into ms from machine_state where machine_id = mach;
  if ms.state = 'available' then passed := passed + 1; else failed := failed || ('T3 state ' || ms.state || ' ' || r::text); end if;

  -- T4 batch with a gap in cell numbers is rejected
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', mach, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 3, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id))))))->0;
  if r->>'error' like 'CELLS_MUST_BE_NUMBERED%' then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;

  -- T5 a row the grid does not have is rejected (0165: a corner over the round holder is no longer an error)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', mach, 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 9, 'col', 1, 'piece_type', 'seed', 'piece_id', s1.id))))))->0;
  if r->>'error' like 'CELL_OUTSIDE_GRID%' then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;

  -- T6 good batch: 3 seeds + 1 moly → loaded, simple batch number P + n in the app's range (P1002…, owner 05-12-2026)
  item := jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', t0 - interval '1 hour',
         'payload', jsonb_build_object('batch_id', bat, 'machine_id', mach, 'seed_size', 10, 'holder_size', 80, 'deposition_area_pct', 80, 'layout_diagonal_mm', 65,
           'moly_ids', jsonb_build_array(moly), 'moly_stacking_text', '80*4(F)', 'seed_make', 'MSV', 'separation', 'side_dlc', 'treatment_time', '11:04+11:04',
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id),
                                      jsonb_build_object('cell_no', 2, 'row', 4, 'col', 5, 'piece_type', 'seed', 'piece_id', s2.id),
                                      jsonb_build_object('cell_no', 3, 'row', 5, 'col', 4, 'piece_type', 'seed', 'piece_id', s3.id))));
  r := sync_push(jsonb_build_array(item))->0;
  select * into ms from machine_state where machine_id = mach;
  if r->>'status' = 'applied' and ms.state = 'loaded' and (r->'result'->>'batch_no') ~ '^P[1-9]\d{3,}$'
     and (select status from seeds where id = s1.id) = 'in_batch' and (select status from molies where id = moly) = 'in_use'
  then passed := passed + 1; else failed := failed || ('T6 ' || r::text || ' state ' || ms.state); end if;

  -- T7 replaying the same queued item changes nothing (idempotent)
  r := sync_push(jsonb_build_array(item))->0;
  select count(*) into n from batch_cells where batch_id = bat;
  if (r->>'replay')::boolean and n = 3 then passed := passed + 1; else failed := failed || format('T7 replay n=%s %s', n, r); end if;

  -- T8 the same seed cannot go into another batch
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'batch.load', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', (select id from machines where code='PE06'), 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 4, 'piece_type', 'seed', 'piece_id', s1.id))))))->0;
  if r->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T8 ' || r::text); end if;

  -- T9 start without a plotting photo is rejected
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', mach, 'start_at', t0, 'photos', '[]'::jsonb))))->0;
  if r->>'error' like 'PLOTTING_PHOTO_REQUIRED%' then passed := passed + 1; else failed := failed || ('T9 ' || r::text); end if;

  -- T10 start entered 209 h late → operational, late reason defaults to "Entered late"; typed start heights are ignored, the seeds' own 1.00 count
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', cyc, 'machine_id', mach, 'start_at', t0, 'run_no', 'PE05/DEC91-26', 'microscope_by', sup,
           'start_heights', '[{"cell_no":1,"start":1.7},{"cell_no":2,"start":1.7},{"cell_no":3,"start":1.7}]'::jsonb,
           'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'MASMA/test/plot.jpg', 'taken_at', t0))))))->0;
  select * into ms from machine_state where machine_id = mach;
  select * into c from cycles where id = cyc;
  if ms.state = 'operational' and c.late_start_reason = 'Entered late' and c.cycle_no = 1 and c.input_type = 'batch' then passed := passed + 1;
  else failed := failed || ('T10 ' || r::text); end if;

  -- T11 reading attaches to the running cycle
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'reading.add', 'person_session_id', s_op, 'device_time', now() - interval '1 hour',
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', mach, 'record_type', 'hourly', 'power', 5.2, 'm_torr', 180, 'h2', 500, 'ch4', 40))));
  if (select count(*) from readings where cycle_id = cyc) = 1 then passed := passed + 1; else failed := failed || ('T11 ' || r::text); end if;

  -- T12 ending without result photo is rejected
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', now(), 'reason_id', (select id from closure_reasons where name='Duration Completed'),
           'chocolate', '{"weight": 31.25}'::jsonb, 'photos', '[]'::jsonb))))->0;
  if r->>'error' like 'RESULT_PHOTO_REQUIRED%' then passed := passed + 1; else failed := failed || ('T12 ' || r::text); end if;

  -- T13 end cycle: metrics match Kodllin formulas (net 1.60 mm / 209.55 h → 7.64 µm/h), chocolate CH_ created, machine back to prep_needed
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.end', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', cyc, 'end_at', t0 + interval '209.55 hours', 'reason_id', (select id from closure_reasons where name='Duration Completed'),
           'heights', '[{"cell_no":1,"final":2.5},{"cell_no":2,"final":2.7},{"cell_no":3,"final":2.6}]'::jsonb,
           'chocolate', jsonb_build_object('weight', 31.25, 'length', 40, 'width', 40, 'height', 2.6), 'is_final', false, 'post_leak_rate', 3.1,
           'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'MASMA/test/result.jpg'))))))->0;
  select * into c from cycles where id = cyc; select * into ms from machine_state where machine_id = mach;
  if c.status = 'completed' and c.run_hours = 209.55 and c.net_height = 1.60 and c.avg_growth_rate = 7.64
     and c.max_growth_rate = 8.11 and c.min_growth_rate = 7.16
     and c.mkb_pct = round(1.6 * 100 / greatest(s1.width, s2.width, s3.width), 2)
     and c.net_weight = 31.25 - (coalesce(s1.weight,0) + coalesce(s2.weight,0) + coalesce(s3.weight,0))
     and ms.state = 'prep_needed' and ms.batch_id = bat and (r->'result'->>'chocolate_no') like 'CH_%'
  then passed := passed + 1;
  else failed := failed || format('T13 %s hours=%s net=%s rate=%s max=%s min=%s mkb=%s state=%s', r, c.run_hours, c.net_height, c.avg_growth_rate, c.max_growth_rate, c.min_growth_rate, c.mkb_pct, ms.state); end if;

  -- T13b genealogy ledger: seed 'loaded' into this batch; chocolate 'grown' from this cycle
  if exists (select 1 from piece_events where piece_id = s1.id and event_type = 'loaded' and batch_id = bat and person_id = op)
     and exists (select 1 from piece_events e join chocolates ch on ch.id = e.piece_id where ch.batch_id = bat and e.event_type = 'grown' and e.cycle_id = cyc)
  then passed := passed + 1; else failed := failed || 'T13b ledger events missing'::text; end if;

  -- T14 next cycle (chocolate input) needs a new cleaning checklist first
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('cycle_id', cyc2, 'machine_id', mach, 'start_at', now(), 'photos', '[{"id":"00000000-0000-4000-8000-000000000002","path":"x"}]'::jsonb))))->0;
  if r->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T14 ' || r::text); end if;

  -- T15 after a fresh checklist, cycle 2 starts with the chocolate as input and previous final heights as start heights
  run := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'checklist.start', 'person_session_id', s_op, 'device_time', now() - interval '30 minutes',
         'payload', jsonb_build_object('run_id', run, 'machine_id', mach))));
  for i in 1..8 loop
    r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'checklist.step', 'person_session_id', s_op, 'device_time', now() - interval '20 minutes',
           'payload', jsonb_build_object('run_id', run, 'step_no', i, 'done_by', op))));
  end loop;
  item := jsonb_build_object('cycle_id', cyc2, 'machine_id', mach, 'start_at', now() - interval '5 minutes',
           'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'MASMA/test/plot2.jpg')));
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', item || jsonb_build_object('add', jsonb_build_array(jsonb_build_object('row', 5, 'col', 5, 'piece_type', 'seed', 'piece_id', s4.id, 'start', 0.9))))))->0;
  if r->>'error' like 'ADD_ONLY_IN_MAKE_A_BATCH%' and (select status from seeds where id = s4.id) = 'available' then passed := passed + 1; else failed := failed || ('T15a ' || r::text); end if;   -- pieces are added in Make a batch only
  -- T15b hold pcs at a re-growth: only when the pieces are separate, not while they are joined in one chocolate
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(),
         'payload', item || jsonb_build_object('hold', '[{"cell_no": 2, "reason": "Defect"}]'::jsonb))))->0;
  if r->>'error' like 'HOLD_NEEDS_SEPARATE_PIECES%' and (select held_at_cycle from batch_cells where batch_id = bat and cell_no = 2) is null and not exists (select 1 from cycles where id = cyc2) then passed := passed + 1; else failed := failed || ('T15b ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'cycle.start', 'person_session_id', s_op, 'device_time', now(), 'payload', item)))->0;
  select * into c from cycles where id = cyc2;
  if c.cycle_no = 2 and c.input_type = 'chocolate' and c.input_chocolate_id is not null and c.late_start_reason is null
     and (select avg(h.start_height) from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc2 and bc.added_at_cycle = 1) = 2.60   -- each cell starts at its last final (2.5, 2.7, 2.6)
     and (select status from chocolates where id = c.input_chocolate_id) = 'in_machine'
     and exists (select 1 from piece_events where piece_id = c.input_chocolate_id and event_type = 'loaded')
  then passed := passed + 1; else failed := failed || format('T15 no=%s it=%s ic=%s late=%s avg=%s st=%s ev=%s', c.cycle_no, c.input_type, c.input_chocolate_id is not null, c.late_start_reason, (select avg(h.start_height) from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = cyc2 and bc.added_at_cycle = 1), (select status from chocolates where id = c.input_chocolate_id), exists (select 1 from piece_events where piece_id = c.input_chocolate_id and event_type = 'loaded')); end if;

  -- T16 state log recorded every change with the person
  select count(*) into n from machine_state_log where machine_id = mach and at >= t0 - interval '3 hours' and person_id is not null;
  if n >= 6 then passed := passed + 1; else failed := failed || format('T16 log rows=%s', n); end if;

  -- T17 floor_snapshot shows the running cycle and the batch cells
  r := floor_snapshot();
  select value into item from jsonb_array_elements(r->'machines') where value->>'code' = 'PE05';
  if item->>'state' = 'operational' and (item->'cycle'->>'cycle_no')::int = 2 and jsonb_array_length(item->'batch'->'cells') = 3 then passed := passed + 1;
  else failed := failed || ('T17 ' || left(item::text, 300)); end if;
  reset role;

  -- T-main sheet: seed make, Side DLC, treatment time on the batch; microscope by + post leak rate on the cycle; pre leak rate value on checklist step 7 (first checklist)
  if (select seed_make = 'MSV' and separation = 'side_dlc' and treatment_time = '11:04+11:04' from batches where id = bat)
     and (select microscope_by = sup and microscope_by_name is not null and post_leak_rate = 3.1 from cycles where id = cyc)
     and exists (select 1 from checklist_run_steps s join checklist_runs cr on cr.id = s.run_id where cr.machine_id = mach and s.step_no = 7 and s.value = 2.5)
  then passed := passed + 1; else failed := failed || 'T-main sheet fields'::text; end if;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

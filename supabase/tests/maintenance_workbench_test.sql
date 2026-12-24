-- 0168: maintenance work log, where a part came from (a running machine may give one), daily report. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); t timestamptz := now();
  a uuid := (select id from machines where code = 'PE08'); d uuid := (select id from machines where code = 'PE09'); e uuid := (select id from machines where code = 'PE10'); mt uuid := gen_random_uuid(); ok int := 0; failed text[] := '{}'; r jsonb; b jsonb; x text; n int;
  l1 uuid := gen_random_uuid(); l2 uuid := gen_random_uuid(); p_a uuid; p_d uuid; p_e uuid; sp uuid; g uuid; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST maintenance phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t - interval '40 hours', t + interval '1 hour'), (s_own, own, dev, t - interval '40 hours', t + interval '1 hour');
  delete from machine_parts_log; update machine_maintenance set ended_at = t where ended_at is null; update machine_state set state = 'available', batch_id = null, cycle_id = null, down_reason = null where machine_id = a;
  update machine_state set state = 'operational' where machine_id in (d, e);
  update machine_parts set status = 'removed' where machine_id in (a, d, e) and lower(slot) = 'test pump';
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, serial, status, since) values (masma, a, 'Test pump', 'Mk', 'M1', 'TP-A', 'fitted', t) returning id into p_a;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, serial, status, since) values (masma, d, 'Test pump', 'Mk', 'M1', 'TP-D', 'fitted', t) returning id into p_d;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, serial, status, since) values (masma, e, 'Test pump', 'Mk', 'M2', 'TP-E', 'fitted', t) returning id into p_e;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, serial, status, since) values (masma, null, 'Test pump', 'Mk', 'M1', 'TP-S', 'spare', t) returning id into sp;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_op);

  -- A1 a machine that is not down takes no work log and no part
  r := pg_temp.push('maintenance.log', s_op, jsonb_build_object('machine_id', a, 'work', 'x'));
  b := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'spare', 'part_id', sp));
  if r::text ~ 'NOT_IN_MAINTENANCE' and b::text ~ 'NOT_IN_MAINTENANCE' then ok := ok + 1; else failed := failed || ('A1 ' || r::text || b::text); end if;
  -- A2 in maintenance: work, what it waits for and when it is ready show on the board and the machine
  r := pg_temp.push('maintenance.start', s_op, jsonb_build_object('maintenance_id', mt, 'machine_id', a, 'reason_code', 'vacuum', 'reason', 'pump noise'), t - interval '5 hours');
  r := pg_temp.push('maintenance.log', s_op, jsonb_build_object('id', l1, 'machine_id', a, 'work', 'Opened the pump', 'blocker', 'Waiting for part', 'expected_at', t + interval '8 hours',
    'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'MASMA/w.jpg', 'kind', 'work'))), t - interval '3 hours');
  b := maintenance_now(a);
  if r->>'status' = 'applied' and b->>'blocker' = 'Waiting for part' and (b->>'expected_at')::timestamptz = t + interval '8 hours' and b->'last'->>'work' = 'Opened the pump' and b->'last'->>'by' = 'TEST Op'
     and jsonb_array_length(maintenance_log_json((select l from maintenance_logs l where id = l1))->'photos') = 1 then ok := ok + 1; else failed := failed || ('A2 ' || r::text || b::text); end if;
  -- A3 an older word that arrives late does not overwrite; an empty blocker clears it; saying nothing is refused
  r := pg_temp.push('maintenance.log', s_op, jsonb_build_object('machine_id', a, 'work', 'Called the vendor', 'blocker', 'Waiting for vendor'), t - interval '4 hours'); x := maintenance_now(a)->>'blocker';
  r := pg_temp.push('maintenance.log', s_op, jsonb_build_object('id', l2, 'machine_id', a, 'blocker', ''), t - interval '1 hour'); b := maintenance_now(a);
  if x = 'Waiting for part' and b->>'blocker' is null and b->>'expected_at' is not null and pg_temp.push('maintenance.log', s_op, jsonb_build_object('machine_id', a))::text ~ 'NOTHING_TO_SAVE'
     and pg_temp.push('maintenance.log', s_op, jsonb_build_object('id', l2, 'machine_id', a, 'work', 'twice'))->>'status' = 'applied' and (select work from maintenance_logs where id = l2) is null then ok := ok + 1; else failed := failed || ('A3 ' || x || b::text); end if;
  -- B1 a part from a RUNNING machine: fitted here, gone there, both histories say so, the giver is short of one
  g := gen_random_uuid();
  r := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', g, 'machine_id', a, 'part_name', 'Test pump', 'source', 'machine', 'donor_machine_id', d, 'part_id', p_d, 'old_part_id', p_a, 'old_to', 'spare'), t - interval '20 minutes');
  if r->>'status' = 'applied' and (select machine_id = a and status = 'fitted' and note like '%Moved from PE09 to PE08%' from machine_parts where id = p_d) and (select machine_id is null and status = 'spare' from machine_parts where id = p_a)
     and (select count(*) from machine_parts_log where kind = 'taken' and machine_id = d and other_machine_id = a and old_serial = 'TP-D') = 1 and (select state from machine_state where machine_id = d) = 'operational'
     and exists (select 1 from jsonb_array_elements(parts_missing()) z where z->>'machine' = 'PE09' and z->>'to' = 'PE08' and z->>'slot' = 'Test pump')
     and (select source = 'machine' and other_machine_id = d and old_serial = 'TP-A' and new_serial = 'TP-D' and old_to = 'spare' from machine_parts_log where id = g) then ok := ok + 1; else failed := failed || ('B1 ' || r::text); end if;
  -- B2 the same save twice changes nothing
  r := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', g, 'machine_id', a, 'part_name', 'Test pump', 'source', 'machine', 'donor_machine_id', d, 'part_id', p_d, 'old_part_id', p_a));
  if r->>'status' = 'applied' and (select count(*) from machine_parts_log) = 2 then ok := ok + 1; else failed := failed || ('B2 ' || r::text); end if;
  -- B3 swap: the old part goes into the giver, nothing is missing there
  r := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'machine', 'donor_machine_id', e, 'part_id', p_e, 'old_part_id', p_d, 'old_to', 'donor'), t - interval '10 minutes');
  if r->>'status' = 'applied' and (select machine_id = a from machine_parts where id = p_e) and (select machine_id = e and status = 'fitted' from machine_parts where id = p_d)
     and not exists (select 1 from jsonb_array_elements(parts_missing()) z where z->>'machine' = 'PE10') then ok := ok + 1; else failed := failed || ('B3 ' || r::text); end if;
  -- B4 wrong sources are refused in plain words: fitted elsewhere, not on that machine, no machine named
  if pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'spare', 'part_id', p_d))::text ~ 'PART_ON_OTHER_MACHINE'
     and pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'machine', 'donor_machine_id', d, 'part_id', p_d))::text ~ 'PART_NOT_THERE'
     and pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'machine', 'new_serial', 'NOBODY'))::text ~ 'DONOR_REQUIRED'
     and (select machine_id = a from machine_parts where id = p_e) then ok := ok + 1; else failed := failed || 'B4'::text; end if;
  -- B5 spare stock and a new purchase
  r := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test pump', 'source', 'spare', 'part_id', sp, 'old_part_id', p_e));
  b := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'part_name', 'Test gauge', 'source', 'new', 'new_serial', 'TG-9', 'make', 'Alicat', 'model', 'X9', 'rating', '0-15 psi', 'supplier', 'Shop', 'cost', 1200));
  if r->>'status' = 'applied' and b->>'status' = 'applied' and (select machine_id = a and status = 'fitted' from machine_parts where id = sp) and (select status = 'removed' from machine_parts where id = p_e)
     and (select manufacturer = 'Alicat' and model = 'X9' and rating = '0-15 psi' and note like 'New purchase from Shop%' from machine_parts where serial = 'TG-9') then ok := ok + 1; else failed := failed || ('B5 ' || r::text || b::text); end if;
  -- B6 a phone on the old version (serials only): still saved, the source is read from the register, the other machine follows
  r := pg_temp.push('maintenance.part', s_op, jsonb_build_object('id', gen_random_uuid(), 'machine_id', a, 'kind', 'replaced', 'part_name', 'Test pump', 'old_serial', 'TP-S', 'new_serial', 'tp-d'));
  if r->>'status' = 'applied' and (select machine_id = a from machine_parts where id = p_d) and exists (select 1 from jsonb_array_elements(parts_missing()) z where z->>'machine' = 'PE10' and z->>'to' = 'PE08') then ok := ok + 1; else failed := failed || ('B6 ' || r::text); end if;
  -- C1 the part's history names every stop
  select string_agg(z->>'what' || ':' || (z->>'machine') || ':' || coalesce(z->>'note', ''), ' | ') into x from jsonb_array_elements(part_history('TP-D')) z where z->>'machine' is not null;
  if x ~ 'Fitted:PE08:taken from PE09' and x ~ 'Fitted:PE08:taken from PE10' and x ~ 'now on PE10' then ok := ok + 1; else failed := failed || ('C1 ' || x); end if;
  -- C2 the day on paper (run just after midnight, the earlier entries are on yesterday's page)
  r := pg_temp.push('maintenance.end', s_op, jsonb_build_object('maintenance_id', mt, 'machine_id', a, 'note', 'Leak test ok')); b := maintenance_report(today);
  select z into r from jsonb_array_elements(b->'machines') z where z->>'code' = 'PE08' and z->>'mt_no' = (select mt_no from machine_maintenance where id = mt);
  if r->>'end_note' = 'Leak test ok' and (r->>'hours_all')::numeric = 5.0 and jsonb_array_length(b->'parts') + jsonb_array_length(maintenance_report(today - 1)->'parts') = 8 and r->>'blocker' is null then ok := ok + 1; else failed := failed || ('C2 ' || coalesce(r::text, 'none') || jsonb_array_length(b->'parts')); end if;
  -- C3 the owner reads the board and the report, but writes nothing
  perform pg_temp.ses(s_own); r := pg_temp.push('maintenance.log', s_own, jsonb_build_object('machine_id', a, 'work', 'x'));
  b := maintenance_board(30); select count(*) into n from jsonb_array_elements(b->'logs');
  if r->>'status' <> 'applied' and n >= 3 and b ? 'missing' and maintenance_report(today) ? 'out' then ok := ok + 1; else failed := failed || ('C3 ' || r::text); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;

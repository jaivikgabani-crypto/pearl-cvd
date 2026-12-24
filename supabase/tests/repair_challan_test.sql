-- 0169: repair challans with a machine and part per line, our own challan number, parts back one by one. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid(); t timestamptz := now(); ok int := 0; failed text[] := '{}'; r jsonb; b jsonb; j jsonb; n int;
  a uuid := (select id from machines where code = 'PE08'); d uuid := (select id from machines where code = 'PE09'); e uuid := (select id from machines where code = 'PE10'); p_a uuid; p_d uuid; p_e uuid; sp uuid; sit uuid;
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid(); r4 uuid := gen_random_uuid(); l1 text; l2 text; l3 text; l4 text; c0 int; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST repair phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t - interval '40 hours', t + interval '1 hour');
  update machine_maintenance set ended_at = t where ended_at is null; update machine_state set state = 'available', batch_id = null, cycle_id = null where machine_id in (a, d); update machine_state set state = 'operational' where machine_id = e;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, rating, serial, status, since) values (masma, a, 'Test MFC', 'Mk', 'M1', '100 SCCM', 'RT-A', 'fitted', t) returning id into p_a;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, rating, serial, status, since) values (masma, d, 'Test MFC', 'Mk', 'M2', '20 SCCM', 'RT-D', 'fitted', t) returning id into p_d;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, rating, serial, status, since) values (masma, e, 'Test MFC', 'Mk', 'M3', '10 SCCM', 'RT-E', 'fitted', t) returning id into p_e;
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, rating, serial, status, since) values (masma, null, 'Test gauge', 'Mk', 'G1', '1000 Torr', 'RT-S', 'spare', t) returning id into sp;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_op);
  r := pg_temp.push('maintenance.start', s_op, jsonb_build_object('machine_id', a, 'reason_code', 'gas'), t - interval '2 hours'); r := pg_temp.push('maintenance.start', s_op, jsonb_build_object('machine_id', d, 'reason_code', 'gas'), t - interval '2 hours');
  delete from repair_job_lines; delete from repair_jobs;

  -- A1 one challan, three lines from two machines and the shelf: number 147, model and range filled from the register, every part at repair
  r := pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', r1, 'party_name', 'TEST Service', 'expected_back', today + 5, 'lines', jsonb_build_array(
    jsonb_build_object('part_id', p_a, 'machine_id', a, 'part_name', 'Test MFC', 'problem', 'Flow issue', 'value', 5000), jsonb_build_object('part_id', p_d, 'machine_id', d, 'part_name', 'Test MFC', 'problem', 'Calibration'),
    jsonb_build_object('part_id', sp, 'part_name', 'Test gauge', 'qty', 1), jsonb_build_object('part_name', 'Test cable', 'qty', 3, 'machine_id', a))), t - interval '6 days');
  j := process_challan('repair', array[r1])->'jobs'->0;
  if r->'result'->>'challan_no' = '147' and j->>'challan_no' = '147' and j->'parts'->0->>'machine' = 'PE08' and j->'parts'->0->>'model' = 'M1' and j->'parts'->1->>'machine' = 'PE09' and j->'parts'->1->>'rating' = '20 SCCM' and j->'parts'->2->>'machine' is null
     and (j->'parts'->0->>'value')::numeric = 5000 and (select count(*) from machine_parts where id in (p_a, p_d, sp) and status = 'at_repair') = 3 and (select machine_id is null from repair_jobs where id = r1) then ok := ok + 1; else failed := failed || ('A1 ' || r::text || j::text); end if;
  -- A2 the number: a paper number typed in, then the next one follows it; a used or silly one is refused
  r := pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', r2, 'party_name', 'TEST Service', 'challan_no', 150, 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Loose hose'))));
  b := maintenance_board(30);
  if r->'result'->>'challan_no' = '150' and b->>'next_challan' = '151' and pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', gen_random_uuid(), 'party_name', 'X', 'challan_no', 147, 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Y'))))::text ~ 'CHALLAN_NO_TAKEN'
     and pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', gen_random_uuid(), 'party_name', 'X', 'challan_no', 1510, 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Y'))))::text ~ 'CHALLAN_NO_WRONG' then ok := ok + 1; else failed := failed || ('A2 ' || r::text); end if;
  -- A3 a part still fitted on a running machine stays; one that is out already may go; twice at repair is refused
  r := pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', r3, 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Old seal', 'machine_id', e, 'loose', true))));
  if pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', gen_random_uuid(), 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_id', p_e, 'machine_id', e, 'part_name', 'Test MFC'))))::text ~ 'NOT_IN_MAINTENANCE'
     and pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', gen_random_uuid(), 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Old seal', 'machine_id', e))))::text ~ 'NOT_IN_MAINTENANCE'
     and r->'result'->>'challan_no' = '151'
     and pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', gen_random_uuid(), 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_id', p_a, 'part_name', 'Test MFC'))))::text ~ 'ALREADY_AT_REPAIR'
     then ok := ok + 1; else failed := failed || 'A3'::text; end if;
  select max(id::text) filter (where line_no = 1), max(id::text) filter (where line_no = 2), max(id::text) filter (where line_no = 3), max(id::text) filter (where line_no = 4) into l1, l2, l3, l4 from repair_job_lines where repair_id = r1;
  -- B1 one part back onto its machine: fitted there with a new serial, in the machine's history, the challan stays open
  r := pg_temp.push('repair.back', s_op, jsonb_build_object('v', 2, 'repair_id', r1, 'lines', jsonb_build_object(l1, jsonb_build_object('to', 'machine', 'machine_id', a, 'back_serial', 'RT-A2', 'ok', true, 'cost', 800, 'note', 'New board'))));
  if r->'result'->>'left' = '3' and (select status from repair_jobs where id = r1) = 'out' and (select machine_id = a and status = 'fitted' and serial = 'RT-A2' from machine_parts where id = p_a)
     and (select count(*) from machine_parts_log where machine_id = a and source = 'repair' and new_serial = 'RT-A2') = 1 and (select back_cost = 800 and back_to = 'machine' and returned_by = op from repair_job_lines where id = l1::uuid) then ok := ok + 1; else failed := failed || ('B1 ' || r::text); end if;
  -- B2 the same save again changes nothing; no part ticked is refused; a machine that is not down gets nothing
  update machine_state set state = 'operational' where machine_id = d;
  if pg_temp.push('repair.back', s_op, jsonb_build_object('v', 2, 'repair_id', r1, 'lines', jsonb_build_object(l1, jsonb_build_object('to', 'scrap'))))::text ~ 'NO_PARTS' and (select status = 'fitted' from machine_parts where id = p_a)
     and pg_temp.push('repair.back', s_op, jsonb_build_object('v', 2, 'repair_id', r1, 'lines', jsonb_build_object(l2, jsonb_build_object('to', 'machine'))))::text ~ 'NOT_IN_MAINTENANCE' then ok := ok + 1; else failed := failed || 'B2'::text; end if;
  -- B3 to spare stock (marked repaired), out of use, and a loose part: then the challan is back, cost added up
  r := pg_temp.push('repair.back', s_op, jsonb_build_object('v', 2, 'repair_id', r1, 'note', 'all here', 'lines', jsonb_build_object(l2, jsonb_build_object('to', 'spare', 'cost', 200), l3, jsonb_build_object('to', 'scrap', 'ok', false), l4, jsonb_build_object('to', 'spare'))));
  if r->'result'->>'left' = '0' and (select status = 'back' and cost = 1000 and back_note = 'all here' from repair_jobs where id = r1) and (select status = 'spare' and machine_id is null and part_is_repaired(serial) from machine_parts where id = p_d)
     and (select status = 'removed' from machine_parts where id = sp) then ok := ok + 1; else failed := failed || ('B3 ' || r::text); end if;
  -- B4 fitted where another part sits: that one goes to spare stock
  insert into machine_parts(site_id, machine_id, slot, serial, status, since) values (masma, a, 'Test valve', 'RV-1', 'fitted', t) returning id into sit;
  r := pg_temp.push('repair.send', s_op, jsonb_build_object('v', 2, 'repair_id', r4, 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Test valve', 'serial', 'RV-9', 'machine_id', a))));
  r := pg_temp.push('repair.back', s_op, jsonb_build_object('v', 2, 'repair_id', r4, 'lines', jsonb_build_object((select id::text from repair_job_lines where repair_id = r4), jsonb_build_object('to', 'machine'))));
  if r->>'status' = 'applied' and (select status = 'spare' from machine_parts where id = sit) and (select count(*) = 1 from machine_parts where serial = 'RV-9' and machine_id = a and status = 'fitted') then ok := ok + 1; else failed := failed || ('B4 ' || r::text); end if;
  -- C1 history and the day report name the challan and every stop
  b := maintenance_report(today); select string_agg(z->>'what' || ':' || coalesce(z->>'machine', '-') || ':' || coalesce(z->>'note', ''), ' | ') into l1 from jsonb_array_elements(part_history('RT-A')) z;
  if l1 ~ 'Sent for repair:PE08:Challan 147' and l1 ~ 'Back from repair:PE08:Challan 147 · fitted on PE08 · Rs 800 · New board' and exists (select 1 from jsonb_array_elements(b->'repairs') z where z->>'what' = 'back' and z->>'challan_no' = '147' and jsonb_array_length(z->'lines') = 4)
     then ok := ok + 1; else failed := failed || ('C1 ' || l1); end if;
  -- C2 a phone on the old version: one machine, whole repair back
  r := pg_temp.push('repair.send', s_op, jsonb_build_object('repair_id', '00000000-0000-4000-8000-00000000c002', 'machine_id', a, 'party_name', 'X', 'lines', jsonb_build_array(jsonb_build_object('part_name', 'Test MFC', 'serial', 'rt-a2'))));
  b := pg_temp.push('repair.back', s_op, jsonb_build_object('repair_id', '00000000-0000-4000-8000-00000000c002', 'cost', 50, 'lines', '{}'::jsonb));
  if r->>'status' = 'applied' and (r->'result'->>'challan_no')::int > 151 and b->>'status' = 'applied' and (select status = 'back' and cost = 50 and machine_id = a from repair_jobs where id = '00000000-0000-4000-8000-00000000c002')
     and (select status = 'fitted' from machine_parts where id = p_a) and (select machine_id = a and machine_part_id = p_a and returned_at is not null from repair_job_lines where repair_id = '00000000-0000-4000-8000-00000000c002') then ok := ok + 1; else failed := failed || ('C2 ' || r::text || b::text); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;

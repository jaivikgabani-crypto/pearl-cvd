-- 0167: plans stay on until done, observations keep their ticks, the shift handover and "Got it". Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; op2 uuid; own uuid; s_op uuid := gen_random_uuid(); s_op2 uuid := gen_random_uuid(); s_own uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE04'); b1 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); ok int := 0; failed text[] := '{}'; r jsonb; h jsonb; r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); p1 uuid := gen_random_uuid(); x text; n int; t timestamptz := now();
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST handover phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Day', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Night', 'operator', masma) returning id into op2;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t - interval '40 hours', t + interval '1 hour'), (s_op2, op2, dev, t - interval '40 hours', t + interval '1 hour'), (s_own, own, dev, t - interval '40 hours', t + interval '1 hour');
  insert into batches(id, site_id, batch_no, loaded_at, status, seed_size, holder_size, machine_id) values (b1, masma, 'TESTHO1', t - interval '3 days', 'growing', 10, 80, m1);
  insert into cycles(id, batch_id, site_id, machine_id, cycle_no, status, start_at, start_entered_at, input_type) values (c1, b1, masma, m1, 1, 'running', t - interval '2 days', t - interval '2 days', 'batch');
  update machine_state set state = 'operational', batch_id = b1, cycle_id = c1, checklist_run_id = null where machine_id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_op);

  -- A1 "Okay" and "Continue running" hand nothing over
  r := pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', m1, 'record_type', 'hourly', 'temp', 900, 'observation', 'Okay', 'obs_tags', '["plasma_ok","pieces_ok","gas_ok"]'::jsonb, 'plan', 'continue', 'plans', '[]'::jsonb), t - interval '9 hours');
  h := machine_handover(c1);
  if r->>'status' = 'applied' and h->'plans' = '[]'::jsonb and h->>'note' is null and h->>'report' is null then ok := ok + 1; else failed := failed || ('A1 ' || r::text || h::text); end if;
  -- A2 which words are "all okay"
  select string_agg(w, ',') into x from unnest(array['Okay', 'ok', 'Plasma stable · Pieces clean', 'All good.', 'Gas stable', 'no issue', '']) w where not obs_is_okay(w);
  select count(*) into n from unnest(array['Minor dots', 'Plasma stable · Grit', 'Okay but dim', 'Inclusion', 'okay · check chiller']) w where obs_is_okay(w);
  if x is null and n = 0 then ok := ok + 1; else failed := failed || format('A2 %s %s', x, n); end if;
  -- B1 a shut-down plan with a time + ticks: both in the handover, with who wrote them
  r := pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', r1, 'machine_id', m1, 'record_type', 'hourly', 'temp', 905, 'power', 3000, 'observation', 'Grit · Uneven growth', 'obs_tags', '["grit","uneven"]'::jsonb, 'plan', 'shut_after', 'plan_hours', 4,
    'plans', jsonb_build_array(jsonb_build_object('id', p1, 'kind', 'shut', 'due_at', t + interval '3 hours'), jsonb_build_object('id', gen_random_uuid(), 'kind', 'param', 'data', '{"param":"power","to":3200}'::jsonb))), t - interval '1 hour');
  h := machine_handover(c1);
  if r->>'status' = 'applied' and jsonb_array_length(h->'plans') = 2 and h->'plans'->0->>'kind' = 'shut' and h->'plans'->0->>'by' = 'TEST Day' and h->'note'->'tags' = '["grit", "uneven"]'::jsonb
     and (select obs_tags = array['grit', 'uneven'] and jsonb_array_length(plans) = 2 from readings where id = r1) then ok := ok + 1; else failed := failed || ('B1 ' || r::text || h::text); end if;
  -- B2 a later "Continue running" does not wipe the plan; reaching the value closes the parameter plan by itself
  r := pg_temp.push('reading.add', s_op2, jsonb_build_object('reading_id', r2, 'machine_id', m1, 'record_type', 'hourly', 'temp', 905, 'power', 3200, 'observation', 'Okay', 'plan', 'continue', 'plans', '[]'::jsonb), t - interval '30 minutes');
  h := machine_handover(c1);
  if jsonb_array_length(h->'plans') = 1 and h->'plans'->0->>'id' = p1::text and (select closed_how = 'done' and closed_by = op2 from run_plans where cycle_id = c1 and kind = 'param') then ok := ok + 1; else failed := failed || ('B2 ' || r::text || h::text); end if;
  -- B3 a newer shut-down plan replaces the older one; one entered late does not
  r := pg_temp.push('plan.add', s_op2, jsonb_build_object('machine_id', m1, 'cycle_id', c1, 'plans', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'shut', 'due_at', t + interval '6 hours'))));
  perform pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', m1, 'record_type', 'hourly', 'taken_at', t - interval '5 hours', 'plan', 'shut_after', 'plan_hours', 1, 'plans', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'shut', 'due_at', t - interval '4 hours'))));
  h := machine_handover(c1);
  if r->>'status' = 'applied' and jsonb_array_length(h->'plans') = 1 and (h->'plans'->0->>'due_at')::timestamptz = t + interval '6 hours' and (select closed_how from run_plans where id = p1) = 'replaced' then ok := ok + 1; else failed := failed || ('B3 ' || r::text || h::text); end if;
  -- B4 a phone on the old version still makes a plan (no `plans` in its save)
  r := pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', m1, 'record_type', 'hourly', 'plan', 'shut_after', 'plan_hours', 8));
  h := machine_handover(c1);
  if (h->'plans'->0->>'due_at')::timestamptz between t + interval '7 hours 59 minutes' and t + interval '8 hours 1 minute' and jsonb_array_length(h->'plans') = 1 then ok := ok + 1; else failed := failed || ('B4 ' || r::text || h::text); end if;
  -- C1 Got it: one row per person, the newest time
  r := pg_temp.push('handover.seen', s_op2, jsonb_build_object('machine_id', m1, 'cycle_id', c1)); perform pg_temp.push('handover.seen', s_op2, jsonb_build_object('machine_id', m1, 'cycle_id', c1));
  h := machine_handover(c1);
  if r->>'status' = 'applied' and jsonb_array_length(h->'seen') = 1 and h->'seen'->0->>'by' = 'TEST Night' then ok := ok + 1; else failed := failed || ('C1 ' || r::text || h::text); end if;
  -- C2 the owner only looks
  r := pg_temp.push('handover.seen', s_own, jsonb_build_object('machine_id', m1)); 
  if r->>'status' <> 'applied' and r::text like '%OWNER_READ_ONLY%' then ok := ok + 1; else failed := failed || ('C2 ' || r::text); end if;
  -- C3 bad plans are refused
  r := pg_temp.push('plan.add', s_op, jsonb_build_object('machine_id', m1, 'plans', '[{"kind":"shut"}]'::jsonb)); h := pg_temp.push('plan.add', s_op, jsonb_build_object('machine_id', m1, 'plans', '[{"kind":"dance"}]'::jsonb));
  if r::text like '%PLAN_NEEDS_TIME%' and h::text like '%BAD_PLAN%' then ok := ok + 1; else failed := failed || ('C3 ' || r::text || h::text); end if;
  -- C4 plan done by hand; a defect report's plan joins the same list
  r := pg_temp.push('defect.report', s_op, jsonb_build_object('report_id', gen_random_uuid(), 'machine_id', m1, 'defects', '{"inclusion":2}'::jsonb, 'plan', 'watch_pieces', 'plans', '[{"id":"0f000000-0000-4000-8000-000000000001","kind":"watch","data":{"what":["Inclusion"],"cells":[3,4]}}]'::jsonb));
  h := pg_temp.push('plan.close', s_op2, jsonb_build_object('machine_id', m1, 'plan_id', '0f000000-0000-4000-8000-000000000001', 'how', 'done'));
  if r->>'status' = 'applied' and h->>'status' = 'applied' and (select closed_how = 'done' and kind = 'watch' from run_plans where id = '0f000000-0000-4000-8000-000000000001') and machine_handover(c1)->'report'->'defects' = '{"inclusion": 2}'::jsonb then ok := ok + 1; else failed := failed || ('C4 ' || r::text || h::text); end if;
  -- D1 the board carries it; D2 shutting down closes every open plan
  perform pg_temp.ses(s_op); perform set_config('role', 'authenticated', true); r := floor_snapshot(); reset role;
  if (select jsonb_array_length(e->'handover'->'plans') = 1 from jsonb_array_elements(r->'machines') e where e->>'code' = 'PE04') then ok := ok + 1; else failed := failed || 'D1'::text; end if;
  r := pg_temp.push('cycle.shutdown', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'shutdown_at', t, 'reason_id', (select id from closure_reasons where active order by name limit 1), 'note', 'test',
    'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/2.jpg', 'kind', 'shutdown', 'taken_at', t)))); select count(*) into n from run_plans where cycle_id = c1 and closed_at is null;
  if r->>'status' = 'applied' and n = 0 and (select count(*) from run_plans where cycle_id = c1 and kind = 'shut' and closed_how = 'done') = 1 then ok := ok + 1; else failed := failed || ('D2 ' || r::text || n); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;

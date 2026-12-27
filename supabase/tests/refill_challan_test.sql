-- 0182: the gas-refill challan number (DDMMYYYY, -2, India date), unit amounts, parties by what they do. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; s uuid := gen_random_uuid(); ok int := 0; failed text[] := '{}';
  r jsonb; b jsonb; j jsonb; gas uuid; c1 uuid := (select id from cylinder_types where name = 'CH4 C1'); o2 uuid := (select id from cylinder_types where name = 'O2');
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid(); r4 uuid := gen_random_uuid(); d0 timestamptz; day text;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST refill phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s, op, dev, now() - interval '40 hours', now() + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
  delete from cylinder_refills;
  select id into gas from parties where name = 'BHORUKA SPECIALTY GASES PRIVATE LIMITED';
  -- 20:00 UTC yesterday = 01:30 today in India: the India date counts
  d0 := ((now() at time zone 'utc')::date - 1 + time '20:00') at time zone 'utc'; day := to_char(d0 at time zone 'Asia/Kolkata', 'DDMMYYYY');

  -- A1 the number, the usual amount of methane for a phone that sends none, and the number on the green tick
  r := pg_temp.push('cylinder.issue', s, jsonb_build_object('refill_id', r1, 'party_id', gas, 'lines', jsonb_build_array(jsonb_build_object('cylinder_type_id', c1, 'qty', 2), jsonb_build_object('cylinder_type_id', o2, 'qty', 1))), d0);
  if r->'result'->>'challan_no' = day and r->'result'->'created' @> jsonb_build_array(jsonb_build_object('col', 'challan_no', 'no', day))
     and (select unit_amount = 15000 from cylinder_refill_lines where refill_id = r1 and cylinder_type_id = c1) and (select unit_amount is null from cylinder_refill_lines where refill_id = r1 and cylinder_type_id = o2) then ok := ok + 1; else failed := failed || ('A1 ' || r::text); end if;
  -- A2 the same day again: -2, then -3; a typed amount is kept, an emptied one stays empty
  r := pg_temp.push('cylinder.issue', s, jsonb_build_object('refill_id', r2, 'party_id', gas, 'lines', jsonb_build_array(jsonb_build_object('cylinder_type_id', c1, 'qty', 1, 'unit_amount', 16500))), d0);
  b := pg_temp.push('cylinder.issue', s, jsonb_build_object('refill_id', r3, 'party_id', gas, 'lines', jsonb_build_array(jsonb_build_object('cylinder_type_id', c1, 'qty', 1, 'unit_amount', null))), d0);
  if r->'result'->>'challan_no' = day || '-2' and b->'result'->>'challan_no' = day || '-3' and (select unit_amount = 16500 from cylinder_refill_lines where refill_id = r2)
     and (select unit_amount is null from cylinder_refill_lines where refill_id = r3) then ok := ok + 1; else failed := failed || ('A2 ' || r::text || b::text); end if;
  -- A3 an amount typed as quantity is refused and nothing is kept
  r := pg_temp.push('cylinder.issue', s, jsonb_build_object('refill_id', r4, 'party_id', gas, 'lines', jsonb_build_array(jsonb_build_object('cylinder_type_id', c1, 'qty', 15000))), d0);
  if r::text ~ 'QTY_TOO_BIG' and not exists (select 1 from cylinder_refills where id = r4) then ok := ok + 1; else failed := failed || ('A3 ' || r::text); end if;
  -- B1 the challan: number, printed name, amounts, the party's second line
  j := process_challan('cylinder', array[r1])->'jobs'->0;
  if j->>'challan_no' = day and j->'to'->>'line2' = 'BHURUKA GASES LIMITED KARNATAKA' and j->'to'->>'gstin' = '27AAKCB9481F1ZA'
     and exists (select 1 from jsonb_array_elements(j->'cylinders') c where c->>'name' = 'Methane Cylinder Empty' and (c->>'amount')::numeric = 15000) then ok := ok + 1; else failed := failed || ('B1 ' || j::text); end if;
  -- B2 the gas list offers Bhoruka first, the repair list does not; a repair-only party is the other way round; "both" is in both
  insert into parties(name, kind, service) values ('TEST Fix', 'supplier', 'repair'), ('TEST Both', 'repair_party', 'both');
  b := cylinder_board(); j := maintenance_board(30);
  if b->'parties'->0->>'name' in ('BHORUKA SPECIALTY GASES PRIVATE LIMITED', 'TEST Both') and b->'parties' @> '[{"name":"TEST Both"}]' and not b->'parties' @> '[{"name":"TEST Fix"}]'
     and j->'parties' @> '[{"name":"TEST Fix"},{"name":"TEST Both"}]' and not j->'parties' @> '[{"name":"BHORUKA SPECIALTY GASES PRIVATE LIMITED"}]'
     and b->'refills' @> jsonb_build_array(jsonb_build_object('challan_no', day)) then ok := ok + 1; else failed := failed || ('B2 ' || (b->'parties')::text || (j->'parties')::text); end if;
  -- C1 closed functions
  if not has_function_privilege('authenticated', 'cylinder_next_challan(uuid, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'cylinder_issue(jsonb, timestamptz)', 'execute')
     and not has_function_privilege('anon', 'cylinder_board()', 'execute') and has_function_privilege('authenticated', 'cylinder_board()', 'execute') then ok := ok + 1; else failed := failed || 'C1'::text; end if;
  raise exception 'TESTS % passed, % failed: %', ok, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

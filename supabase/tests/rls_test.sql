-- RLS / PIN / sync tests. Runs inside one transaction and ALWAYS aborts at the end,
-- so nothing is left behind. The abort message carries the results: "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  sachin uuid := (select id from sites where code = 'SACHIN');
  u_masma uuid := gen_random_uuid(); u_sachin uuid := gen_random_uuid(); u_none uuid := gen_random_uuid();
  dev_masma uuid; dev_sachin uuid;
  op uuid; adm uuid; sup uuid;
  s_op uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid();
  n int; r jsonb; ok boolean; cid uuid := gen_random_uuid();
  passed int := 0; failed text[] := '{}';
  procedure_name text;
begin
  -- fixtures (as postgres)
  insert into devices(auth_user_id, site_id, label) values (u_masma, masma, 'TEST Masma phone') returning id into dev_masma;
  insert into devices(auth_user_id, site_id, label) values (u_sachin, sachin, 'TEST Sachin phone') returning id into dev_sachin;
  insert into people(name, role, home_site_id) values ('TEST Operator', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Supervisor', 'supervisor', masma) returning id into sup;
  update people set pin_hash = crypt('1111', gen_salt('bf', 4)) where id = adm;
  update people set pin_hash = crypt('3333', gen_salt('bf', 4)) where id = sup;
  insert into person_sessions(id, person_id, device_id, expires_at) values
    (s_adm, adm, dev_sachin, now() + interval '1 hour'),
    (s_sup, sup, dev_masma, now() + interval '1 hour');

  -- helper: act as a device (+ optional person session)
  -- (inline: set role + jwt claims + headers)

  -- T1 a signed-in account that is not a device sees no machines
  perform set_config('request.jwt.claims', json_build_object('sub', u_none, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  set local role authenticated;
  select count(*) into n from machines;
  if n = 0 then passed := passed + 1; else failed := failed || format('T1 non-device sees %s machines', n); end if;
  reset role;

  -- T2 Masma device, no person: sees 30 Masma machines
  perform set_config('request.jwt.claims', json_build_object('sub', u_masma, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from machines;
  if n = 30 then passed := passed + 1; else failed := failed || format('T2 masma device sees %s machines', n); end if;

  -- T3 ... but cannot add a machine
  begin
    insert into machines(code, site_id) values ('PE99', masma);
    failed := failed || 'T3 device without person inserted a machine';
  exception when insufficient_privilege then passed := passed + 1;
  end;
  reset role;

  -- T4 Sachin device, no person: sees no Masma machines
  perform set_config('request.jwt.claims', json_build_object('sub', u_sachin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from machines;
  if n = 0 then passed := passed + 1; else failed := failed || format('T4 sachin device sees %s masma machines', n); end if;
  reset role;

  -- T5 Admin person on the Sachin device: sees all sites and may add a machine
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  set local role authenticated;
  select count(*) into n from machines;
  if n = 30 then passed := passed + 1; else failed := failed || format('T5 admin sees %s machines', n); end if;
  begin
    insert into machines(code, site_id) values ('PE98', sachin);
    passed := passed + 1;
  exception when others then failed := failed || ('T5b admin insert failed: ' || sqlerrm);
  end;
  -- T6 admin insert is stamped + audited with the person
  select count(*) into n from audit_log where table_name = 'machines' and action = 'INSERT' and person_id = adm and after->>'code' = 'PE98';
  if n = 1 then passed := passed + 1; else failed := failed || 'T6 audit row missing person'; end if;
  -- T7 suggest_machine_code skips to after the highest PE number (PE98 now exists)
  if suggest_machine_code(masma) = 'PE99' then passed := passed + 1; else failed := failed || ('T7 suggest = ' || suggest_machine_code(masma)); end if;
  reset role;

  -- T8 pin_hash is never readable through the table
  perform set_config('request.jwt.claims', json_build_object('sub', u_masma, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_sup)::text, true);
  set local role authenticated;
  begin
    perform pin_hash from people limit 1;
    failed := failed || 'T8 pin_hash readable';
  exception when insufficient_privilege then passed := passed + 1;
  end;

  -- T9 supervisor cannot add machines (admin only)
  begin
    insert into machines(code, site_id) values ('PE97', masma);
    failed := failed || 'T9 supervisor inserted a machine';
  exception when insufficient_privilege then passed := passed + 1;
  end;

  -- T10 device_bootstrap returns people of the site with PIN hashes (for offline check)
  r := device_bootstrap('test');
  if jsonb_array_length(r->'people') >= 3 and (r->'people'->0) ? 'pin_hash' then passed := passed + 1;
  else failed := failed || 'T10 bootstrap people'; end if;

  -- T11 first-time PIN set is allowed for a person with no PIN
  r := set_person_pin(op, '2222');
  if (r->>'ok')::boolean then passed := passed + 1; else failed := failed || 'T11 first pin'; end if;

  -- T12 wrong PIN 5x → locked; right PIN while locked is refused
  for i in 1..5 loop r := open_person_session(gen_random_uuid(), op, '9999'); end loop;
  r := open_person_session(s_op, op, '2222');
  if r->>'error' = 'LOCKED' then passed := passed + 1; else failed := failed || ('T12 lockout: ' || r::text); end if;
  reset role;
  update people set pin_locked_until = null, pin_failed_count = 0 where id = op;
  set local role authenticated;

  -- T13 correct PIN opens a session; the person is then recognised
  r := open_person_session(s_op, op, '2222');
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  if (r->>'ok')::boolean and current_person_id() = op and current_person_role() = 'operator' then passed := passed + 1;
  else failed := failed || ('T13 session: ' || r::text); end if;

  -- T14 operator cannot reset someone else's PIN
  begin
    perform reset_person_pin(sup);
    failed := failed || 'T14 operator reset a pin';
  exception when others then passed := passed + 1;
  end;

  -- T15 sync_push is idempotent: same client_id twice → one inbox row, second is a replay
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', cid, 'kind', 'ping', 'payload', '{}'::jsonb, 'device_time', now())));
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', cid, 'kind', 'ping', 'payload', '{}'::jsonb, 'device_time', now())));
  select count(*) into n from sync_inbox where client_id = cid;
  if n = 1 and (r->0->>'replay')::boolean then passed := passed + 1; else failed := failed || format('T15 idempotency n=%s r=%s', n, r); end if;

  -- T16 unknown mutation kind is kept as a conflict, never dropped
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'nonsense', 'payload', '{}'::jsonb, 'device_time', now())));
  if r->0->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T16 conflict: ' || r::text); end if;

  -- T17 offline-verified session for a person of another site is refused (conflict)
  reset role;
  insert into people(name, role, home_site_id) values ('TEST Sachin op', 'operator', sachin) returning id into sup;
  set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'person_session.open_offline',
         'payload', jsonb_build_object('session_id', gen_random_uuid(), 'person_id', sup), 'device_time', now())));
  if r->0->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('T17 cross-site session: ' || r::text); end if;
  reset role;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

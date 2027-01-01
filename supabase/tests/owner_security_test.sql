-- 0210: owner-only changes, no direct writes to people / devices, revoked and impossible-time sync, Admin PIN hash, moly scrap.
-- One transaction, always aborts with "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u_own uuid := gen_random_uuid(); u_adm uuid := gen_random_uuid(); u_lab uuid := gen_random_uuid();
  d_own uuid; d_adm uuid; d_lab uuid; own uuid; own2 uuid; adm uuid; op uuid; mo uuid;
  s_own uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_new uuid;
  r jsonb; passed int := 0; failed text[] := '{}'; n text; want text; q text; t record;
begin
  insert into devices(auth_user_id, site_id, label) values (u_adm, masma, 'T adm') returning id into d_adm;
  insert into devices(auth_user_id, site_id, label) values (u_own, masma, 'T own') returning id into d_own;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u_lab, masma, 'T lab', 'shared', 'lab', '{admin,operator}') returning id into d_lab;
  insert into people(name, role, home_site_id) values ('T Owner', 'admin', masma) returning id into own;
  insert into people(name, role, home_site_id) values ('T Owner two', 'admin', masma) returning id into own2;
  insert into people(name, role, home_site_id) values ('T Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('T Operator', 'operator', masma) returning id into op;
  update people set is_owner = false;  update people set is_owner = true where id in (own, own2);
  update people set pin_hash = crypt('1111', gen_salt('bf', 4)) where id in (own, own2, adm, op);
  update devices set mode = 'personal', area = 'owner', person_id = own where id = d_own;
  update devices set mode = 'personal', area = 'admin', person_id = adm where id = d_adm;
  insert into person_sessions(id, person_id, device_id, expires_at) values
    (s_own, own, d_own, now() + interval '1 hour'), (s_adm, adm, d_adm, now() + interval '1 hour'), (s_op, op, d_lab, now() + interval '1 hour');
  insert into molies(moly_no, site_id, status) values ('T-MOLY', masma, 'available') returning id into mo;

  -- everything below runs as the Admin, not an Owner, unless said
  perform set_config('request.jwt.claims', json_build_object('sub', u_adm, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  set local role authenticated;

  for t in select * from (values
    ('admin makes themself Owner', format('select admin_set_owner(%L, true)', adm), 'OWNER_ONLY'),
    ('admin removes an Owner mark', format('select admin_set_owner(%L, false)', own), 'OWNER_ONLY'),
    ('admin resets an Owner PIN', format('select reset_person_pin(%L)', own), 'OWNER_ONLY'),
    ('admin sets an Owner PIN', format('select set_person_pin(%L, ''9999'')', own), 'OWNER_ONLY'),
    ('admin renames an Owner', format('select admin_person_set(%L, p_name => ''x'')', own), 'OWNER_ONLY'),
    ('admin switches an Owner off', format('select admin_person_set(%L, p_active => false)', own), 'OWNER_ONLY'),
    ('admin reconfigures the Owner device', format('select device_configure(%L::jsonb)', jsonb_build_object('device_id', d_own, 'mode', 'personal', 'area', 'admin', 'person_id', adm)), 'OWNER_ONLY'),
    ('admin gives a device to an Owner', format('select device_configure(%L::jsonb)', jsonb_build_object('device_id', d_adm, 'mode', 'personal', 'area', 'owner', 'person_id', own)), 'OWNER_ONLY'),
    ('admin switches the Owner device off', format('select admin_device_state(%L, ''off'')', d_own), 'OWNER_ONLY'),
    ('direct insert into people', format('insert into people(name, role, home_site_id) values (''x'', ''admin'', %L)', masma), 'permission denied'),
    ('direct update of people', format('update people set active = false where id = %L', own), 'permission denied'),
    ('direct insert into devices', format('insert into devices(auth_user_id, site_id, label) values (gen_random_uuid(), %L, ''x'')', masma), 'permission denied'),
    ('direct update of devices', format('update devices set person_id = %L where id = %L', adm, d_own), 'permission denied')
  ) v(name, sql, err) loop
    begin execute t.sql; failed := failed || t.name;
    exception when others then if sqlerrm like '%' || t.err || '%' then passed := passed + 1; else failed := failed || (t.name || ': ' || sqlerrm); end if; end;
  end loop;

  -- the Admin still does the ordinary work
  begin
    r := admin_person_add('T New', 'operator', masma); perform admin_person_set((r->>'id')::uuid, p_name => 'T Newer');
    perform reset_person_pin(op); perform set_person_pin(op, '2222');
    r := admin_device_add(jsonb_build_object('auth_user_id', gen_random_uuid(), 'site_id', masma, 'label', 'T new phone'));
    perform device_configure(jsonb_build_object('device_id', r->>'id', 'mode', 'shared', 'area', 'lab', 'roles', '["operator"]'::jsonb));
    perform admin_device_state((r->>'id')::uuid, 'remove');
    perform scrap_piece('moly', mo, 'bent'); perform scrap_piece('moly', mo, null, true);
    passed := passed + 1;
  exception when others then failed := failed || ('admin ordinary work: ' || sqlerrm); end;

  reset role; update molies set status = 'in_use' where id = mo; set local role authenticated;
  begin perform scrap_piece('moly', mo, null, true); failed := failed || 'undo freed an in-use moly'::text;
  exception when others then passed := passed + 1; end;

  -- as the Owner
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_own, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_own)::text, true);
  set local role authenticated;
  begin
    perform admin_set_owner(adm, true); perform admin_set_owner(adm, false); perform reset_person_pin(own2);
    perform admin_device_state(d_own, 'on'); passed := passed + 1;
  exception when others then failed := failed || ('owner work: ' || sqlerrm); end;
  begin perform scrap_piece('moly', mo, 'x'); failed := failed || 'owner scrapped'::text;
  exception when others then if sqlerrm like '%owner only looks%' then passed := passed + 1; else failed := failed || sqlerrm::text; end if; end;

  -- shared device: no Admin PIN hash, the operator's stays; the server checks the Admin's PIN and locks after 5
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_lab, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  set local role authenticated;
  r := device_bootstrap('t');
  if (select bool_and(x->>'pin_hash' is null) from jsonb_array_elements(r->'people') x where x->>'role' = 'admin')
     and exists (select 1 from jsonb_array_elements(r->'people') x where x->>'id' = op::text and x->>'pin_hash' is not null)
     then passed := passed + 1; else failed := failed || 'admin pin_hash on a shared device'::text; end if;
  if (verify_person_pin(adm, '1111')->>'ok')::boolean then passed := passed + 1; else failed := failed || 'right PIN refused'::text; end if;
  for i in 1..5 loop r := verify_person_pin(adm, '0000'); end loop;
  r := verify_person_pin(adm, '1111');
  if r->>'error' = 'LOCKED' then passed := passed + 1; else failed := failed || ('no lock: ' || r::text); end if;

  -- sync: a live session works, a future time, a revoked session and a removed person do not
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'person_session.open_offline', 'device_time', now() - interval '120 days',
        'payload', jsonb_build_object('session_id', gen_random_uuid(), 'person_id', op))));
  if r->0->>'error' like 'BAD_DEVICE_TIME%' then passed := passed + 1; else failed := failed || ('old offline sign-in: ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'nothing', 'person_session_id', s_op, 'device_time', now() + interval '3 days', 'payload', '{}'::jsonb)));
  if r->0->>'error' = 'NO_VALID_PERSON_SESSION' then passed := passed + 1; else failed := failed || ('future time: ' || r::text); end if;
  reset role; update person_sessions set ended_at = now(), revoked_at = now() where id = s_op; set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'nothing', 'person_session_id', s_op, 'device_time', now() - interval '1 minute', 'payload', '{}'::jsonb)));
  if r->0->>'error' = 'NO_VALID_PERSON_SESSION' then passed := passed + 1; else failed := failed || ('revoked: ' || r::text); end if;
  reset role; update people set deleted_at = now() where id = op; set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'person_session.open_offline', 'device_time', now(),
        'payload', jsonb_build_object('session_id', gen_random_uuid(), 'person_id', op))));
  if r->0->>'error' = 'PERSON_NOT_ALLOWED_ON_DEVICE' then passed := passed + 1; else failed := failed || ('removed person: ' || r::text); end if;
  reset role;

  -- five roles still sign in after 0210: listed on their device, PIN taken, work accepted (ping of a live session)
  declare u uuid; dv uuid; who uuid; s uuid; ro text;
  begin
    foreach ro in array array['owner', 'admin', 'supervisor', 'laser', 'polish'] loop
      u := gen_random_uuid(); s := gen_random_uuid();
      insert into devices(auth_user_id, site_id, label) values (u, masma, 'T5 ' || ro) returning id into dv;
      insert into people(name, role, home_site_id) values ('T5 ' || ro, (case when ro = 'owner' then 'admin' else ro end)::app_role, masma) returning id into who;
      update people set pin_hash = crypt('4321', gen_salt('bf', 4)), is_owner = (ro = 'owner') where id = who;
      if ro in ('owner', 'admin') then update devices set mode = 'personal', area = ro, person_id = who where id = dv;
      else update devices set mode = 'shared', area = case when ro = 'supervisor' then 'lab' else ro end, roles = array[ro] where id = dv; end if;
      perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
      perform set_config('request.headers', '{}', true);
      set local role authenticated;
      r := device_bootstrap('t');
      if not exists (select 1 from jsonb_array_elements(r->'people') x where x->>'id' = who::text and (x->>'has_pin')::boolean and x->>'pin_hash' is not null)
        then failed := failed || (ro || ': not listed with a PIN'); end if;
      r := open_person_session(s, who, '4321');
      if (r->>'ok')::boolean and (verify_person_pin(who, '4321')->>'ok')::boolean then
        perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
        if current_person_id() = who then passed := passed + 1; else failed := failed || (ro || ': session not live'); end if;
      else failed := failed || (ro || ': ' || r::text); end if;
      reset role;
    end loop;
  end;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

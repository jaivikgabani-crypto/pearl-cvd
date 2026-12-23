-- Per-person read/write rights: role defaults, admin overrides, enforced on synced actions and office reads. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  op uuid; las uuid; adm uuid; vw uuid; s_op uuid := gen_random_uuid(); s_las uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_vw uuid := gen_random_uuid();
  r jsonb; passed int := 0; failed text[] := '{}'; mach uuid := (select id from machines where code = 'PE09');
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST perm phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into las;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Viewer', 'viewer', masma) returning id into vw;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_op, op, dev, now() + interval '1 hour'), (s_las, las, dev, now() + interval '1 hour'),
    (s_adm, adm, dev, now() + interval '1 hour'), (s_vw, vw, dev, now() + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 role defaults: operator may add readings, laser person may not; viewer may see reports, operator may not
  if person_can(op, 'floor.reading') and not person_can(las, 'floor.reading') and person_can(vw, 'reports.view') and not person_can(op, 'reports.view')
     and not person_can(op, 'stock.purchase') and person_can(adm, 'stock.purchase') then passed := passed + 1; else failed := failed || 'T1 defaults'::text; end if;

  -- T2 a laser person cannot add a machine reading (refused on sync, kept as conflict)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'reading.add', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', mach, 'power', 5))))->0;
  if r->>'status' = 'conflict' and r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 the operator can
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'reading.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', mach, 'power', 5, 'photos', '[{"id":"00000000-0000-4000-8000-0000000000aa","path":"x/r.jpg"}]'::jsonb))))->0;
  if r->>'status' = 'applied' and exists (select 1 from photos where entity_type = 'reading' and id = '00000000-0000-4000-8000-0000000000aa') then passed := passed + 1;
  else failed := failed || ('T3 ' || r::text); end if;

  -- T4 only an admin can change rights; admin takes readings away from this operator → refused; back to default → allowed again
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  begin perform set_person_permission(op, 'floor.reading', false); failed := failed || 'T4a operator changed rights'::text;
  exception when others then passed := passed + 1; end;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  perform set_person_permission(op, 'floor.reading', false);
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'reading.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', mach, 'power', 5))))->0;
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;
  perform set_person_permission(op, 'floor.reading', null);
  if person_can(op, 'floor.reading') then passed := passed + 1; else failed := failed || 'T4b reset'::text; end if;

  -- T5 admin grants one extra right: this operator may now enter purchases
  perform set_person_permission(op, 'stock.purchase', true);
  if person_can(op, 'stock.purchase') and exists (select 1 from audit_log where table_name = 'person_permissions' and person_id = adm) then passed := passed + 1;
  else failed := failed || 'T5 grant'::text; end if;

  -- T6 office reads: operator cannot open the loss report; viewer can
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  begin perform laser_loss_report(current_date - 7, current_date); failed := failed || 'T6 operator read report'::text;
  exception when others then passed := passed + 1; end;
  perform set_config('request.headers', json_build_object('x-person-session', s_vw)::text, true);
  begin perform laser_loss_report(current_date - 7, current_date); passed := passed + 1;
  exception when others then failed := failed || ('T6b viewer ' || sqlerrm)::text; end;

  -- T7 the phone gets each person's rights for the offline screens
  r := device_bootstrap('t');
  if exists (select 1 from jsonb_array_elements(r->'people') x where x->>'id' = las::text and x->'perms' ? 'laser.receive' and not (x->'perms' ? 'laser.issue') and not (x->'perms' ? 'floor.reading'))
  then passed := passed + 1; else failed := failed || 'T7 bootstrap perms'::text; end if;
  reset role;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

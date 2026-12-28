-- 0189: who may edit the shut-down time, between which limits, and what is kept. Aborts at the end (nothing kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; m uuid; cy uuid := gen_random_uuid(); ba uuid := gen_random_uuid(); r jsonb; x record; who record; t0 timestamptz := date_trunc('second', now());
  p_adm uuid; p_own uuid; p_op uuid; p_sup uuid; s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST shutdown edit') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into p_op;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select y.s, y.p, dev, now() - interval '1 hour', now() + interval '1 hour' from (values (s_adm, p_adm), (s_own, p_own), (s_op, p_op), (s_sup, p_sup)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  create or replace function pg_temp.edit(s uuid, c uuid, at_ timestamptz, why text default 'tapped late') returns jsonb language plpgsql as $f$
  begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    return (sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'admin.override', 'payload', jsonb_build_object('override_id', gen_random_uuid(), 'kind', 'shutdown_at', 'cycle_id', c, 'field', 'shutdown_at', 'value', at_, 'reason', why), 'device_time', now(), 'person_session_id', s))))->0; end $f$;
  -- a cycle of 30 h: stopped at hour 10, resumed at hour 12, shut down 1 h ago
  select id into m from machines where code = 'PE07';
  update cycles set status = 'completed', end_at = coalesce(end_at, t0 - interval '40 hours') where machine_id = m and status = 'running';
  insert into batches(id, site_id, loaded_at) values (ba, masma, t0 - interval '32 hours');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, status, start_at, input_type, start_entered_at) values (cy, ba, m, masma, 1, 'running', t0 - interval '31 hours', 'chocolate', now());
  update cycle_segments set end_at = t0 - interval '21 hours', end_reason = 'stop' where cycle_id = cy and seq = 1;
  insert into cycle_segments(cycle_id, seq, start_at) values (cy, 2, t0 - interval '19 hours');
  update cycles set shutdown_at = t0 - interval '1 hour' where id = cy;
  update machine_state set state = 'operational', cycle_id = cy, batch_id = ba where machine_id = m;
  if cycle_deposition_hours(cy) = 28 then passed := passed + 1; else failed := failed || ('A0 ' || cycle_deposition_hours(cy)); end if;

  for who in select * from (values ('owner', s_own), ('operator', s_op), ('incharge', s_sup)) w(n, s) loop
    r := pg_temp.edit(who.s, cy, t0 - interval '2 hours');
    if r->>'status' <> 'applied' and r->>'error' ~ '^(OWNER_READ_ONLY|NOT_ALLOWED|ADMIN_ONLY)' and (select shutdown_at from cycles where id = cy) = t0 - interval '1 hour' then passed := passed + 1; else failed := failed || (who.n || ' ' || r::text); end if;
  end loop;
  for x in select * from (values ('before start', t0 - interval '32 hours', 'BAD_SHUTDOWN_TIME'), ('before resume', t0 - interval '20 hours', 'SHUTDOWN_BEFORE_RESUME'), ('future', t0 + interval '10 minutes', 'BAD_SHUTDOWN_TIME')) v(n, at_, err) loop
    r := pg_temp.edit(s_adm, cy, x.at_);
    if r->>'status' <> 'applied' and r::text like '%' || x.err || '%' then passed := passed + 1; else failed := failed || (x.n || ' ' || r::text); end if;
  end loop;
  r := pg_temp.edit(s_adm, cy, t0 - interval '2 hours', '  ');
  if r->>'status' <> 'applied' and r::text like '%REASON_REQUIRED%' and (select shutdown_at from cycles where id = cy) = t0 - interval '1 hour' then passed := passed + 1; else failed := failed || ('reason ' || r::text); end if;

  r := pg_temp.edit(s_adm, cy, t0 - interval '3 hours');
  if r->>'status' = 'applied' and (select shutdown_at from cycles where id = cy) = t0 - interval '3 hours' and cycle_deposition_hours(cy) = 26
     and exists (select 1 from admin_overrides o where o.cycle_id = cy and o.kind = 'shutdown_at' and o.person_id = p_adm and o.reason = 'tapped late' and (o.old_value #>> '{}')::timestamptz = t0 - interval '1 hour' and (o.new_value #>> '{}')::timestamptz = t0 - interval '3 hours')
     then passed := passed + 1; else failed := failed || ('edit ' || r::text || cycle_deposition_hours(cy)); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  if floor_snapshot()::text like '%"shutdown_edit": {%"by": "TEST Admin"%' then passed := passed + 1; else failed := failed || 'note'::text; end if;

  update cycles set status = 'completed', end_at = shutdown_at where id = cy;
  r := pg_temp.edit(s_adm, cy, t0 - interval '4 hours');
  if r->>'status' <> 'applied' and r::text like '%RESULT_SAVED%' then passed := passed + 1; else failed := failed || ('after result ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

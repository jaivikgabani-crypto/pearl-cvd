-- Owner dashboard (05-12-2026): needs reports.view; returns every block with sane numbers. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; adm uuid; opr uuid; s_adm uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  d jsonb; ok boolean; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST dash phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Dash Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Dash Op', 'operator', masma) returning id into opr;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_adm, adm, dev, now() - interval '1 hour', now() + interval '1 hour'),
    (s_op, opr, dev, now() - interval '1 hour', now() + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 an operator (no reports.view) is refused
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  begin perform dashboard(30); ok := false; exception when others then ok := sqlerrm like 'NOT_ALLOWED%'; end;
  if ok then passed := passed + 1; else failed := failed || 'T1 operator not refused'::text; end if;

  -- T2 admin: all blocks; 30 days in per_day; machine use between 0 and 100; output cycles = sum per day
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  d := dashboard(30);
  if d ? 'now' and d ? 'output' and d ? 'machines' and d ? 'end_reasons' and d ? 'downtime' and d ? 'issued' and d ? 'stock'
     and jsonb_array_length(d->'per_day') = 30
     and (d->'output'->>'cycles')::int = (select coalesce(sum((x->>'cycles')::int), 0) from jsonb_array_elements(d->'per_day') x)
     and not exists (select 1 from jsonb_array_elements(d->'machines') m where (m->>'use_pct')::numeric < 0 or (m->>'use_pct')::numeric > 100.5)
     and (d->'stock'->'seeds'->>'n')::int >= 0
  then passed := passed + 1; else failed := failed || ('T2 ' || left(d::text, 1500)); end if;

  -- T3 7 days → 7 day rows
  if jsonb_array_length(dashboard(7)->'per_day') = 7 then passed := passed + 1; else failed := failed || 'T3 7 days'::text; end if;

  raise exception 'TESTS % passed, % failed: % || SAMPLE %', passed, cardinality(failed), array_to_string(failed, ' | '),
    jsonb_build_object('now', d->'now', 'output', d->'output', 'reasons', d->'end_reasons', 'downtime', d->'downtime', 'stock', d->'stock', 'issued', d->'issued',
      'm', (select jsonb_agg(m) from (select m from jsonb_array_elements(d->'machines') m where (m->>'cycles')::int > 0 limit 4) q));
end $$;

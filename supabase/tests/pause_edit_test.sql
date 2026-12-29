-- 0195: who may edit a pause / resume time, in which order, and what is kept. Aborts at the end (nothing kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; m uuid; cy uuid := gen_random_uuid(); ba uuid := gen_random_uuid(); r jsonb; x record; who record; t0 timestamptz := date_trunc('second', now());
  p_adm uuid; p_own uuid; p_op uuid; p_sup uuid; s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}';
  seg1 uuid; before_ text;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST pause edit') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into p_op;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select y.s, y.p, dev, now() - interval '1 hour', now() + interval '1 hour' from (values (s_adm, p_adm), (s_own, p_own), (s_op, p_op), (s_sup, p_sup)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  create or replace function pg_temp.edit(s uuid, c uuid, k text, n int, at_ timestamptz, why text default 'tapped late', oid uuid default gen_random_uuid()) returns jsonb language plpgsql as $f$
  begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    return (sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'admin.override', 'payload', jsonb_build_object('override_id', oid, 'kind', k, 'cycle_id', c, 'segment', n, 'value', at_, 'reason', why), 'device_time', now(), 'person_session_id', s))))->0; end $f$;
  create or replace function pg_temp.segs(c uuid) returns text language sql as $f$ select string_agg(seq || ':' || start_at || '>' || coalesce(end_at::text, '-'), ' ' order by seq) from cycle_segments where cycle_id = c $f$;

  -- started 31 h ago; paused -21 h, resumed -19 h; paused -10 h, resumed -9 h; paused -5 h and still waiting
  select id into m from machines where code = 'PE07';
  update cycles set status = 'completed', end_at = coalesce(end_at, t0 - interval '40 hours') where machine_id = m and status = 'running';
  insert into batches(id, site_id, loaded_at) values (ba, masma, t0 - interval '32 hours');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, status, start_at, input_type, start_entered_at) values (cy, ba, m, masma, 1, 'running', t0 - interval '31 hours', 'chocolate', now());
  update cycle_segments set end_at = t0 - interval '21 hours', end_reason = 'stop' where cycle_id = cy and seq = 1 returning id into seg1;
  insert into cycle_segments(cycle_id, seq, start_at, end_at, end_reason) values (cy, 2, t0 - interval '19 hours', t0 - interval '10 hours', 'stop'), (cy, 3, t0 - interval '9 hours', t0 - interval '5 hours', 'stop');
  update machine_state set state = 'operational', cycle_id = cy, batch_id = ba where machine_id = m;
  if cycle_deposition_hours(cy) = 23 then passed := passed + 1; else failed := failed || ('A0 ' || cycle_deposition_hours(cy)); end if;
  before_ := pg_temp.segs(cy);

  for who in select * from (values ('owner', s_own), ('operator', s_op), ('incharge', s_sup)) w(n, s) loop
    for x in select * from (values ('pause_at', t0 - interval '22 hours'), ('resume_at', t0 - interval '20 hours')) v(k, at_) loop
      r := pg_temp.edit(who.s, cy, x.k, 1, x.at_);
      if r->>'status' <> 'applied' and r->>'error' ~ '^(OWNER_READ_ONLY|NOT_ALLOWED|ADMIN_ONLY)' and pg_temp.segs(cy) = before_ then passed := passed + 1; else failed := failed || (who.n || ' ' || x.k || ' ' || r::text); end if;
    end loop;
  end loop;
  -- no way around admin_override: neither function can be called by a signed-in role
  if not has_function_privilege('authenticated', 'admin_pause_edit(uuid, text, jsonb)', 'execute') and not has_function_privilege('authenticated', 'admin_override(jsonb, timestamptz)', 'execute')
    then passed := passed + 1; else failed := failed || 'callable directly'::text; end if;

  for x in select * from (values
      ('pause before start', 'pause_at', 1, t0 - interval '31 hours', 'PAUSE_BEFORE_START'), ('pause at resume', 'pause_at', 1, t0 - interval '19 hours', 'PAUSE_AFTER_RESUME'),
      ('pause before its resume', 'pause_at', 2, t0 - interval '19 hours', 'PAUSE_BEFORE_START'), ('resume before pause', 'resume_at', 1, t0 - interval '22 hours', 'RESUME_BEFORE_PAUSE'),
      ('resume past next pause', 'resume_at', 1, t0 - interval '10 hours', 'RESUME_AFTER_END'), ('future pause', 'pause_at', 3, t0 + interval '2 minutes', 'TIME_IN_FUTURE'),
      ('future resume', 'resume_at', 2, t0 + interval '2 minutes', 'TIME_IN_FUTURE'), ('not resumed', 'resume_at', 3, t0 - interval '4 hours', 'NOT_RESUMED'),
      ('no such pause', 'pause_at', 9, t0 - interval '4 hours', 'PAUSE_NOT_FOUND'), ('no time', 'pause_at', 1, null::timestamptz, 'TIME_REQUIRED')) v(n, k, seg, at_, err) loop
    r := pg_temp.edit(s_adm, cy, x.k, x.seg, x.at_);
    if r->>'status' <> 'applied' and r::text like '%' || x.err || '%' and pg_temp.segs(cy) = before_ then passed := passed + 1; else failed := failed || (x.n || ' ' || r::text); end if;
  end loop;
  r := pg_temp.edit(s_adm, cy, 'pause_at', 1, t0 - interval '22 hours', '  ');
  if r->>'status' <> 'applied' and r::text like '%REASON_REQUIRED%' and pg_temp.segs(cy) = before_ then passed := passed + 1; else failed := failed || ('reason ' || r::text); end if;

  -- pause 1 an hour earlier, its resume an hour later: two hours less methane, kept in admin_overrides and audit_log
  r := pg_temp.edit(s_adm, cy, 'pause_at', 1, t0 - interval '22 hours', 'tapped late', '00000000-0000-4000-8000-000000000195');
  if r->>'status' = 'applied' and cycle_deposition_hours(cy) = 22 and exists (select 1 from admin_overrides o where o.cycle_id = cy and o.kind = 'pause_at' and o.field = 'pause:1' and o.person_id = p_adm and o.reason = 'tapped late'
      and (o.old_value #>> '{}')::timestamptz = t0 - interval '21 hours' and (o.new_value #>> '{}')::timestamptz = t0 - interval '22 hours') then passed := passed + 1; else failed := failed || ('pause ' || r::text || cycle_deposition_hours(cy)); end if;
  r := pg_temp.edit(s_adm, cy, 'resume_at', 1, t0 - interval '18 hours');
  if r->>'status' = 'applied' and cycle_deposition_hours(cy) = 21 and exists (select 1 from admin_overrides o where o.cycle_id = cy and o.kind = 'resume_at' and o.field = 'resume:1'
      and (o.old_value #>> '{}')::timestamptz = t0 - interval '19 hours') then passed := passed + 1; else failed := failed || ('resume ' || r::text || cycle_deposition_hours(cy)); end if;
  if exists (select 1 from audit_log a where a.table_name = 'cycle_segments' and a.row_id = seg1 and a.action = 'UPDATE' and a.person_id = p_adm
      and (a.before->>'end_at')::timestamptz = t0 - interval '21 hours' and (a.after->>'end_at')::timestamptz = t0 - interval '22 hours' and a.after->>'reason' = 'tapped late') then passed := passed + 1; else failed := failed || 'audit_log'::text; end if;
  r := pg_temp.edit(s_adm, cy, 'pause_at', 1, t0 - interval '23 hours', 'again', '00000000-0000-4000-8000-000000000195');   -- the same override sent twice
  if (select end_at = t0 - interval '22 hours' from cycle_segments where id = seg1) then passed := passed + 1; else failed := failed || ('replay ' || r::text); end if;
  r := pg_temp.edit(s_adm, cy, 'pause_at', 3, t0 - interval '4 hours');   -- the open pause (not resumed yet)
  if r->>'status' = 'applied' and cycle_deposition_hours(cy) = 22 then passed := passed + 1; else failed := failed || ('open pause ' || r::text || cycle_deposition_hours(cy)); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  if floor_snapshot()::text like '%"segment_edits": [{%"by": "TEST Admin"%"field": "pause:1"%' then passed := passed + 1; else failed := failed || 'snapshot'::text; end if;

  -- shut down: the resume and pause stay before it, and the shut down stays after the last pause
  update cycles set shutdown_at = t0 - interval '1 hour' where id = cy;
  r := pg_temp.edit(s_adm, cy, 'pause_at', 3, t0 - interval '30 minutes');
  if r->>'status' <> 'applied' and r::text like '%PAUSE_AFTER_SHUTDOWN%' then passed := passed + 1; else failed := failed || ('after shut down ' || r::text); end if;
  r := (select sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'admin.override', 'payload', jsonb_build_object('override_id', gen_random_uuid(), 'kind', 'shutdown_at', 'cycle_id', cy, 'value', t0 - interval '6 hours', 'reason', 'x'), 'device_time', now(), 'person_session_id', s_adm)))->0);
  if r->>'status' <> 'applied' and r::text like '%SHUTDOWN_BEFORE_PAUSE%' then passed := passed + 1; else failed := failed || ('shut before pause ' || r::text); end if;
  r := pg_temp.edit(s_adm, cy, 'resume_at', 2, t0 - interval '8 hours');   -- before the result: still allowed
  if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('after shut down edit ' || r::text); end if;

  update cycles set status = 'completed', end_at = shutdown_at where id = cy;
  before_ := pg_temp.segs(cy);
  r := pg_temp.edit(s_adm, cy, 'pause_at', 1, t0 - interval '23 hours');
  if r->>'status' <> 'applied' and r::text like '%RESULT_SAVED%' and pg_temp.segs(cy) = before_ then passed := passed + 1; else failed := failed || ('after result ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

-- Leak-test rules (0186): the server stores an over-limit test as 'fail' whatever the phone sends, never refuses it, lists it for
-- Admin / Owner until a later pass, and the floor snapshot carries end_torr / total_s. Aborts at the end so nothing is left behind.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); who uuid; mach uuid := (select id from machines where code = 'PE05');
  passed int := 0; failed text[] := '{}'; r jsonb; t record; k int := 0;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST floor phone');
  insert into people(name, role, home_site_id) values ('TEST Leak Op', 'operator', masma) returning id into who;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  delete from cycle_leak_tests where machine_id = mach;

  -- every case is a phone saying PASS: 30 minutes timed, or 3 laps
  for t in select * from (values
    ('T1 0.69 passes', '{"mode":"timed","start_torr":0.01,"end_torr":0.0307,"total_s":1800}'::jsonb, 'pass'),
    ('T2 0.70 fails', '{"mode":"timed","start_torr":0.01,"end_torr":0.031,"total_s":1800}', 'fail'),
    ('T3 0.99 fails', '{"mode":"timed","start_torr":0.01,"end_torr":0.0397,"total_s":1800}', 'fail'),
    ('T4 1.00 fails', '{"mode":"timed","start_torr":0.01,"end_torr":0.04,"total_s":1800}', 'fail'),
    ('T5 lap 1 149 s fails', '{"laps":[149,160,170],"start_torr":0.01}', 'fail'),
    ('T6 150 160 170 passes', '{"laps":[150,160,170],"start_torr":0.01}', 'pass'),
    ('T7 lap 2 equal fails', '{"laps":[160,160,170],"start_torr":0.01}', 'fail'),
    ('T8 lap 3 faster fails', '{"laps":[160,170,165],"start_torr":0.01}', 'fail')) as v(name, p, want) loop
    k := k + 1;
    r := cycle_leak_test(t.p || jsonb_build_object('machine_id', mach, 'phase', 'pre', 'result', 'pass', 'signed_by', who), now() - interval '1 hour' + k * interval '1 second');
    if r->>'result' = t.want and (select result from cycle_leak_tests where id = (r->>'test_id')::uuid) = t.want then passed := passed + 1;
    else failed := failed || (t.name || ' → ' || r::text); end if;
  end loop;

  -- T9 the newest pre-leak failed: listed with numbers and signer
  r := (select x from jsonb_array_elements(leak_failures(72)) x where x->>'machine' = 'PE05' and x->>'phase' = 'pre');
  if r->>'by' = 'TEST Leak Op' and r->'laps' = '[160, 170, 165]'::jsonb then passed := passed + 1; else failed := failed || ('T9 ' || coalesce(r::text, 'none')); end if;

  -- T10 a later pass takes it off the list
  perform cycle_leak_test(jsonb_build_object('machine_id', mach, 'phase', 'pre', 'result', 'pass', 'mode', 'timed', 'start_torr', 0.01, 'end_torr', 0.011, 'total_s', 1800), now());
  if not exists (select 1 from jsonb_array_elements(leak_failures(72)) x where x->>'machine' = 'PE05') then passed := passed + 1; else failed := failed || 'T10 still listed'; end if;

  -- T11 the floor snapshot's prep tests carry end_torr and total_s
  update machine_state set state = 'available', cycle_id = null, batch_id = null, since = now() where machine_id = mach;
  if position('''total_s'', t.total_s' in pg_get_functiondef('public.floor_snapshot()'::regprocedure)) > 0
     and (select count(*) from regexp_matches(pg_get_functiondef('public.floor_snapshot()'::regprocedure), '''end_torr'', t\.end_torr', 'g')) = 2
  then passed := passed + 1; else failed := failed || 'T11 snapshot keys'; end if;
  perform floor_snapshot();

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

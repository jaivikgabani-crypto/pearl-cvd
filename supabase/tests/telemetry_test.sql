-- 0187: live telemetry. Keys, grants, ingest, resend safety, alarm transitions, rollup + prune twice, reads.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); dev uuid; mine uuid; me uuid; s_me uuid := gen_random_uuid();
  mid uuid; other uuid; boss uuid; s_boss uuid := gen_random_uuid(); adm uuid; s_adm uuid := gen_random_uuid(); inc uuid; s_inc uuid := gen_random_uuid(); who uuid; skey text := repeat('s', 40); tok text := repeat('t', 64); r jsonb; passed int := 0; failed text[] := '{}';
  t0 timestamptz := date_trunc('minute', now()) - interval '2 minutes';
  old timestamptz := date_trunc('hour', now() - interval '60 hours');
  p jsonb; t text;
begin
  insert into people(name, role, home_site_id) values ('TEST Me', 'operator', masma) returning id into me;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u1, masma, 'TEST tel phone', 'shared', 'lab', '{operator,supervisor,admin}') returning id into dev;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_me, me, dev, now() + interval '1 hour');
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into boss;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into inc;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_adm, adm, dev, now() + interval '1 hour'), (s_inc, inc, dev, now() + interval '1 hour');
  -- the Owner is never admitted on a shared phone
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u2, masma, 'TEST owner phone', 'personal', 'lab', boss) returning id into mine;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_boss, boss, mine, now() + interval '1 hour');
  insert into machines(code, site_id) values ('ZZ01', masma) returning id into mid;
  insert into machines(code, site_id) values ('ZZ02', masma) returning id into other;
  delete from telemetry_server_key; delete from telemetry_maintenance;

  create or replace function pg_temp.err(q text) returns text language plpgsql as $f$
  begin execute q; return 'no error'; exception when others then return sqlerrm; end $f$;
  create or replace function pg_temp.pt(at timestamptz, a int, b int, temp numeric) returns jsonb language sql as $f$
    select jsonb_build_object('at', at, 'first_serial', a, 'last_serial', b, 'n', b - a + 1,
      'stats', jsonb_build_object('temperature_c', jsonb_build_array(temp, temp - 1, temp + 1, b - a + 1)), 'latest', jsonb_build_object('temperature_c', temp)) $f$;

  p := jsonb_build_object('source_file', 'ZZ01_run', 'sample', jsonb_build_object('at', t0, 'temperature_c', 970, 'fp_w', 7900, 'h2', 500, 'ch4', 25, 'n2', 2, 'co2', 1, 'ar', 3, 'valves', '{"V1":1}'::jsonb),
    'points', jsonb_build_array(pg_temp.pt(t0, 1, 30, 970)), 'alarms', jsonb_build_array(
      jsonb_build_object('at', t0 - interval '10 min', 'message', 'No Alarm', 'cleared', true),
      jsonb_build_object('at', t0, 'message', 'CH4 Inlet Pressure LO,', 'cleared', false),
      jsonb_build_object('at', t0 + interval '5 sec', 'message', 'CH4 Inlet Pressure LO,', 'cleared', false)));

  -- not armed, wrong keys
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, tok, p)) like 'TELEMETRY_NOT_CONFIGURED%' then passed := passed + 1; else failed := failed || 'no server key'; end if;
  if pg_temp.err('select telemetry_set_server_key(''short'')') like 'KEY_TOO_SHORT%' then passed := passed + 1; else failed := failed || 'short key'; end if;
  perform telemetry_set_server_key(skey); perform telemetry_register_key('zz01', tok);
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', repeat('x', 40), tok, p)) like 'TELEMETRY_SERVER_ONLY%' then passed := passed + 1; else failed := failed || 'wrong server key'; end if;
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, repeat('x', 64), p)) like 'BAD_TOKEN%' then passed := passed + 1; else failed := failed || 'wrong token'; end if;
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, tok, p || '{"machine":"ZZ02"}')) like 'MACHINE_MISMATCH%' then passed := passed + 1; else failed := failed || 'mismatch'; end if;
  if not exists (select 1 from machine_telemetry_keys where token_sha256 = tok) then passed := passed + 1; else failed := failed || 'token stored in clear'; end if;

  r := telemetry_ingest(skey, tok, p);
  if r->>'machine' = 'ZZ01' and r->>'points' = '1' and r->>'alarms' = '1' then passed := passed + 1; else failed := failed || ('ingest ' || r::text); end if;
  if (select (temperature_c, fp_w, active_alarm) = (970, 7900, 'CH4 Inlet Pressure LO,') from machine_live_state where machine_id = mid) then passed := passed + 1; else failed := failed || 'live row'; end if;

  -- the same payload again changes nothing
  r := telemetry_ingest(skey, tok, p);
  if r->>'alarms' = '0' and (select samples from machine_telemetry_hot where machine_id = mid) = 30 then passed := passed + 1; else failed := failed || ('resend ' || r::text); end if;
  -- the rest of the same minute is merged, weighted
  perform telemetry_ingest(skey, tok, jsonb_build_object('source_file', 'ZZ01_run', 'points', jsonb_build_array(pg_temp.pt(t0, 31, 40, 990))));
  if (select samples = 40 and (stats->'temperature_c'->>0)::numeric = 975 and (stats->'temperature_c'->>1)::numeric = 969 and (stats->'temperature_c'->>2)::numeric = 991
        from machine_telemetry_hot where machine_id = mid) then passed := passed + 1;
  else failed := failed || ('merge ' || (select stats::text from machine_telemetry_hot where machine_id = mid)); end if;
  -- an older queued sample never replaces the newer one
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', t0 - interval '1 hour', 'temperature_c', 1)));
  if (select temperature_c = 970 from machine_live_state where machine_id = mid) then passed := passed + 1; else failed := failed || 'old sample replaced new'; end if;

  -- clear, then the same alarm again: two new rows; active follows the newest
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(jsonb_build_object('at', t0 + interval '20 sec', 'message', 'No Alarm', 'cleared', true))));
  if (select active_alarm is null from machine_live_state where machine_id = mid) then passed := passed + 1; else failed := failed || 'not cleared'; end if;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(jsonb_build_object('at', t0 + interval '30 sec', 'message', 'CH4 Inlet Pressure LO,', 'cleared', false))));
  if (select count(*) from machine_alarms where machine_id = mid) = 3 and (select active_alarm is not null from machine_live_state where machine_id = mid) then passed := passed + 1; else failed := failed || 'transitions'; end if;

  -- rollup and prune: two old minutes of one hour become one row; the second run changes nothing; a late minute is merged in
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats) values
    (other, old, 'f', 1, 30, 30, '{"temperature_c":[900,890,910,30]}'), (other, old + interval '1 min', 'f', 31, 40, 10, '{"temperature_c":[940,880,950,10]}'),
    (other, t0, 'f', 41, 42, 2, '{"temperature_c":[1,1,1,2]}');
  if telemetry_rollup_and_prune() = 2 and telemetry_rollup_and_prune() = 0 then passed := passed + 1; else failed := failed || 'prune count'; end if;
  if (select samples = 40 and stats->'temperature_c' = '[910,880,950,40]'::jsonb from machine_telemetry_rollup where machine_id = other and hour_at = old)
     and (select count(*) from machine_telemetry_hot where machine_id = other) = 1 then passed := passed + 1;
  else failed := failed || ('rollup ' || coalesce((select samples || ' ' || stats::text from machine_telemetry_rollup where machine_id = other), 'none')); end if;
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats) values
    (other, old + interval '2 min', 'f', 43, 52, 10, '{"temperature_c":[960,960,970,10]}');
  perform telemetry_rollup_and_prune();
  if (select samples = 50 and stats->'temperature_c' = '[920,880,970,50]'::jsonb from machine_telemetry_rollup where machine_id = other and hour_at = old) then passed := passed + 1; else failed := failed || 'late merge'; end if;
  -- ingest runs the prune by itself, at most once an hour; a replayed old point is not counted twice
  update telemetry_maintenance set last_prune_at = now() - interval '2 hours';
  perform telemetry_register_key('ZZ02', repeat('u', 64));
  perform telemetry_ingest(skey, repeat('u', 64), jsonb_build_object('points', jsonb_build_array(pg_temp.pt(old, 1, 30, 900), pg_temp.pt(old - interval '5 hours', 1, 5, 800))));
  if (select samples from machine_telemetry_rollup where machine_id = other and hour_at = old) = 50
     and exists (select 1 from machine_telemetry_rollup where machine_id = other and hour_at = old - interval '5 hours')
     and (select last_prune_at > now() - interval '1 minute' from telemetry_maintenance) then passed := passed + 1; else failed := failed || 'auto prune'; end if;

  -- reads: only with a signed-in person
  perform set_config('request.jwt.claims', json_build_object('sub', u1)::text, true); perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.headers', '{}', true);
  if telemetry_live() = '[]'::jsonb and pg_temp.err(format('select telemetry_trend(%L)', mid)) like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || 'read without sign-in'; end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_me)::text, true);
  r := telemetry_live();
  if (select count(*) from jsonb_array_elements(r) x where x->>'code' = 'ZZ01' and jsonb_array_length(x->'alarms') = 3) = 1 then passed := passed + 1; else failed := failed || ('live ' || r::text); end if;
  if jsonb_array_length(telemetry_trend(mid, 24)->'points') = 1 and telemetry_trend(other, 200)->>'step' = 'hour' and jsonb_array_length(telemetry_trend(other, 200)->'points') = 3
    then passed := passed + 1; else failed := failed || ('trend ' || telemetry_trend(other, 200)::text); end if;
  if jsonb_array_length(telemetry_alarm_history(mid, 2)) = 2 then passed := passed + 1; else failed := failed || 'history'; end if;

  -- gases: the Owner gets them; operator, Shift Incharge and Admin get null, live and in every trend (48 h points and hourly)
  update machine_telemetry_hot set stats = stats || '{"ch4":[25,25,25,1],"n2":[2,2,2,1],"co2":[1,1,1,1],"ar":[3,3,3,1],"h2":[500,500,500,1]}' where machine_id = mid;
  update machine_telemetry_rollup set stats = stats || '{"ch4":[25,25,25,1],"ar":[3,3,3,1]}' where machine_id = other;
  foreach who in array array[s_me, s_inc, s_adm] loop
    perform set_config('request.headers', json_build_object('x-person-session', who)::text, true);
    r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
    if r ? 'ch4' and r->>'ch4' is null and r->>'n2' is null and r->>'co2' is null and r->>'ar' is null and r->>'h2' = '500'
      then passed := passed + 1; else failed := failed || ('gases in live ' || r::text); end if;
    t := (telemetry_trend(mid, 24) || telemetry_trend(mid, 200))::text || telemetry_trend(other, 200)::text;
    if t !~ '"(ch4|n2|co2|ar)"' and telemetry_trend(mid, 24)::text ~ '"h2"' then passed := passed + 1; else failed := failed || ('gases in trend ' || t); end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', u2)::text, true); perform set_config('request.jwt.claim.sub', u2::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_boss)::text, true);
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->>'ch4' = '25' and r->>'n2' = '2' and r->>'co2' = '1' and r->>'ar' = '3' and telemetry_trend(mid, 24)::text ~ '"ch4"' and telemetry_trend(other, 200)::text ~ '"ar"'
    then passed := passed + 1; else failed := failed || ('owner gases ' || r::text); end if;

  -- grants: a signed-in phone reaches only the four app functions, and no table
  foreach t in array array['telemetry_set_server_key(text)', 'telemetry_register_key(text,text)', 'telemetry_rollup_and_prune()', 'telemetry_may_read(uuid)', 'telemetry_hidden()'] loop
    if not has_function_privilege('authenticated', 'public.' || t, 'execute') then passed := passed + 1; else failed := failed || ('granted ' || t); end if;
  end loop;
  if not has_function_privilege('anonymous', 'public.telemetry_ingest(text,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.telemetry_live()', 'execute')
    then passed := passed + 1; else failed := failed || 'anonymous may call'; end if;
  foreach t in array array['telemetry_server_key', 'machine_telemetry_keys', 'machine_live_state', 'machine_telemetry_hot', 'machine_telemetry_rollup', 'machine_alarms', 'telemetry_maintenance'] loop
    if not has_table_privilege('authenticated', 'public.' || t, 'select') and (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
      then passed := passed + 1; else failed := failed || ('table ' || t); end if;
  end loop;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

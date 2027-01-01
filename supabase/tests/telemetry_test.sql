-- 0187: live telemetry. Keys, grants, ingest, resend safety, alarm transitions, rollup + prune twice, reads. 0198: recipe + % check.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); dev uuid; mine uuid; me uuid; s_me uuid := gen_random_uuid();
  mid uuid; other uuid; boss uuid; s_boss uuid := gen_random_uuid(); adm uuid; s_adm uuid := gen_random_uuid(); inc uuid; s_inc uuid := gen_random_uuid(); who uuid; skey text := repeat('s', 40); tok text := repeat('t', 64); r jsonb; passed int := 0; failed text[] := '{}';
  t0 timestamptz := date_trunc('minute', now()) - interval '2 minutes';
  old timestamptz := date_trunc('hour', now() - interval '60 hours');
  p jsonb; t text; cyc uuid; bat uuid;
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
  -- 0193: gases and recipe need the Owner's 6 h Authenticator unlock on this phone (owner_totp_test.sql tests the unlock itself)
  insert into owner_recipe_unlocks(person_id, device_id, unlocked_at, unlocked_until) values (boss, mine, now(), now() + interval '6 hours');
  insert into machines(code, site_id) values ('ZZ01', masma) returning id into mid;
  insert into machines(code, site_id) values ('ZZ02', masma) returning id into other;
  delete from telemetry_server_key; delete from telemetry_maintenance;

  create or replace function pg_temp.err(q text) returns text language plpgsql as $f$
  begin execute q; return 'no error'; exception when others then return sqlerrm; end $f$;
  create or replace function pg_temp.pt(at timestamptz, a int, b int, temp numeric) returns jsonb language sql as $f$
    select jsonb_build_object('at', at, 'first_serial', a, 'last_serial', b, 'n', b - a + 1,
      'stats', jsonb_build_object('temperature_c', jsonb_build_array(temp, temp - 1, temp + 1, b - a + 1)), 'latest', jsonb_build_object('temperature_c', temp)) $f$;

  create or replace function pg_temp.al(at timestamptz, label text, category text default 'cooling', utility boolean default false) returns jsonb language sql as $f$
    select jsonb_build_object('at', at, 'cleared', false, 'items', jsonb_build_array(jsonb_build_object('label', label, 'category', category, 'utility', utility))) $f$;
  create or replace function pg_temp.ok_(at timestamptz) returns jsonb language sql as $f$ select jsonb_build_object('at', at, 'cleared', true, 'items', '[]'::jsonb) $f$;

  p := jsonb_build_object('source_file', 'ZZ01_run', 'sample', jsonb_build_object('at', t0, 'temperature_c', 970, 'fp_w', 7900, 'h2', 500, 'ch4', 25, 'n2', 2, 'co2', 1, 'ar', 3, 'valves', '{"V1":1}'::jsonb),
    'points', jsonb_build_array(pg_temp.pt(t0, 1, 30, 970)), 'alarms', jsonb_build_array(
      pg_temp.ok_(t0 - interval '10 min'), pg_temp.al(t0, 'CH4 Inlet Pressure LO', 'utility', true), pg_temp.al(t0 + interval '5 sec', 'CH4 Inlet Pressure LO', 'utility', true)));

  -- not armed, wrong keys
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, tok, p)) like 'TELEMETRY_NOT_CONFIGURED%' then passed := passed + 1; else failed := failed || 'no server key'::text; end if;
  if pg_temp.err('select telemetry_set_server_key(''short'')') like 'KEY_TOO_SHORT%' then passed := passed + 1; else failed := failed || 'short key'::text; end if;
  perform telemetry_set_server_key(skey); perform telemetry_register_key('zz01', tok);
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', repeat('x', 40), tok, p)) like 'TELEMETRY_SERVER_ONLY%' then passed := passed + 1; else failed := failed || 'wrong server key'::text; end if;
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, repeat('x', 64), p)) like 'BAD_TOKEN%' then passed := passed + 1; else failed := failed || 'wrong token'::text; end if;
  if pg_temp.err(format('select telemetry_ingest(%L, %L, %L)', skey, tok, p || '{"machine":"ZZ02"}')) like 'MACHINE_MISMATCH%' then passed := passed + 1; else failed := failed || 'mismatch'::text; end if;
  if not exists (select 1 from machine_telemetry_keys where token_sha256 = tok) then passed := passed + 1; else failed := failed || 'token stored in clear'::text; end if;

  r := telemetry_ingest(skey, tok, p);
  if r->>'machine' = 'ZZ01' and r->>'points' = '1' and r->>'alarms' = '1' then passed := passed + 1; else failed := failed || ('ingest ' || r::text); end if;
  if (select (temperature_c, fp_w) = (970, 7900) from machine_live_state where machine_id = mid)
     and (select (occurrences, idle, last_seen_at - started_at) = (2, true, interval '5 sec') from machine_alarms where machine_id = mid)
    then passed := passed + 1; else failed := failed || 'live row / idle episode'::text; end if;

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
  if (select temperature_c = 970 from machine_live_state where machine_id = mid) then passed := passed + 1; else failed := failed || 'old sample replaced new'::text; end if;

  -- "No Alarm" closes the episode; the same text later is a new one; a resend of the old lines adds nothing
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.ok_(t0 + interval '20 sec'))));
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.al(t0 + interval '30 sec', 'CH4 Inlet Pressure LO', 'utility', true))));
  r := telemetry_ingest(skey, tok, p);
  if r->>'alarms' = '0' and (select count(*) from machine_alarms where machine_id = mid) = 2
     and (select count(*) from machine_alarms where machine_id = mid and cleared_at is null) = 1 then passed := passed + 1; else failed := failed || ('episodes ' || r::text); end if;

  -- rollup and prune: two old minutes of one hour become one row; the second run changes nothing; a late minute is merged in
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats) values
    (other, old, 'f', 1, 30, 30, '{"temperature_c":[900,890,910,30]}'), (other, old + interval '1 min', 'f', 31, 40, 10, '{"temperature_c":[940,880,950,10]}'),
    (other, t0, 'f', 41, 42, 2, '{"temperature_c":[1,1,1,2]}');
  if telemetry_rollup_and_prune() = 2 and telemetry_rollup_and_prune() = 0 then passed := passed + 1; else failed := failed || 'prune count'::text; end if;
  if (select samples = 40 and stats->'temperature_c' = '[910,880,950,40]'::jsonb from machine_telemetry_rollup where machine_id = other and hour_at = old)
     and (select count(*) from machine_telemetry_hot where machine_id = other) = 1 then passed := passed + 1;
  else failed := failed || ('rollup ' || coalesce((select samples || ' ' || stats::text from machine_telemetry_rollup where machine_id = other), 'none')); end if;
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats) values
    (other, old + interval '2 min', 'f', 43, 52, 10, '{"temperature_c":[960,960,970,10]}');
  perform telemetry_rollup_and_prune();
  if (select samples = 50 and stats->'temperature_c' = '[920,880,970,50]'::jsonb from machine_telemetry_rollup where machine_id = other and hour_at = old) then passed := passed + 1; else failed := failed || 'late merge'::text; end if;
  -- ingest runs the prune by itself, at most once an hour; a replayed old point is not counted twice
  update telemetry_maintenance set last_prune_at = now() - interval '2 hours';
  perform telemetry_register_key('ZZ02', repeat('u', 64));
  perform telemetry_ingest(skey, repeat('u', 64), jsonb_build_object('points', jsonb_build_array(pg_temp.pt(old, 1, 30, 900), pg_temp.pt(old - interval '5 hours', 1, 5, 800))));
  if (select samples from machine_telemetry_rollup where machine_id = other and hour_at = old) = 50
     and exists (select 1 from machine_telemetry_rollup where machine_id = other and hour_at = old - interval '5 hours')
     and (select last_prune_at > now() - interval '1 minute' from telemetry_maintenance) then passed := passed + 1; else failed := failed || 'auto prune'::text; end if;
  -- water flows and temperatures are kept per point too: a short dip and a spike stay in the hourly min / max for good
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats) values
    (other, old - interval '8 hours', 'f', 61, 90, 30, '{"mw_flow":[5,4.9,5.2,30],"mw_head_c":[28,27,29,30],"temperature_c":[950,940,960,30]}'),
    (other, old - interval '8 hours' + interval '1 min', 'f', 91, 120, 30, '{"mw_flow":[4.8,0.4,5.1,30],"mw_head_c":[31,28,66,30],"temperature_c":[950,700,1150,30]}');
  update telemetry_maintenance set last_prune_at = now() - interval '2 hours';
  perform telemetry_ingest(skey, repeat('u', 64), '{}'::jsonb);   -- a bare heartbeat is enough to run the prune
  if (select (stats->'mw_flow'->>1)::numeric = 0.4 and (stats->'mw_head_c'->>2)::numeric = 66 and (stats->'temperature_c'->>1)::numeric = 700 and (stats->'temperature_c'->>2)::numeric = 1150
        from machine_telemetry_rollup where machine_id = other and hour_at = old - interval '8 hours')
     and not exists (select 1 from machine_telemetry_hot where bucket_at < date_trunc('hour', now() - interval '48 hours')) then passed := passed + 1; else failed := failed || 'water min max'::text; end if;
  delete from machine_telemetry_rollup where machine_id = other and hour_at = old - interval '8 hours';

  -- reads: only with a signed-in person
  perform set_config('request.jwt.claims', json_build_object('sub', u1)::text, true); perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.headers', '{}', true);
  if telemetry_live() = '[]'::jsonb and pg_temp.err(format('select telemetry_trend(%L)', mid)) like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || 'read without sign-in'::text; end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_me)::text, true);
  r := telemetry_live();
  if (select count(*) from jsonb_array_elements(r) x where x->>'code' = 'ZZ01' and jsonb_array_length(x->'alarms_now') = 0) = 1 then passed := passed + 1; else failed := failed || ('idle shown as firing ' || r::text); end if;
  if jsonb_array_length(telemetry_trend(mid, 24)->'points') = 1 and telemetry_trend(other, 200)->>'step' = 'hour' and jsonb_array_length(telemetry_trend(other, 200)->'points') = 3
    then passed := passed + 1; else failed := failed || ('trend ' || telemetry_trend(other, 200)::text); end if;
  if jsonb_array_length(telemetry_alarm_history(mid, 1)->'episodes') = 1 and telemetry_alarm_history(mid)->'top' = '[]'::jsonb then passed := passed + 1; else failed := failed || 'history'::text; end if;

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

  -- ── 0198: the recipe the PC's collector names, and each gas against its set point ──
  -- % and status for everyone; CH4 / N2 / CO2 / Ar numbers and set points for an unlocked Owner only
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', t0 + interval '1 sec', 'temperature_c', 970,
    'h2', 500, 'ch4', 25, 'n2', 2, 'co2', 0.2, 'ar', 3, 'detected_recipe_name', 'k1', 'h2_sp', 495, 'ch4_sp', 24, 'n2_sp', 3, 'co2_sp', 0, 'ar_sp', 3)));
  for who in select unnest(array[s_me, s_inc, s_adm, s_boss]) loop
    perform set_config('request.jwt.claims', json_build_object('sub', case when who = s_boss then u2 else u1 end)::text, true);
    perform set_config('request.jwt.claim.sub', (case when who = s_boss then u2 else u1 end)::text, true);
    perform set_config('request.headers', json_build_object('x-person-session', who)::text, true);
    -- the last pass is the Owner with the unlock gone: exactly what everyone else gets
    if who = s_boss then delete from owner_recipe_unlocks where person_id = boss; end if;
    r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
    if r->>'detected_recipe' = 'k1' and r->'gas_check' = '{"h2":{"diff":1.0,"status":"ok"},"ch4":{"diff":4.2,"status":"drift"},"n2":{"diff":-33.3,"status":"alert"},"co2":{"status":"off"},"ar":{"diff":0.0,"status":"ok"}}'::jsonb
      then passed := passed + 1; else failed := failed || ('recipe check ' || r::text); end if;
    if r ?& array['ch4', 'n2', 'co2', 'ar', 'ch4_sp', 'n2_sp', 'co2_sp', 'ar_sp'] and coalesce(r->>'ch4', r->>'n2', r->>'co2', r->>'ar', r->>'ch4_sp', r->>'n2_sp', r->>'co2_sp', r->>'ar_sp') is null
       and r->>'h2_sp' = '495' then passed := passed + 1; else failed := failed || ('set points leak ' || r::text); end if;
  end loop;
  insert into owner_recipe_unlocks(person_id, device_id, unlocked_at, unlocked_until) values (boss, mine, now(), now() + interval '6 hours');
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->>'ch4' = '25' and r->>'ch4_sp' = '24' and r->>'n2_sp' = '3' and r->>'co2_sp' = '0' and r->>'ar_sp' = '3' and r->'gas_check'->'ch4'->>'status' = 'drift'
    then passed := passed + 1; else failed := failed || ('owner set points ' || r::text); end if;
  -- a set point of 0: Off while nothing flows (idle noise too), Alert with no % when gas does (a stuck or leaking MFC)
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', t0 + interval '1500 msec', 'h2', 3, 'ch4', 0.4, 'n2', 0.5, 'co2', 12, 'ar', 0,
    'detected_recipe_name', 'k1', 'h2_sp', 0, 'ch4_sp', 0, 'n2_sp', 0, 'co2_sp', 0, 'ar_sp', 0)));
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->'gas_check' = '{"h2":{"status":"off"},"ch4":{"status":"off"},"n2":{"status":"alert"},"co2":{"status":"alert"},"ar":{"status":"off"}}'::jsonb
    then passed := passed + 1; else failed := failed || ('leak ' || r::text); end if;
  -- "Manual / Custom" has no set points: a name and no check. An older collector sends neither.
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', t0 + interval '2 sec', 'h2', 500, 'ch4', 90, 'detected_recipe_name', 'Manual / Custom')));
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->>'detected_recipe' = 'Manual / Custom' and r->'gas_check' = '{}'::jsonb and r->>'ch4_sp' is null then passed := passed + 1; else failed := failed || ('manual ' || r::text); end if;
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', t0 + interval '3 sec', 'h2', 500, 'ch4', 25)));
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->>'detected_recipe' is null and r->>'gas_check' is null and r->>'h2_sp' is null then passed := passed + 1; else failed := failed || ('old collector ' || r::text); end if;
  if not has_function_privilege('authenticated', 'public.telemetry_gas_check(numeric,numeric,numeric)', 'execute') then passed := passed + 1; else failed := failed || 'gas check granted'::text; end if;

  -- ── escalation: ZZ01 runs a cycle now (ZZ02 does not) ──
  delete from machine_alarms where machine_id in (mid, other);
  select id into bat from recipes where deleted_at is null limit 1;
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, loaded_at) values (gen_random_uuid(), 'TEST-TEL', mid, masma, bat, now()) returning id into bat;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at) values (gen_random_uuid(), bat, mid, masma, 1, 'batch', now() - interval '1 day', now()) returning id into cyc;
  insert into machine_state(machine_id, state, batch_id, cycle_id) values (mid, 'operational', bat, cyc)
    on conflict (machine_id) do update set state = 'operational', batch_id = bat, cycle_id = cyc;
  update machine_live_state set rotary_pump = 'ON', received_at = now() where machine_id in (mid, other);
  -- a fresh alarm: shown on the machine, not yet on the desk
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.al(now() - interval '3 min', 'MW Head Water Temp High'))));
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if jsonb_array_length(r->'alarms_now') = 1 and telemetry_desk() = '[]'::jsonb and r->>'recipe' is not null then passed := passed + 1; else failed := failed || ('transient ' || telemetry_desk()::text || r::text); end if;
  -- cleared under 10 minutes: gone from the screen at once
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.ok_(now() - interval '2 min'))));
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if r->'alarms_now' = '[]'::jsonb and telemetry_desk() = '[]'::jsonb then passed := passed + 1; else failed := failed || 'transient stays'::text; end if;
  -- three episodes within the hour: recurring, one row for the category
  delete from machine_alarms where machine_id = mid;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(
    pg_temp.al(now() - interval '44 min', 'MW Head Water Temp High'), pg_temp.ok_(now() - interval '43 min'),
    pg_temp.al(now() - interval '30 min', 'MW Head Water Temp High'), pg_temp.ok_(now() - interval '29 min'),
    pg_temp.al(now() - interval '5 min', 'MW Head Water Temp High'), pg_temp.ok_(now() - interval '4 min'))));
  r := telemetry_desk();
  if jsonb_array_length(r) = 1 and r->0->>'count' = '3' and (r->0->>'window_min')::int between 44 and 45 and r->0->>'minutes' is null and r->0->>'category' = 'cooling'
    then passed := passed + 1; else failed := failed || ('recurring ' || r::text); end if;
  if telemetry_alarm_history(mid)->'top' = '[{"label":"MW Head Water Temp High","n":3}]'::jsonb then passed := passed + 1; else failed := failed || 'top recurring'::text; end if;
  -- acknowledged: gone; a single new one does not bring it back
  perform telemetry_alarm_ack(mid, 'cooling');
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.al(now() + interval '1 sec', 'MW Head Water Temp High'), pg_temp.ok_(now() + interval '2 sec'))));
  if telemetry_desk() = '[]'::jsonb then passed := passed + 1; else failed := failed || ('ack ' || telemetry_desk()::text); end if;
  -- persistent: open 18 minutes on a running machine; not on a stopped one, not while the PC was last heard 2 minutes in
  delete from machine_alarms where machine_id = mid; delete from machine_alarm_acks;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.al(now() - interval '18 min', 'Chamber Water Flow Low', 'cooling', true))));
  r := telemetry_desk();
  if jsonb_array_length(r) = 1 and r->0->>'minutes' = '18' and r->0->>'count' is null then passed := passed + 1; else failed := failed || ('persistent ' || r::text); end if;
  update machine_live_state set received_at = now() - interval '16 min' where machine_id = mid;
  if telemetry_desk() = '[]'::jsonb then passed := passed + 1; else failed := failed || 'persistent past last heard'::text; end if;
  -- a pump that trips mid-run quiets nothing; only a cycle that is over does
  update machine_live_state set received_at = now(), rotary_pump = 'OFF' where machine_id = mid;
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if jsonb_array_length(telemetry_desk()) = 1 and jsonb_array_length(r->'alarms_now') = 1 then passed := passed + 1; else failed := failed || 'pump off silenced'::text; end if;
  update cycles set shutdown_at = now() where id = cyc;
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if telemetry_desk() = '[]'::jsonb and r->'alarms_now' = '[]'::jsonb then passed := passed + 1; else failed := failed || 'stopped cycle escalated'::text; end if;
  update cycles set shutdown_at = null where id = cyc;
  -- a name a newer line leaves out is over at that line; one it still names goes on; a replayed older line reopens nothing
  delete from machine_alarms where machine_id = mid;
  p := jsonb_build_object('alarms', jsonb_build_array(
    jsonb_build_object('at', now() - interval '20 min', 'cleared', false, 'items', jsonb_build_array(
      jsonb_build_object('label', 'A', 'category', 'gas', 'utility', false), jsonb_build_object('label', 'B', 'category', 'gas', 'utility', false))),
    pg_temp.al(now() - interval '15 min', 'A', 'gas')));
  perform telemetry_ingest(skey, tok, p); perform telemetry_ingest(skey, tok, p);
  if (select count(*) from machine_alarms where machine_id = mid) = 2
     and (select cleared_at - started_at = interval '5 min' from machine_alarms where machine_id = mid and label = 'B')
     and (select cleared_at is null from machine_alarms where machine_id = mid and label = 'A') then passed := passed + 1; else failed := failed || 'dropped name'::text; end if;
  -- the log's groups take turns a second apart: each stays one episode; "No Alarm" is final even if the name is straight back
  delete from machine_alarms where machine_id = mid;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(
    pg_temp.al(now() - interval '10 min', 'A', 'gas'), pg_temp.al(now() - interval '5 min', 'B', 'gas'),
    pg_temp.al(now() - interval '5 min' + interval '1 sec', 'A', 'gas'), pg_temp.al(now() - interval '5 min' + interval '2 sec', 'B', 'gas'))));
  if (select count(*) from machine_alarms where machine_id = mid) = 2 and (select cleared_at is null from machine_alarms where machine_id = mid and label = 'B')
    then passed := passed + 1; else failed := failed || 'groups taking turns'::text; end if;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(
    pg_temp.ok_(now() - interval '2 min'), pg_temp.al(now() - interval '2 min' + interval '1 sec', 'B', 'gas'))));
  if (select count(*) from machine_alarms where machine_id = mid and label = 'B') = 2 then passed := passed + 1; else failed := failed || 'reopened after No Alarm'::text; end if;
  delete from machine_alarms where machine_id = mid;
  perform telemetry_ingest(skey, tok, jsonb_build_object('alarms', jsonb_build_array(pg_temp.al(now() - interval '18 min', 'Chamber Water Flow Low', 'cooling', true))));
  -- idle utility flapping on the stopped ZZ02 is logged and never counted
  perform telemetry_ingest(skey, repeat('u', 64), jsonb_build_object('alarms', jsonb_build_array(
    pg_temp.al(now() - interval '30 min', 'CDA Air Low', 'utility', true), pg_temp.ok_(now() - interval '29 min'),
    pg_temp.al(now() - interval '20 min', 'CDA Air Low', 'utility', true), pg_temp.ok_(now() - interval '19 min'),
    pg_temp.al(now() - interval '10 min', 'CDA Air Low', 'utility', true), pg_temp.ok_(now() - interval '9 min'))));
  if telemetry_desk()::text !~ 'ZZ02' and (select count(*) from machine_alarms where machine_id = other and idle) = 3 then passed := passed + 1; else failed := failed || 'idle escalated'::text; end if;
  -- the desk and Acknowledge: Admin and Owner only; the recipe: Owner only
  update machine_live_state set rotary_pump = 'ON' where machine_id = mid;
  perform set_config('request.jwt.claims', json_build_object('sub', u1)::text, true); perform set_config('request.jwt.claim.sub', u1::text, true);
  foreach who in array array[s_me, s_inc] loop
    perform set_config('request.headers', json_build_object('x-person-session', who)::text, true);
    r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
    if telemetry_desk() = '[]'::jsonb and pg_temp.err(format('select telemetry_alarm_ack(%L, %L)', mid, 'cooling')) like 'NOT_ALLOWED%' and r->>'recipe' is null
      then passed := passed + 1; else failed := failed || 'desk open to floor'::text; end if;
  end loop;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZZ01');
  if jsonb_array_length(telemetry_desk()) = 1 and r->>'recipe' is null then passed := passed + 1; else failed := failed || 'admin desk'::text; end if;

  -- grants: a signed-in phone reaches only the app functions, and no table
  foreach t in array array['telemetry_set_server_key(text)', 'telemetry_register_key(text,text)', 'telemetry_rollup_and_prune()', 'telemetry_may_read(uuid)', 'telemetry_hidden()', 'telemetry_running(uuid)', 'telemetry_boss()'] loop
    if not has_function_privilege('authenticated', 'public.' || t, 'execute') then passed := passed + 1; else failed := failed || ('granted ' || t); end if;
  end loop;
  if not has_function_privilege('anonymous', 'public.telemetry_ingest(text,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.telemetry_live()', 'execute')
    then passed := passed + 1; else failed := failed || 'anonymous may call'::text; end if;
  foreach t in array array['telemetry_server_key', 'machine_telemetry_keys', 'machine_live_state', 'machine_telemetry_hot', 'machine_telemetry_rollup', 'machine_alarms', 'machine_alarm_acks', 'telemetry_maintenance'] loop
    if not has_table_privilege('authenticated', 'public.' || t, 'select') and (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
      then passed := passed + 1; else failed := failed || ('table ' || t); end if;
  end loop;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

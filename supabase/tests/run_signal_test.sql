-- 0200: PLC run hours, the chart series and the Run Feed signals, and who may see a gas value in any of them.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); dev uuid; mine uuid;
  me uuid; adm uuid; inc uuid; boss uuid; s_me uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_inc uuid := gen_random_uuid(); s_boss uuid := gen_random_uuid();
  who uuid; mid uuid; manual_ uuid; trip_ uuid; ramp_ uuid; ba uuid := gen_random_uuid(); bm uuid := gen_random_uuid(); cy uuid := gen_random_uuid(); cm uuid := gen_random_uuid();
  s timestamptz := date_trunc('hour', now()) - interval '70 hours'; last_ timestamptz := date_trunc('minute', now()) - interval '1 minute';
  skey text := repeat('s', 40); tok text := repeat('t', 64); r jsonb; h jsonb; t text; want numeric; passed int := 0; failed text[] := '{}';
begin
  insert into people(name, role, home_site_id) values ('TEST Me', 'operator', masma) returning id into me;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into boss;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into inc;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u1, masma, 'TEST sig phone', 'shared', 'lab', '{operator,supervisor,admin}') returning id into dev;
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u2, masma, 'TEST owner phone', 'personal', 'lab', boss) returning id into mine;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_me, me, dev, now() + interval '1 hour'), (s_adm, adm, dev, now() + interval '1 hour'),
    (s_inc, inc, dev, now() + interval '1 hour'), (s_boss, boss, mine, now() + interval '1 hour');
  insert into machines(code, site_id) values ('ZY01', masma) returning id into mid;
  insert into machines(code, site_id) values ('ZY02', masma) returning id into manual_;
  insert into machines(code, site_id) values ('ZY03', masma) returning id into trip_;
  insert into machines(code, site_id) values ('ZY04', masma) returning id into ramp_;
  delete from telemetry_server_key; delete from telemetry_maintenance;

  -- one minute of the log: [avg, min, max, n] per value
  create or replace function pg_temp.v(x numeric) returns jsonb language sql as $f$ select jsonb_build_array(x, x, x, 1) $f$;
  create or replace function pg_temp.min_(temp numeric, fp numeric, ch4 numeric, rp numeric, drift numeric, flow numeric, cda numeric) returns jsonb language sql as $f$
    select jsonb_build_object('temperature_c', pg_temp.v(temp), 'fp_w', pg_temp.v(fp), 'rp_w', pg_temp.v(rp), 'pres_chamber_torr', pg_temp.v(100), 'h2', pg_temp.v(500),
      'ch4', pg_temp.v(ch4), 'n2', pg_temp.v(2), 'co2', pg_temp.v(1), 'ar', pg_temp.v(3), 'ch4_drift', pg_temp.v(drift), 'chamber_flow', pg_temp.v(flow), 'cda_bar', pg_temp.v(cda)) $f$;

  -- ZY01: off, H2 plasma 2 h before the start, growth from s, with a temperature step, a reflected-power spike, a CH4 drift, a water
  -- dip, low CDA, an hour of H2 only, and a later spike that stays in the minutes
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats)
  select mid, m, 'f', 1, 1, 1, pg_temp.min_(
      case when m < s then 800 when m >= s + interval '5 hours' then 980 else 950 end,
      case when m < s - interval '2 hours' then 0 else 5000 end,
      case when m < s or (m >= s + interval '20 hours' and m < s + interval '21 hours') then 0
           when m >= s + interval '12 hours' and m < s + interval '12 hours 5 minutes' then 27.77 else 25 end,
      case when (m >= s + interval '10 hours' and m < s + interval '10 hours 2 minutes') or (m >= s + interval '40 hours' and m < s + interval '40 hours 3 minutes') then 260 else 100 end,
      case when m >= s + interval '12 hours' and m < s + interval '12 hours 5 minutes' then 11.1 else 0 end,
      case when m >= s + interval '14 hours' and m < s + interval '14 hours 1 minute' then 7 else 10 end,
      case when m >= s + interval '16 hours' and m < s + interval '16 hours 3 minutes' then 5.0 else 6.2 end)
  from generate_series(s - interval '3 hours', last_, interval '1 minute') m;
  insert into machine_live_state(machine_id, sample_at) values (mid, last_), (trip_, last_), (ramp_, last_);

  insert into batches(id, site_id, loaded_at) values (ba, masma, s - interval '3 hours'), (bm, masma, s - interval '3 hours');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, status, start_at, input_type, start_entered_at) values
    (cy, ba, mid, masma, 1, 'running', s, 'chocolate', now()), (cm, bm, manual_, masma, 1, 'running', s, 'chocolate', now());
  update machine_state set state = 'operational', cycle_id = cy, batch_id = ba where machine_id = mid;
  if not found then insert into machine_state(machine_id, state, cycle_id, batch_id) values (mid, 'operational', cy, ba); end if;

  -- ── hours: from the machine when covered, the segments otherwise ──
  want := round((extract(epoch from last_ + interval '1 minute' - s) / 3600)::numeric - 1, 3);
  h := cycle_plc_hours(cy);
  if (h->>'treatment_h')::numeric = 1 and abs((h->>'growth_h')::numeric - want) <= 0.002 and abs((h->>'total_h')::numeric - want - 1) <= 0.002
    then passed := passed + 1; else failed := failed || ('plc hours ' || coalesce(h::text, 'null') || ' want ' || want); end if;
  if cycle_deposition_hours(cy) = (h->>'growth_h')::numeric then passed := passed + 1; else failed := failed || 'deposition is not the growth hours'::text; end if;
  if cycle_plc_hours(cm) is null and cycle_deposition_hours(cm) = cycle_manual_hours(cm) and cycle_manual_hours(cm) >= 69.9
    then passed := passed + 1; else failed := failed || 'manual fallback'::text; end if;

  -- prune: minutes older than 48 h become hours that still know what they held, and their signals are kept
  perform telemetry_rollup_and_prune();
  h := cycle_plc_hours(cy);
  if (h->>'treatment_h')::numeric = 1 and abs((h->>'growth_h')::numeric - want) <= 0.01 then passed := passed + 1; else failed := failed || ('hours after prune ' || coalesce(h::text, 'null')); end if;
  if (select sum(h2_min) = 180 and bool_and(cover_min <= 60) from machine_telemetry_rollup where machine_id = mid) then passed := passed + 1; else failed := failed || 'rollup split'::text; end if;
  if exists (select 1 from machine_run_events where machine_id = mid and key = 'drift_ch4' and raw = 27.77)
     and exists (select 1 from machine_run_events where machine_id = mid and key = 'temp') then passed := passed + 1; else failed := failed || 'signals not kept'::text; end if;
  perform telemetry_rollup_and_prune();

  -- minutes that arrive late for an hour rolled up before 0200: its coverage stays unknown; a counted hour adds up
  begin
    insert into machine_telemetry_rollup(machine_id, hour_at, samples, stats, cover_min) values (manual_, s, 40, '{}', null), (manual_, s + interval '1 hour', 10, '{}', 10);
    update machine_telemetry_rollup set h2_min = 0, growth_min = 10 where machine_id = manual_ and cover_min = 10;
    insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats)
    select manual_, s + hh * interval '1 hour' + mm * interval '1 minute', 'late', 1, 1, 1, pg_temp.min_(950, 5000, 25, 100, 0, 10, 6.2) from generate_series(0, 1) hh, generate_series(0, 4) mm;
    perform telemetry_rollup_and_prune();
    if (select cover_min is null and h2_min is null and growth_min is null and samples = 45 from machine_telemetry_rollup where machine_id = manual_ and hour_at = s)
      then passed := passed + 1; else failed := failed || 'late minutes made an old hour look covered'::text; end if;
    if (select cover_min = 15 and growth_min = 15 from machine_telemetry_rollup where machine_id = manual_ and hour_at = s + interval '1 hour')
      then passed := passed + 1; else failed := failed || 'late minutes not added to a counted hour'::text; end if;
    raise exception 'UNDO';
  exception when others then if sqlerrm <> 'UNDO' then raise; end if; end;

  -- a hole in the log: not covered, so the segments count
  begin
    delete from machine_telemetry_hot where machine_id = mid and bucket_at >= s + interval '30 hours' and bucket_at < s + interval '33 hours';
    if cycle_plc_hours(cy) is null and cycle_deposition_hours(cy) = cycle_manual_hours(cy) then passed := passed + 1; else failed := failed || 'gap not noticed'::text; end if;
    raise exception 'UNDO';
  exception when others then if sqlerrm <> 'UNDO' then raise; end if; end;

  -- ── signals: each once, nothing else ──
  perform set_config('request.jwt.claims', json_build_object('sub', u1)::text, true); perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_me)::text, true);
  r := run_signal(cy);
  select string_agg((e->>'kind') || ':' || (e->>'key'), ' ' order by e->>'at', e->>'kind', e->>'key') into t from jsonb_array_elements(r->'events') e;
  if t = 'plasma:on growth:on step:temp fault:rp fault:drift_ch4 fault:chamber_flow fault:cda growth:off growth:on fault:rp' then passed := passed + 1;
  else failed := failed || ('events ' || coalesce(t, 'none')); end if;
  if exists (select 1 from jsonb_array_elements(r->'events') e where e->>'key' = 'temp' and (e->>'from')::numeric = 950 and (e->>'to')::numeric = 980)
     and exists (select 1 from jsonb_array_elements(r->'events') e where e->>'key' = 'rp' and (e->>'peak')::numeric = 260
                   and (e->>'end')::timestamptz - (e->>'at')::timestamptz = interval '2 minutes')
     and exists (select 1 from jsonb_array_elements(r->'events') e where e->>'key' = 'drift_ch4' and (e->>'peak')::numeric = 11.1) then passed := passed + 1;
  else failed := failed || ('event values ' || (r->'events')::text); end if;
  if r->>'connected' = 'true' and r->>'stage' = 'growth' and (r->'hours'->>'treatment_h')::numeric = 1 and jsonb_array_length(r->'shifts') between 6 and 8
     and (r->'shifts'->1) ?& array['from', 'hours', 'temp_lo', 'temp_hi', 'fp', 'pres'] then passed := passed + 1; else failed := failed || ('run_signal ' || (r - 'events')::text); end if;

  -- two alarms a minute apart are one card; one an hour later is another; the idle bundle is none
  insert into machine_alarms(machine_id, label, category, utility, idle, started_at, last_seen_at, cleared_at) values
    (mid, 'MW Head Water Temp High', 'cooling', false, false, s + interval '24 hours', s + interval '24 hours', s + interval '24 hours 2 minutes'),
    (mid, 'CDA Air Low', 'utility', true, false, s + interval '24 hours 1 minute', s + interval '24 hours 1 minute', s + interval '24 hours 2 minutes'),
    (mid, 'Checksum Error', 'microwave', false, false, s + interval '26 hours', s + interval '26 hours', s + interval '26 hours 1 minute'),
    (mid, 'CH4 Inlet Pressure LO', 'utility', true, true, s + interval '28 hours', s + interval '28 hours', null);
  r := run_signal(cy);
  if jsonb_array_length(r->'alarms') = 2 and jsonb_array_length(r->'alarms'->0->'labels') = 2 then passed := passed + 1; else failed := failed || ('alarms ' || (r->'alarms')::text); end if;

  -- a manual machine: nothing from the PLC
  r := run_signal(cm);
  if r->>'connected' = 'false' and r->'events' = '[]'::jsonb and r->'hours' = 'null'::jsonb then passed := passed + 1; else failed := failed || ('manual run_signal ' || r::text); end if;

  -- ── gases: nobody but an unlocked Owner gets a CH4 / N2 / CO2 / Ar value, from the series, the signals, the shifts or the live rows ──
  delete from owner_recipe_unlocks where person_id = boss;
  foreach who in array array[s_me, s_inc, s_adm, s_boss] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case when who = s_boss then u2 else u1 end)::text, true);
    perform set_config('request.jwt.claim.sub', (case when who = s_boss then u2 else u1 end)::text, true);
    perform set_config('request.headers', json_build_object('x-person-session', who)::text, true);
    r := telemetry_series(mid, s - interval '3 hours');
    t := r::text;
    if t !~ '"(ch4|n2|co2|ar)"' and t ~ '"h2"' and t ~ '"ch4_drift"' and jsonb_array_length(r->'hours') > 10 and jsonb_array_length(r->'points') between 100 and 400
      then passed := passed + 1; else failed := failed || ('gases in series ' || left(t, 200)); end if;
    r := run_signal(cy);
    if r::text !~ '27\.77' and r::text !~ '"(ch4|n2|co2|ar)"' and not exists (select 1 from jsonb_array_elements(r->'events') e where e->>'raw' is not null)
      then passed := passed + 1; else failed := failed || ('gases in signals ' || (r->'events')::text); end if;
    r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZY01');
    if r->>'ch4' is null and r ? 'run_hours' and (r->'run_hours'->>'cycle_id')::uuid = cy then passed := passed + 1; else failed := failed || ('live ' || r::text); end if;
  end loop;
  insert into owner_recipe_unlocks(person_id, device_id, unlocked_at, unlocked_until) values (boss, mine, now(), now() + interval '6 hours');
  if telemetry_series(mid, s - interval '3 hours')::text ~ '"ch4"' and exists (select 1 from jsonb_array_elements(run_signal(cy)->'events') e where e->>'key' = 'drift_ch4' and (e->>'raw')::numeric = 27.77)
    then passed := passed + 1; else failed := failed || 'unlocked owner gets no gas'::text; end if;
  perform set_config('request.headers', '{}', true);
  begin perform run_signal(cy); failed := failed || 'run_signal without sign-in'::text; exception when others then
    if sqlerrm like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || sqlerrm; end if; end;
  begin perform telemetry_series(mid, s); failed := failed || 'series without sign-in'::text; exception when others then
    if sqlerrm like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || sqlerrm; end if; end;

  -- ── a sudden loss of power against a ramp-down ──
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats)
  select x.id, last_ - interval '3 hours' + make_interval(mins => i), 'f', 1, 1, 1,
         pg_temp.min_(900, case when i >= 90 then 0 when x.ramp and i >= 80 then 5000 - (i - 79) * 450 else 5000 end, 25, 100, 0, 10, 6.2)
    from (values (trip_, false), (ramp_, true)) x(id, ramp) cross join generate_series(0, 120) i;
  if exists (select 1 from telemetry_signals(trip_) where key = 'off_trip') and exists (select 1 from telemetry_signals(ramp_) where key = 'off_ramp')
     and not exists (select 1 from telemetry_signals(ramp_) where kind = 'step') then passed := passed + 1;
  else failed := failed || ('trip ' || (select string_agg(kind || ':' || key, ' ') from telemetry_signals(trip_)) || ' ramp ' || (select string_agg(kind || ':' || key, ' ') from telemetry_signals(ramp_))); end if;

  -- ── ingest keeps each gas's % from its set point, never the set point ──
  perform telemetry_set_server_key(skey); perform telemetry_register_key('ZY02', tok);
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', last_, 'h2', 500, 'ch4', 25, 'detected_recipe_name', 'k1', 'h2_sp', 500, 'ch4_sp', 24, 'co2_sp', 0),
    'points', jsonb_build_array(jsonb_build_object('at', last_, 'first_serial', 1, 'last_serial', 1, 'n', 1, 'stats', jsonb_build_object('h2', pg_temp.v(500), 'ch4', pg_temp.v(25.2), 'co2', pg_temp.v(1))))));
  if (select (stats->'ch4_drift'->>0)::numeric = 5 and (stats->'h2_drift'->>0)::numeric = 0 and not stats ? 'co2_drift' and stats::text !~ '_sp' from machine_telemetry_hot where machine_id = manual_)
    then passed := passed + 1; else failed := failed || ('drift ' || (select stats::text from machine_telemetry_hot where machine_id = manual_)); end if;

  -- ── grants ──
  foreach t in array array['telemetry_signals(uuid)', 'telemetry_runs(uuid,boolean)', 'cycle_plc_hours(uuid)', 'cycle_manual_hours(uuid)', 'telemetry_stage(uuid)',
      'telemetry_drift_stats(jsonb,jsonb)', 'telemetry_rollup_and_prune()', 'telemetry_hidden()'] loop
    if not has_function_privilege('authenticated', 'public.' || t, 'execute') then passed := passed + 1; else failed := failed || ('granted ' || t); end if;
  end loop;
  if has_function_privilege('authenticated', 'public.run_signal(uuid)', 'execute') and not has_function_privilege('anonymous', 'public.run_signal(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.telemetry_series(uuid,timestamptz,timestamptz)', 'execute')
     and not has_table_privilege('authenticated', 'public.machine_run_events', 'select') then passed := passed + 1; else failed := failed || 'grants'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

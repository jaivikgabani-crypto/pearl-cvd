-- 0201: plasma threshold by rated kW, a 5-minute PC, Treatment Run from the recipe, chamber open / closed, rollup on both cadences.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); dev uuid; me uuid; s_me uuid := gen_random_uuid();
  m6 uuid; m10 uuid; mnone uuid; five uuid; one uuid; rec uuid; door uuid; old_ uuid; c5 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); cr uuid := gen_random_uuid();
  s timestamptz := date_trunc('hour', now()) - interval '12 hours'; far timestamptz := date_trunc('hour', now()) - interval '70 hours';
  skey text := repeat('s', 40); tok text := repeat('p', 64); r jsonb; h jsonb; t text; b uuid; passed int := 0; failed text[] := '{}';
begin
  insert into people(name, role, home_site_id) values ('TEST Me', 'operator', masma) returning id into me;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u1, masma, 'TEST plc phone', 'shared', 'lab', '{operator}') returning id into dev;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_me, me, dev, now() + interval '1 hour');
  insert into machines(code, site_id, capacity_kw) values ('ZP06', masma, 6) returning id into m6;
  insert into machines(code, site_id, capacity_kw) values ('ZP10', masma, 10) returning id into m10;
  insert into machines(code, site_id) values ('ZP00', masma) returning id into mnone;
  insert into machines(code, site_id, capacity_kw) values ('ZP5M', masma, 10) returning id into five;
  insert into machines(code, site_id, capacity_kw) values ('ZP1M', masma, 10) returning id into one;
  insert into machines(code, site_id, capacity_kw) values ('ZPRC', masma, 10) returning id into rec;
  insert into machines(code, site_id, capacity_kw) values ('ZPDR', masma, 10) returning id into door;
  insert into machines(code, site_id, capacity_kw) values ('ZPOL', masma, 10) returning id into old_;
  delete from telemetry_server_key; delete from telemetry_maintenance;

  create or replace function pg_temp.st(fp numeric, ch4 numeric default 0, pres numeric default 100) returns jsonb language sql as $f$
    select jsonb_build_object('fp_w', jsonb_build_array(fp, fp, fp, 1), 'ch4', jsonb_build_array(ch4, ch4, ch4, 1),
      'pres_chamber_torr', jsonb_build_array(pres, pres, pres, 1), 'temperature_c', jsonb_build_array(900, 899, 901, 1)) $f$;
  -- one reading every `every` minutes from a up to (not with) b
  create or replace function pg_temp.fill(mid uuid, a timestamptz, b timestamptz, every int, stats jsonb, recipe text default null) returns void language sql as $f$
    insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats, recipe)
    select mid, x, 'f', 1, 1, case when every = 5 then 16 else 10 end, stats, recipe from generate_series(a, b - make_interval(mins => every), make_interval(mins => every)) x $f$;
  create or replace function pg_temp.cyc(cid uuid, mid uuid, a timestamptz, b timestamptz, site uuid) returns void language plpgsql as $f$
    declare bt uuid := gen_random_uuid(); begin
      insert into batches(id, site_id, loaded_at) values (bt, site, a);
      insert into cycles(id, batch_id, machine_id, site_id, cycle_no, status, start_at, shutdown_at, end_at, input_type, start_entered_at)
      values (cid, bt, mid, site, 1, 'completed', a, b, b, 'chocolate', now());
      insert into machine_live_state(machine_id, sample_at) values (mid, b);
    end $f$;

  -- ── thresholds ──
  if telemetry_plasma_w(m6) = 600 and telemetry_plasma_w(m10) = 1200 and telemetry_plasma_w(mnone) = 1200 then passed := passed + 1; else failed := failed || 'thresholds'::text; end if;
  perform pg_temp.fill(m6, s, s + interval '2 minutes', 1, pg_temp.st(600)); perform pg_temp.fill(m6, s + interval '2 minutes', s + interval '4 minutes', 1, pg_temp.st(601));
  perform pg_temp.fill(m10, s, s + interval '2 minutes', 1, pg_temp.st(1200)); perform pg_temp.fill(m10, s + interval '2 minutes', s + interval '4 minutes', 1, pg_temp.st(1201));
  select string_agg(case when plasma then '1' else '0' end, '' order by m.t) into t from telemetry_minutes(m6) m;
  if t = '0011' then passed := passed + 1; else failed := failed || ('6 kW idle ' || t); end if;
  select string_agg(case when plasma then '1' else '0' end, '' order by m.t) into t from telemetry_minutes(m10) m;
  if t = '0011' then passed := passed + 1; else failed := failed || ('10 kW idle ' || t); end if;

  -- ── a 5-minute PC: full coverage; the run starts between two readings ──
  perform pg_temp.fill(five, s, s + interval '2 hours', 5, pg_temp.st(7000, 0));
  perform pg_temp.fill(five, s + interval '2 hours', s + interval '6 hours', 5, pg_temp.st(7000, 35));
  perform pg_temp.cyc(c5, five, s + interval '2 minutes', s + interval '6 hours', masma);
  h := cycle_plc_hours(c5);
  if abs((h->>'treatment_h')::numeric - 1.967) < 0.002 and (h->>'growth_h')::numeric = 4 and abs((h->>'total_h')::numeric - 5.967) < 0.002
    then passed := passed + 1; else failed := failed || ('5 min hours ' || coalesce(h::text, 'null')); end if;
  if (select bool_and(step = 5 and cover = 5) from telemetry_minutes(five)) then passed := passed + 1; else failed := failed || '5 min step'::text; end if;
  -- a real silence of 30 minutes is still a gap (over 2 % of the run)
  begin
    delete from machine_telemetry_hot where machine_id = five and bucket_at >= s + interval '3 hours' and bucket_at < s + interval '3 hours 30 minutes';
    if cycle_plc_hours(c5) is null then passed := passed + 1; else failed := failed || 'offline gap counted as covered'::text; end if;
    if (select cover = 5 from telemetry_minutes(five) m where m.t = s + interval '2 hours 55 minutes') then passed := passed + 1; else failed := failed || 'cover before a gap'::text; end if;
    raise exception 'UNDO';
  exception when others then if sqlerrm <> 'UNDO' then raise; end if; end;

  -- ── a 1-minute PC: exact to the minute, a short hole is not filled ──
  perform pg_temp.fill(one, s, s + interval '10 minutes', 1, pg_temp.st(7000, 35));
  perform pg_temp.fill(one, s + interval '13 minutes', s + interval '20 minutes', 1, pg_temp.st(7000, 35));
  if (select sum(cover) = 17 and bool_and(step = 1) from telemetry_minutes(one)) then passed := passed + 1; else failed := failed || '1 min exact'::text; end if;
  perform pg_temp.cyc(c1, one, s, s + interval '20 minutes', masma);
  if cycle_plc_hours(c1) is null then passed := passed + 1; else failed := failed || '1 min hole filled'::text; end if;

  -- ── Treatment Run from the recipe, not from the gas ──
  perform pg_temp.fill(rec, s - interval '1 hour', s, 1, pg_temp.st(0, 0));
  perform pg_temp.fill(rec, s, s + interval '1 hour', 1, pg_temp.st(5000, 1), 'Treatment Run');      -- CH4 reads 1: still treatment
  perform pg_temp.fill(rec, s + interval '1 hour', s + interval '3 hours', 1, pg_temp.st(7000, 35), 'Growth 7.9');
  perform pg_temp.fill(rec, s + interval '3 hours', s + interval '4 hours', 1, pg_temp.st(3000, 0), 'Growth 7.9');  -- cooling down: not treatment
  perform pg_temp.fill(rec, s + interval '4 hours', s + interval '5 hours', 1, pg_temp.st(1200, 0));
  perform pg_temp.cyc(cr, rec, s, s + interval '4 hours', masma);
  h := cycle_plc_hours(cr);
  if (h->>'treatment_h')::numeric = 1 and (h->>'growth_h')::numeric = 2 and (h->>'total_h')::numeric = 4
    then passed := passed + 1; else failed := failed || ('recipe hours ' || coalesce(h::text, 'null')); end if;
  if (select count(*) = 2 and min(started_at) filter (where key = 'on') = s and min(started_at) filter (where key = 'off') = s + interval '1 hour'
        from telemetry_signals(rec) where kind = 'treatment') then passed := passed + 1; else failed := failed || 'treatment milestones'::text; end if;
  if not exists (select 1 from telemetry_signals(five) where kind = 'treatment') then passed := passed + 1; else failed := failed || 'treatment milestone without a recipe'::text; end if;
  -- the shut-down card: plasma off at the idle level, and the minutes the ramp-down took
  if exists (select 1 from telemetry_signals(rec) where kind = 'plasma' and key = 'off_ramp' and started_at = s + interval '4 hours' and peak = 60)
    then passed := passed + 1; else failed := failed || ('ramp ' || coalesce((select string_agg(key || ' ' || started_at || ' ' || coalesce(peak::text, '-'), ', ') from telemetry_signals(rec) where kind = 'plasma'), 'none')); end if;

  -- ── chamber: the pressure alone ──
  perform pg_temp.fill(door, s, s + interval '10 minutes', 1, pg_temp.st(0, 0, 10));
  perform pg_temp.fill(door, s + interval '10 minutes', s + interval '20 minutes', 1, pg_temp.st(0, 0, 704));   -- opened
  perform pg_temp.fill(door, s + interval '20 minutes', s + interval '21 minutes', 1, pg_temp.st(0, 0, 420));   -- pumping down: says nothing
  perform pg_temp.fill(door, s + interval '21 minutes', s + interval '30 minutes', 1, pg_temp.st(0, 0, 2));
  select string_agg(key || '@' || round(extract(epoch from started_at - s) / 60), ' ' order by started_at) into t from telemetry_signals(door) where kind = 'chamber';
  if t = 'open@10 closed@21' then passed := passed + 1; else failed := failed || ('chamber ' || coalesce(t, 'none')); end if;

  -- ── ingest keeps the recipe with the reading, never at idle ──
  perform telemetry_set_server_key(skey); perform telemetry_register_key('ZP00', tok);
  b := mnone;
  perform telemetry_ingest(skey, tok, jsonb_build_object('sample', jsonb_build_object('at', date_trunc('minute', now()), 'fp_w', 5000, 'detected_recipe_name', 'Treatment Run'),
    'points', jsonb_build_array(jsonb_build_object('at', date_trunc('minute', now()), 'first_serial', 1, 'last_serial', 1, 'n', 1, 'stats', pg_temp.st(5000)))));
  if (select recipe = 'Treatment Run' and is_treat from telemetry_minutes(b) m order by m.t desc limit 1) then passed := passed + 1; else failed := failed || 'recipe not kept'::text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1)::text, true); perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_me)::text, true);
  update machine_live_state set detected_recipe = 'Growth', fp_w = 1200, h2 = 250, h2_sp = 500 where machine_id = b;
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZP00');
  if r->>'detected_recipe' is null and r->>'gas_check' is null then passed := passed + 1; else failed := failed || ('idle live ' || r::text); end if;
  update machine_live_state set fp_w = 5000 where machine_id = b;
  r := (select x from jsonb_array_elements(telemetry_live()) x where x->>'code' = 'ZP00');
  if r->>'detected_recipe' = 'Growth' and r->'gas_check' ? 'h2' then passed := passed + 1; else failed := failed || ('lit live ' || r::text); end if;

  -- ── the recipe comes back with the chart series and as stretches of the run ──
  r := telemetry_series(rec, now() - interval '24 hours');
  if exists (select 1 from jsonb_array_elements(r->'points') x where x->>'recipe' ~* 'treatment') then passed := passed + 1; else failed := failed || ('series recipe ' || left(r::text, 200)); end if;
  r := run_signal(cr);
  if exists (select 1 from jsonb_array_elements(r->'recipes') x where x->>'name' ~* 'treatment' and (x->>'from')::timestamptz <= (x->>'to')::timestamptz)
    then passed := passed + 1; else failed := failed || ('run recipes ' || coalesce((r->'recipes')::text, 'none')); end if;

  -- ── rollup on a 5-minute PC, and the hours before 0201 ──
  perform pg_temp.fill(old_, far, far + interval '2 hours', 5, pg_temp.st(7000, 35), 'Main Run');
  perform telemetry_rollup_and_prune();
  if (select count(*) = 2 and bool_and(cover_min = 60 and growth_min = 60 and h2_min = 0 and treat_min = 0 and step_min = 5 and samples = 192 and recipe = 'Main Run')
        from machine_telemetry_rollup where machine_id = old_) then passed := passed + 1; else failed := failed || ('rollup 5 min ' || coalesce((select jsonb_agg(to_jsonb(x) - 'stats')::text from machine_telemetry_rollup x where machine_id = old_), 'none')); end if;
  if not has_function_privilege('authenticated', 'public.telemetry_minutes(uuid)', 'execute') and not has_function_privilege('anonymous', 'public.telemetry_minutes(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.telemetry_runs(uuid,boolean)', 'execute') and has_function_privilege('authenticated', 'public.run_signal(uuid)', 'execute')
    then passed := passed + 1; else failed := failed || 'grants'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

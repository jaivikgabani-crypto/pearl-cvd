-- Machine data (live telemetry) from the reactors — READ-ONLY towards the machines: Pearl never writes to the PLC or V-BOX.
-- Sources: the log agent on each control PC (MPCVD LabVIEW run logs, ~2 s rows, history/backfill) and later the WECON V-BOX (live).
-- Spec agreed with the "File automation app" session (02-12-2026). Volume control: full 2-second rows are kept for 2 days;
-- one sample per minute (the first row of each minute) is kept for good — that is what charts and history use.

create table reactor_keys (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references machines(id),
  key_hash text not null unique,            -- sha256 of the key; the key itself is shown once to the admin
  label text, created_at timestamptz not null default now(), created_by uuid, revoked_at timestamptz, last_used_at timestamptz
);
create table reactor_runs (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references machines(id),
  run_name text not null, source text not null check (source in ('log','vbox')),
  started_at timestamptz, ended_at timestamptz, last_ts timestamptz, row_count bigint not null default 0,
  batch_id uuid references batches(id), cycle_id uuid references cycles(id),
  created_at timestamptz not null default now(),
  unique (machine_id, run_name)
);
-- the same columns in the raw (2 days) and per-minute (kept) tables
create table reactor_telemetry (
  machine_id uuid not null references machines(id), ts timestamptz not null, run_id uuid references reactor_runs(id) on delete set null,
  tpr270 real, temperature real, fp real, rp real, p_chamber real, p_plenum real, h2 real, ch4 real, n2 real, co2 real, ar real,
  valves integer, rotary_pump integer, water_chamber real, water_stage real, water_mw real, t_stage_out real, t_mw_head real,
  t_mw_in real, t_mw_out real, t_cpu_in real, t_cpu_out real, cda_pressure real,
  primary key (machine_id, ts)
);
create table reactor_telemetry_min (like reactor_telemetry including defaults);
alter table reactor_telemetry_min add column src_ts timestamptz not null, add primary key (machine_id, ts),
  add foreign key (machine_id) references machines(id), add foreign key (run_id) references reactor_runs(id) on delete set null;
create table reactor_alarms (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references machines(id), ts timestamptz not null, code text not null, message text, cleared_at timestamptz,
  created_at timestamptz not null default now(),
  unique (machine_id, ts, code)
);
create table reactor_live (machine_id uuid primary key references machines(id), ts timestamptz not null, run_id uuid, run_name text, data jsonb not null, updated_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['reactor_keys','reactor_runs','reactor_telemetry','reactor_telemetry_min','reactor_alarms','reactor_live'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
-- phones read through the functions below; only the key hashes table stays fully closed
create policy reactor_runs_read on reactor_runs for select to authenticated using (machine_id in (select id from machines where site_id in (select visible_site_ids())));
create policy reactor_alarms_read on reactor_alarms for select to authenticated using (machine_id in (select id from machines where site_id in (select visible_site_ids())));
create policy reactor_live_read on reactor_live for select to authenticated using (machine_id in (select id from machines where site_id in (select visible_site_ids())));

create or replace function reactor_key_machine(p_key text, p_reactor text) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare k reactor_keys; m uuid;
begin
  select * into k from reactor_keys where key_hash = encode(digest(coalesce(p_key, ''), 'sha256'), 'hex') and revoked_at is null;
  if k.id is null then raise exception 'BAD_MACHINE_KEY'; end if;
  select id into m from machines where upper(code) = upper(split_part(trim(coalesce(p_reactor, '')), '_', 1));
  if m is null or m <> k.machine_id then raise exception 'KEY_NOT_FOR_THIS_REACTOR'; end if;
  update reactor_keys set last_used_at = now() where id = k.id;
  return m;
end $$;

-- timestamps: ISO text, or unix seconds (number)
create or replace function reactor_ts(v jsonb) returns timestamptz language sql immutable as $$
  select case when jsonb_typeof(v) = 'number' then to_timestamp((v #>> '{}')::double precision) else (v #>> '{}')::timestamptz end $$;

-- POST /api/machine/ingest → {reactor, run_name, source, rows:[{ts, tpr270, temperature, fp, rp, p_chamber, …}]}; repeated rows are harmless
create or replace function machine_ingest(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare mid uuid := reactor_key_machine(p_key, p->>'reactor'); rid uuid; n int; t0 timestamptz; t1 timestamptz; raw_n int := 0; src text := coalesce(nullif(p->>'source', ''), 'log');
begin
  if src not in ('log','vbox') then raise exception 'SOURCE_MUST_BE_LOG_OR_VBOX'; end if;
  n := jsonb_array_length(coalesce(p->'rows', '[]'::jsonb));
  if n = 0 then return jsonb_build_object('rows', 0); end if;
  if n > 2000 then raise exception 'TOO_MANY_ROWS (max 2000 per call)'; end if;
  create temp table _r on commit drop as
    select reactor_ts(x->'ts') ts, (x->>'tpr270')::real tpr270, (x->>'temperature')::real temperature, (x->>'fp')::real fp, (x->>'rp')::real rp,
           (x->>'p_chamber')::real p_chamber, (x->>'p_plenum')::real p_plenum, (x->>'h2')::real h2, (x->>'ch4')::real ch4, (x->>'n2')::real n2,
           (x->>'co2')::real co2, (x->>'ar')::real ar, (x->>'valves')::integer valves, (x->>'rotary_pump')::integer rotary_pump,
           (x->>'water_chamber')::real water_chamber, (x->>'water_stage')::real water_stage, (x->>'water_mw')::real water_mw,
           (x->>'t_stage_out')::real t_stage_out, (x->>'t_mw_head')::real t_mw_head, (x->>'t_mw_in')::real t_mw_in, (x->>'t_mw_out')::real t_mw_out,
           (x->>'t_cpu_in')::real t_cpu_in, (x->>'t_cpu_out')::real t_cpu_out, (x->>'cda_pressure')::real cda_pressure, x row
    from jsonb_array_elements(p->'rows') x where x ? 'ts';
  delete from _r where ts is null or ts > now() + interval '1 day' or ts < timestamptz '2015-01-01';
  select min(ts), max(ts) into t0, t1 from _r;
  if t0 is null then return jsonb_build_object('rows', 0); end if;

  -- the run (one per run file / V-BOX session), linked to the cycle running on this machine when it started
  if nullif(p->>'run_name', '') is not null then
    insert into reactor_runs(machine_id, run_name, source, started_at, last_ts) values (mid, p->>'run_name', src, t0, t1)
    on conflict (machine_id, run_name) do update set started_at = least(reactor_runs.started_at, excluded.started_at), last_ts = greatest(reactor_runs.last_ts, excluded.last_ts)
    returning id into rid;
    update reactor_runs r set cycle_id = c.id, batch_id = c.batch_id
      from (select id, batch_id from cycles where machine_id = mid and start_at <= (select started_at from reactor_runs where id = rid) + interval '2 hours'
              and coalesce(end_at, 'infinity') >= (select started_at from reactor_runs where id = rid) order by start_at desc limit 1) c
     where r.id = rid and r.cycle_id is distinct from c.id;
  end if;

  -- full rows only for the last 2 days
  insert into reactor_telemetry(machine_id, ts, run_id, tpr270, temperature, fp, rp, p_chamber, p_plenum, h2, ch4, n2, co2, ar, valves, rotary_pump,
         water_chamber, water_stage, water_mw, t_stage_out, t_mw_head, t_mw_in, t_mw_out, t_cpu_in, t_cpu_out, cda_pressure)
  select mid, ts, rid, tpr270, temperature, fp, rp, p_chamber, p_plenum, h2, ch4, n2, co2, ar, valves, rotary_pump,
         water_chamber, water_stage, water_mw, t_stage_out, t_mw_head, t_mw_in, t_mw_out, t_cpu_in, t_cpu_out, cda_pressure
  from _r where ts > now() - interval '2 days'
  on conflict (machine_id, ts) do update set run_id = coalesce(excluded.run_id, reactor_telemetry.run_id);
  get diagnostics raw_n = row_count;
  -- one sample per minute, kept: the earliest row of each minute
  insert into reactor_telemetry_min(machine_id, ts, src_ts, run_id, tpr270, temperature, fp, rp, p_chamber, p_plenum, h2, ch4, n2, co2, ar, valves, rotary_pump,
         water_chamber, water_stage, water_mw, t_stage_out, t_mw_head, t_mw_in, t_mw_out, t_cpu_in, t_cpu_out, cda_pressure)
  select distinct on (date_trunc('minute', ts)) mid, date_trunc('minute', ts), ts, rid, tpr270, temperature, fp, rp, p_chamber, p_plenum, h2, ch4, n2, co2, ar, valves, rotary_pump,
         water_chamber, water_stage, water_mw, t_stage_out, t_mw_head, t_mw_in, t_mw_out, t_cpu_in, t_cpu_out, cda_pressure
  from _r order by date_trunc('minute', ts), ts
  on conflict (machine_id, ts) do update set src_ts = excluded.src_ts, run_id = coalesce(excluded.run_id, reactor_telemetry_min.run_id),
    tpr270 = excluded.tpr270, temperature = excluded.temperature, fp = excluded.fp, rp = excluded.rp, p_chamber = excluded.p_chamber, p_plenum = excluded.p_plenum,
    h2 = excluded.h2, ch4 = excluded.ch4, n2 = excluded.n2, co2 = excluded.co2, ar = excluded.ar, valves = excluded.valves, rotary_pump = excluded.rotary_pump,
    water_chamber = excluded.water_chamber, water_stage = excluded.water_stage, water_mw = excluded.water_mw, t_stage_out = excluded.t_stage_out,
    t_mw_head = excluded.t_mw_head, t_mw_in = excluded.t_mw_in, t_mw_out = excluded.t_mw_out, t_cpu_in = excluded.t_cpu_in, t_cpu_out = excluded.t_cpu_out,
    cda_pressure = excluded.cda_pressure
    where excluded.src_ts < reactor_telemetry_min.src_ts;
  if rid is not null then update reactor_runs set row_count = (select count(*) from reactor_telemetry_min where run_id = rid) where id = rid; end if;
  -- live snapshot = newest row
  insert into reactor_live(machine_id, ts, run_id, run_name, data, updated_at)
  select mid, ts, rid, nullif(p->>'run_name', ''), row - 'ts', now() from _r order by ts desc limit 1
  on conflict (machine_id) do update set ts = excluded.ts, run_id = excluded.run_id, run_name = excluded.run_name, data = excluded.data, updated_at = now()
    where excluded.ts >= reactor_live.ts;
  -- now and then: drop full rows older than 2 days
  if random() < 0.02 then delete from reactor_telemetry where machine_id = mid and ts < now() - interval '2 days'; end if;
  return jsonb_build_object('rows', n, 'raw_rows', raw_n, 'run_id', rid, 'from', t0, 'to', t1);
end $$;

-- POST /api/machine/alarms → {reactor, alarms:[{ts, code, message, cleared_at?}]}
create or replace function machine_alarms(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare mid uuid := reactor_key_machine(p_key, p->>'reactor'); n int;
begin
  insert into reactor_alarms(machine_id, ts, code, message, cleared_at)
  select mid, reactor_ts(x->'ts'), coalesce(nullif(x->>'code', ''), 'ALARM'), x->>'message', case when x ? 'cleared_at' then reactor_ts(x->'cleared_at') end
  from jsonb_array_elements(coalesce(p->'alarms', '[]'::jsonb)) x where x ? 'ts'
  on conflict (machine_id, ts, code) do update set message = coalesce(excluded.message, reactor_alarms.message), cleared_at = coalesce(excluded.cleared_at, reactor_alarms.cleared_at);
  get diagnostics n = row_count;
  return jsonb_build_object('alarms', n);
end $$;
revoke all on function machine_ingest(text, jsonb), machine_alarms(text, jsonb), reactor_key_machine(text, text) from public;
grant execute on function machine_ingest(text, jsonb), machine_alarms(text, jsonb) to anon, authenticated;   -- the machine key is checked inside

-- ───────── for the app (signed-in devices) ─────────
create or replace function reactor_live_all() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('machines.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  return jsonb_build_object('server_time', now(), 'reactors', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'ts', l.ts, 'run_name', l.run_name, 'data', l.data,
      'alarms', (select count(*) from reactor_alarms a where a.machine_id = m.id and a.cleared_at is null and a.ts > now() - interval '1 day'),
      'last_alarm', (select jsonb_build_object('ts', a.ts, 'code', a.code, 'message', a.message) from reactor_alarms a where a.machine_id = m.id order by a.ts desc limit 1))
      order by m.code) from machines m join reactor_live l on l.machine_id = m.id where m.site_id in (select visible_site_ids())), '[]'::jsonb));
end $$;

-- a machine's series between two times, at most p_points points (bucket averages), from full rows when the range is recent and short
create or replace function reactor_series(p_code text, p_from timestamptz, p_to timestamptz, p_points int default 600) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mid uuid; use_raw boolean; step double precision;
begin
  if not (can('machines.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select id into mid from machines where code = p_code and site_id in (select visible_site_ids());
  if mid is null then return null; end if;
  use_raw := p_from > now() - interval '2 days' and p_to - p_from < interval '6 hours';
  step := greatest(extract(epoch from (p_to - p_from)) / greatest(least(p_points, 3000), 10), case when use_raw then 2 else 60 end);
  return jsonb_build_object('step_s', step, 'source', case when use_raw then 'raw' else 'minute' end,
    'alarms', coalesce((select jsonb_agg(jsonb_build_object('ts', ts, 'code', code, 'message', message, 'cleared_at', cleared_at) order by ts) from reactor_alarms
                        where machine_id = mid and ts between p_from and p_to), '[]'::jsonb),
    'points', coalesce((select jsonb_agg(jsonb_build_array(b, fp, rp, temperature, p_chamber, p_plenum, h2, ch4, n2, co2, ar) order by b) from (
        select to_timestamp(floor(extract(epoch from ts) / step) * step) b, round(avg(fp)::numeric, 1) fp, round(avg(rp)::numeric, 1) rp, round(avg(temperature)::numeric, 1) temperature,
               round(avg(p_chamber)::numeric, 2) p_chamber, round(avg(p_plenum)::numeric, 2) p_plenum, round(avg(h2)::numeric, 1) h2, round(avg(ch4)::numeric, 2) ch4,
               round(avg(n2)::numeric, 2) n2, round(avg(co2)::numeric, 2) co2, round(avg(ar)::numeric, 2) ar
        from (select ts, fp, rp, temperature, p_chamber, p_plenum, h2, ch4, n2, co2, ar from reactor_telemetry where use_raw and machine_id = mid and ts between p_from and p_to
              union all
              select ts, fp, rp, temperature, p_chamber, p_plenum, h2, ch4, n2, co2, ar from reactor_telemetry_min where not use_raw and machine_id = mid and ts between p_from and p_to) z
        group by 1) q), '[]'::jsonb));
end $$;
revoke all on function reactor_live_all(), reactor_series(text, timestamptz, timestamptz, int) from public, anon;
grant execute on function reactor_live_all(), reactor_series(text, timestamptz, timestamptz, int) to authenticated;

-- admin: make / list / revoke machine keys (the key is shown once)
create or replace function reactor_key_create(p_machine uuid, p_label text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k text := 'pk_' || encode(gen_random_bytes(24), 'hex');
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  insert into reactor_keys(machine_id, key_hash, label, created_by) values (p_machine, encode(digest(k, 'sha256'), 'hex'), nullif(trim(p_label), ''), current_person_id());
  return jsonb_build_object('key', k, 'machine', (select code from machines where id = p_machine));
end $$;
create or replace function reactor_key_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'machine', m.code, 'label', k.label, 'created_at', k.created_at, 'last_used_at', k.last_used_at, 'revoked_at', k.revoked_at,
      'live_ts', (select ts from reactor_live where machine_id = m.id)) order by m.code, k.created_at) from reactor_keys k join machines m on m.id = k.machine_id), '[]'::jsonb);
end $$;
create or replace function reactor_key_revoke(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if; update reactor_keys set revoked_at = now() where id = p_id and revoked_at is null; end $$;
revoke all on function reactor_key_create(uuid, text), reactor_key_list(), reactor_key_revoke(uuid) from public, anon;
grant execute on function reactor_key_create(uuid, text), reactor_key_list(), reactor_key_revoke(uuid) to authenticated;

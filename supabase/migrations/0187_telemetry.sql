-- 0187 (owner 28-12-2026): live telemetry pilot (PE01 first). The reactor PC's collector (tools/pc-collector) posts readings and
-- Alam_logs alarms to api/telemetry/ingest. Additive and re-runnable; no existing table or row is touched.
-- Kept small on purpose: one live row per machine, per-minute points for 48 h, hourly avg/min/max for ever, alarms on change only.
--
-- Two keys, both stored only as SHA-256, both set by the database owner in the Neon SQL editor (never granted to the app):
--   select public.telemetry_set_server_key('<value of the Worker secret TELEMETRY_SERVER_KEY>');
--   select public.telemetry_register_key('PE01', '<the token in that PC''s config.json>');   -- run again to rotate
-- Nothing is accepted until both are done. Stop one PC: delete from machine_telemetry_keys where machine_id = ...

create table if not exists public.telemetry_server_key (
  id         boolean primary key default true check (id),             -- one row
  key_sha256 text not null,
  set_at     timestamptz not null default now()
);
create table if not exists public.machine_telemetry_keys (
  machine_id   uuid primary key references public.machines(id) on delete cascade,
  token_sha256 text not null unique,
  set_at       timestamptz not null default now()
);
create table if not exists public.machine_live_state (
  machine_id          uuid primary key references public.machines(id) on delete cascade,
  source_file         text,
  sample_at           timestamptz,
  received_at         timestamptz not null default now(),
  temperature_c       numeric, fp_w numeric, rp_w numeric,
  pres_chamber_torr   numeric, pres_plenum_torr numeric, tpr270_torr numeric,
  h2 numeric, ch4 numeric, n2 numeric, co2 numeric, ar numeric,
  rotary_pump         text,
  valves              jsonb, water jsonb,
  cda_bar             numeric,
  active_alarm        text,
  alarm_at            timestamptz
);
-- stats = {"temperature_c": [avg, min, max, n], …}
create table if not exists public.machine_telemetry_hot (
  machine_id   uuid not null references public.machines(id) on delete cascade,
  bucket_at    timestamptz not null,
  source_file  text,
  first_serial bigint not null,
  last_serial  bigint not null,
  samples      int not null,
  stats        jsonb not null,
  latest       jsonb,
  primary key (machine_id, bucket_at)
);
create index if not exists machine_telemetry_hot_age on public.machine_telemetry_hot (bucket_at);
create table if not exists public.machine_telemetry_rollup (
  machine_id uuid not null references public.machines(id) on delete cascade,
  hour_at    timestamptz not null,
  samples    int not null,
  stats      jsonb not null,
  primary key (machine_id, hour_at)
);
create table if not exists public.machine_alarms (
  id          bigint generated always as identity primary key,
  machine_id  uuid not null references public.machines(id) on delete cascade,
  alarm_at    timestamptz not null,
  message     text not null check (length(message) between 1 and 500),
  cleared     boolean not null default false,
  received_at timestamptz not null default now(),
  unique (machine_id, alarm_at, message)
);
create table if not exists public.telemetry_maintenance (
  id            boolean primary key default true check (id),
  last_prune_at timestamptz not null
);

do $$ declare t text; begin
  foreach t in array array['telemetry_server_key', 'machine_telemetry_keys', 'machine_live_state', 'machine_telemetry_hot',
                           'machine_telemetry_rollup', 'machine_alarms', 'telemetry_maintenance'] loop
    execute format('alter table public.%I enable row level security', t);   -- no policies: only the functions below
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

-- ── keys (database owner only) ───────────────────────────────────────────────────────────────────────────
create or replace function public.telemetry_set_server_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(coalesce(p_key, '')) < 32 then raise exception 'KEY_TOO_SHORT (32 characters or more)'; end if;
  insert into telemetry_server_key(id, key_sha256) values (true, encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
  on conflict (id) do update set key_sha256 = excluded.key_sha256, set_at = now();
end $$;

create or replace function public.telemetry_register_key(p_machine text, p_token text) returns void
language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if length(coalesce(p_token, '')) < 32 then raise exception 'KEY_TOO_SHORT (32 characters or more)'; end if;
  select id into mid from machines where code = upper(trim(p_machine));
  if mid is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  insert into machine_telemetry_keys(machine_id, token_sha256) values (mid, encode(sha256(convert_to(p_token, 'UTF8')), 'hex'))
  on conflict (machine_id) do update set token_sha256 = excluded.token_sha256, set_at = now();
end $$;

-- ── rollup and prune ─────────────────────────────────────────────────────────────────────────────────────
-- two {"key": [avg, min, max, n]} objects into one, weighted by n
create or replace function public.telemetry_stats_merge(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select e.key as k, jsonb_build_array(
        round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
        min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
      from (select * from jsonb_each(coalesce(a, '{}'::jsonb)) union all select * from jsonb_each(coalesce(b, '{}'::jsonb))) e
     group by e.key) s
$$;

-- Only whole hours older than 48 h move, so an hour is normally rolled up once; a late arrival is merged into it. A second run finds
-- nothing to delete, so it changes nothing.
create or replace function public.telemetry_rollup_and_prune() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with gone as (
    delete from machine_telemetry_hot where bucket_at < date_trunc('hour', now() - interval '48 hours') returning *
  ), per_key as (
    select g.machine_id, date_trunc('hour', g.bucket_at) as hour_at, e.key as k,
           jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
             min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
      from gone g, jsonb_each(g.stats) e group by 1, 2, 3
  ), counts as (
    select machine_id, date_trunc('hour', bucket_at) as hour_at, sum(samples)::int as samples, count(*)::int as rows from gone group by 1, 2
  ), up as (
    insert into machine_telemetry_rollup(machine_id, hour_at, samples, stats)
    select c.machine_id, c.hour_at, c.samples, coalesce((select jsonb_object_agg(p.k, p.v) from per_key p where p.machine_id = c.machine_id and p.hour_at = c.hour_at), '{}'::jsonb)
      from counts c
    on conflict (machine_id, hour_at) do update
      set samples = machine_telemetry_rollup.samples + excluded.samples,
          stats = telemetry_stats_merge(machine_telemetry_rollup.stats, excluded.stats)
  )
  select coalesce(sum(rows), 0) into n from counts;
  return n;
end $$;

-- ── ingest (api/telemetry/ingest) ────────────────────────────────────────────────────────────────────────
-- p is already shaped and bounded by the route (src/lib/telemetryIngest.ts)
create or replace function public.telemetry_ingest(p_server_key text, p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text; mid uuid; code_ text; s jsonb := p->'sample'; x jsonb; last_ machine_alarms; n_alarms int := 0; n_points int := 0; at_ timestamptz; due boolean;
begin
  select key_sha256 into h from telemetry_server_key;
  if h is null then raise exception 'TELEMETRY_NOT_CONFIGURED'; end if;
  if p_server_key is null or encode(sha256(convert_to(p_server_key, 'UTF8')), 'hex') <> h then raise exception 'TELEMETRY_SERVER_ONLY'; end if;
  select k.machine_id, m.code into mid, code_ from machine_telemetry_keys k join machines m on m.id = k.machine_id
   where k.token_sha256 = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if mid is null then raise exception 'BAD_TOKEN'; end if;
  if p->>'machine' is not null and upper(p->>'machine') <> upper(code_) then raise exception 'MACHINE_MISMATCH (this token belongs to %)', code_; end if;
  -- one machine at a time: a double run of the collector must not interleave
  perform pg_advisory_xact_lock(hashtextextended('telemetry:' || mid::text, 0));

  insert into machine_live_state(machine_id, received_at) values (mid, now()) on conflict (machine_id) do update set received_at = now();
  if jsonb_typeof(s) = 'object' then
    at_ := (s->>'at')::timestamptz;
    update machine_live_state set source_file = p->>'source_file', sample_at = at_,
        temperature_c = (s->>'temperature_c')::numeric, fp_w = (s->>'fp_w')::numeric, rp_w = (s->>'rp_w')::numeric,
        pres_chamber_torr = (s->>'pres_chamber_torr')::numeric, pres_plenum_torr = (s->>'pres_plenum_torr')::numeric,
        tpr270_torr = (s->>'tpr270_torr')::numeric, h2 = (s->>'h2')::numeric, ch4 = (s->>'ch4')::numeric, n2 = (s->>'n2')::numeric,
        co2 = (s->>'co2')::numeric, ar = (s->>'ar')::numeric, rotary_pump = s->>'rotary_pump',
        valves = s->'valves', water = s->'water', cda_bar = (s->>'cda_bar')::numeric
     where machine_id = mid and (sample_at is null or sample_at <= at_);     -- a queued old payload never replaces a newer one
  end if;

  for x in select value from jsonb_array_elements(coalesce(p->'points', '[]'::jsonb)) loop
    at_ := (x->>'at')::timestamptz;
    -- an hour already rolled up and older than the hot window: a replay, not counted twice
    continue when at_ < date_trunc('hour', now() - interval '48 hours')
      and exists (select 1 from machine_telemetry_rollup r where r.machine_id = mid and r.hour_at = date_trunc('hour', at_));
    insert into machine_telemetry_hot as t(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats, latest)
    values (mid, at_, p->>'source_file', (x->>'first_serial')::bigint, (x->>'last_serial')::bigint, (x->>'n')::int, x->'stats', x->'latest')
    on conflict (machine_id, bucket_at) do update set
      -- same rows sent again (overlapping serials of one file): keep the fuller copy; otherwise the rest of that minute, merged
      stats = case when t.source_file is not distinct from excluded.source_file and excluded.first_serial <= t.last_serial and excluded.last_serial >= t.first_serial
                   then case when excluded.samples >= t.samples then excluded.stats else t.stats end
                   else telemetry_stats_merge(t.stats, excluded.stats) end,
      samples = case when t.source_file is not distinct from excluded.source_file and excluded.first_serial <= t.last_serial and excluded.last_serial >= t.first_serial
                     then greatest(t.samples, excluded.samples) else t.samples + excluded.samples end,
      first_serial = case when t.source_file is not distinct from excluded.source_file then least(t.first_serial, excluded.first_serial) else excluded.first_serial end,
      last_serial = case when t.source_file is not distinct from excluded.source_file then greatest(t.last_serial, excluded.last_serial) else excluded.last_serial end,
      source_file = excluded.source_file,
      latest = excluded.latest;
    n_points := n_points + 1;
  end loop;

  -- alarms oldest first; a row is kept only when the state changes (the same text again, or "No Alarm" with nothing on, is not news)
  for x in select value from jsonb_array_elements(coalesce(p->'alarms', '[]'::jsonb)) order by (value->>'at')::timestamptz loop
    at_ := (x->>'at')::timestamptz;
    select * into last_ from machine_alarms where machine_id = mid and alarm_at <= at_ order by alarm_at desc, id desc limit 1;
    continue when (x->>'cleared')::boolean and (last_.id is null or last_.cleared);
    continue when not (x->>'cleared')::boolean and last_.id is not null and not last_.cleared and last_.message = x->>'message';
    insert into machine_alarms(machine_id, alarm_at, message, cleared) values (mid, at_, x->>'message', (x->>'cleared')::boolean)
    on conflict (machine_id, alarm_at, message) do nothing;
    if found then n_alarms := n_alarms + 1; end if;
  end loop;
  if jsonb_array_length(coalesce(p->'alarms', '[]'::jsonb)) > 0 then
    select * into last_ from machine_alarms where machine_id = mid order by alarm_at desc, id desc limit 1;
    update machine_live_state set active_alarm = case when last_.cleared then null else last_.message end, alarm_at = last_.alarm_at where machine_id = mid;
  end if;

  -- at most once an hour, on the back of an ingest: no cron needed. A failure here never loses the readings above.
  insert into telemetry_maintenance(id, last_prune_at) values (true, now())
  on conflict (id) do update set last_prune_at = now() where telemetry_maintenance.last_prune_at < now() - interval '1 hour'
  returning true into due;
  if due then
    begin perform telemetry_rollup_and_prune(); exception when others then raise warning 'telemetry prune: %', sqlerrm; end;
  end if;
  return jsonb_build_object('ok', true, 'machine', code_, 'points', n_points, 'alarms', n_alarms);
end $$;

-- ── reads for signed-in people ───────────────────────────────────────────────────────────────────────────
create or replace function public.telemetry_may_read(p_machine uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select current_person_id() is not null and exists (select 1 from machines m where m.id = p_machine and m.site_id = any(array(select visible_site_ids())))
$$;

-- gas flows are the recipe: CH4, N2, CO2 and Ar leave the database for the Owner only (same rule as packet_owner, 0156).
-- The tables themselves have no grant and no policy, so these functions are the only way to them.
create or replace function public.telemetry_hidden() returns text[]
language sql stable security definer set search_path = public as $$
  select case when coalesce((select is_owner and role = 'admin' from people where id = current_person_id()), false)
         then '{}'::text[] else array['ch4', 'n2', 'co2', 'ar'] end
$$;

-- every machine that has sent data (empty for a site without the pilot), each with its last 5 alarm rows
create or replace function public.telemetry_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(l) || coalesce((select jsonb_object_agg(k, null::numeric) from unnest(telemetry_hidden()) k), '{}'::jsonb) || jsonb_build_object('code', m.code, 'server_now', now(), 'alarms', coalesce((
      select jsonb_agg(jsonb_build_object('at', a.alarm_at, 'message', a.message, 'cleared', a.cleared) order by a.alarm_at desc, a.id desc)
        from (select * from machine_alarms x where x.machine_id = l.machine_id order by x.alarm_at desc, x.id desc limit 5) a), '[]'::jsonb)) order by m.code), '[]'::jsonb)
  from machine_live_state l join machines m on m.id = l.machine_id
  where current_person_id() is not null and m.site_id = any(array(select visible_site_ids()))
$$;

-- up to 48 h: the stored points; longer: hourly (the rollup plus the hours still in the hot table)
create or replace function public.telemetry_trend(p_machine uuid, p_hours int default 24) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare hrs int := greatest(1, least(coalesce(p_hours, 24), 2160)); since timestamptz; hide text[] := telemetry_hidden();
begin
  if not telemetry_may_read(p_machine) then raise exception 'NOT_ALLOWED'; end if;
  since := now() - make_interval(hours => hrs);
  if hrs <= 48 then
    return jsonb_build_object('step', 'point', 'points', coalesce((select jsonb_agg(jsonb_build_object('at', bucket_at, 'stats', stats - hide) order by bucket_at)
      from machine_telemetry_hot where machine_id = p_machine and bucket_at >= since), '[]'::jsonb));
  end if;
  return jsonb_build_object('step', 'hour', 'points', coalesce((
    with rows as (
      select hour_at, stats from machine_telemetry_rollup where machine_id = p_machine and hour_at >= since
      union all
      select date_trunc('hour', bucket_at), stats from machine_telemetry_hot where machine_id = p_machine and bucket_at >= since),
    per_key as (
      select r.hour_at, e.key as k, jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
          min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
        from rows r, jsonb_each(r.stats) e group by 1, 2)
    select jsonb_agg(jsonb_build_object('at', hour_at, 'stats', s - hide) order by hour_at)
      from (select hour_at, jsonb_object_agg(k, v) as s from per_key group by hour_at) y), '[]'::jsonb));
end $$;

create or replace function public.telemetry_alarm_history(p_machine uuid, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not telemetry_may_read(p_machine) then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', a.alarm_at, 'message', a.message, 'cleared', a.cleared) order by a.alarm_at desc, a.id desc)
    from (select * from machine_alarms where machine_id = p_machine order by alarm_at desc, id desc limit greatest(1, least(coalesce(p_limit, 100), 500))) a), '[]'::jsonb);
end $$;

do $$ declare f text; begin
  foreach f in array array['telemetry_set_server_key(text)', 'telemetry_register_key(text, text)', 'telemetry_stats_merge(jsonb, jsonb)',
      'telemetry_rollup_and_prune()', 'telemetry_ingest(text, text, jsonb)', 'telemetry_may_read(uuid)', 'telemetry_hidden()', 'telemetry_live()',
      'telemetry_trend(uuid, int)', 'telemetry_alarm_history(uuid, int)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function public.%s from anonymous', f); end if;
  end loop;
end $$;
grant execute on function public.telemetry_ingest(text, text, jsonb) to authenticated;   -- guarded by both keys
grant execute on function public.telemetry_live() to authenticated;
grant execute on function public.telemetry_trend(uuid, int) to authenticated;
grant execute on function public.telemetry_alarm_history(uuid, int) to authenticated;

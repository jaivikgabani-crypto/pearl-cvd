-- 0198 (owner 29-12-2026): the reactor PC collector names the .rcp recipe the machine is running and sends that step's gas set
-- points. Every signed-in person sees the recipe name and how far each gas is from its set point (%); the CH4, N2, CO2 and Ar
-- numbers themselves (actual and set point) stay behind telemetry_hidden(), an unlocked Owner only. Additive and re-runnable.
-- An older collector sends none of it: the new columns stay null and the card shows no recipe check.

alter table public.machine_live_state
  add column if not exists detected_recipe text,
  add column if not exists h2_sp numeric, add column if not exists ch4_sp numeric, add column if not exists n2_sp numeric,
  add column if not exists co2_sp numeric, add column if not exists ar_sp numeric;

-- one gas against its set point: OK within ±2 %, Drift to ±5 %, Alert beyond. With a set point of 0: Off, or Alert (no %) when gas
-- still flows, at or above p_floor (a stuck or leaking MFC; an idle one reads a little). null = no set point known
create or replace function public.telemetry_gas_check(p_actual numeric, p_sp numeric, p_floor numeric) returns jsonb
language sql immutable set search_path = public as $$
  select case
    when p_sp is null or p_actual is null then null
    when p_sp <= 0 then jsonb_build_object('diff', null, 'status', case when p_actual >= p_floor then 'alert' else 'off' end)
    else (select jsonb_build_object('diff', d, 'status', case when abs(d) <= 2 then 'ok' when abs(d) <= 5 then 'drift' else 'alert' end)
            from (select round((p_actual - p_sp) / p_sp * 100, 1) as d) x)
  end
$$;
do $$ begin
  revoke all on function public.telemetry_gas_check(numeric, numeric, numeric) from public, anon, authenticated;
  if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke all on function public.telemetry_gas_check(numeric, numeric, numeric) from anonymous; end if;
end $$;

-- 0187's ingest; the only change is detected_recipe and the set points on the live row
create or replace function public.telemetry_ingest(p_server_key text, p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text; mid uuid; code_ text; s jsonb := p->'sample'; x jsonb; i jsonb; busy boolean; n_alarms int := 0; n_points int := 0; at_ timestamptz; due boolean;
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
        valves = s->'valves', water = s->'water', cda_bar = (s->>'cda_bar')::numeric,
        detected_recipe = left(s->>'detected_recipe_name', 80), h2_sp = (s->>'h2_sp')::numeric, ch4_sp = (s->>'ch4_sp')::numeric,
        n2_sp = (s->>'n2_sp')::numeric, co2_sp = (s->>'co2_sp')::numeric, ar_sp = (s->>'ar_sp')::numeric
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

  -- alarm lines oldest first (same second: as they stand in the log). A line names what is on: a label already open only moves on,
  -- an open one a newer line leaves out is over, and "No Alarm" closes all. LabVIEW writes one line per group of alarms, a second
  -- apart (PE07: inlets, then water and CDA), so a name left out and back within 5 s never left. A line sent again falls inside
  -- the episode it made, so nothing is counted twice.
  busy := telemetry_running(mid);
  for x in select value from jsonb_array_elements(coalesce(p->'alarms', '[]'::jsonb)) with ordinality o(value, n) order by (value->>'at')::timestamptz, n loop
    at_ := (x->>'at')::timestamptz;
    if (x->>'cleared')::boolean then
      update machine_alarms set cleared_at = at_ where machine_id = mid and cleared_at is null and started_at <= at_;
      update machine_alarms set dropped = false where machine_id = mid and dropped and cleared_at >= at_ - interval '5 seconds';
      continue;
    end if;
    if jsonb_array_length(coalesce(x->'items', '[]'::jsonb)) > 0 then
      update machine_alarms set cleared_at = at_, dropped = true where machine_id = mid and cleared_at is null and last_seen_at < at_
         and label not in (select value->>'label' from jsonb_array_elements(x->'items'));
    end if;
    for i in select value from jsonb_array_elements(coalesce(x->'items', '[]'::jsonb)) loop
      update machine_alarms set cleared_at = null, dropped = false
       where machine_id = mid and label = i->>'label' and dropped and cleared_at between at_ - interval '5 seconds' and at_;
      update machine_alarms set last_seen_at = greatest(last_seen_at, at_), occurrences = occurrences + (at_ > last_seen_at)::int
       where machine_id = mid and label = i->>'label' and started_at <= at_ and (cleared_at is null or cleared_at > at_);
      continue when found;
      insert into machine_alarms(machine_id, label, category, utility, idle, started_at, last_seen_at)
      values (mid, i->>'label', i->>'category', (i->>'utility')::boolean, (i->>'utility')::boolean and not busy, at_, at_)
      on conflict (machine_id, label, started_at) do nothing;
      if found then n_alarms := n_alarms + 1; end if;
    end loop;
  end loop;

  -- at most once an hour, on the back of an ingest: no cron needed. A failure here never loses the readings above.
  insert into telemetry_maintenance(id, last_prune_at) values (true, now())
  on conflict (id) do update set last_prune_at = now() where telemetry_maintenance.last_prune_at < now() - interval '1 hour'
  returning true into due;
  if due then
    begin perform telemetry_rollup_and_prune(); exception when others then raise warning 'telemetry prune: %', sqlerrm; end;
  end if;
  return jsonb_build_object('ok', true, 'machine', code_, 'points', n_points, 'alarms', n_alarms);
end $$;

-- 0187's live rows. The set point of a hidden gas is nulled with the gas itself; gas_check (% and status only) is worked out here,
-- before anything is nulled, so a phone never needs the numbers to show it.
create or replace function public.telemetry_live() returns jsonb
language sql stable security definer set search_path = public as $$
  with h as (select telemetry_hidden() as gases),
  blank as (select coalesce(jsonb_object_agg(k, null::numeric) || jsonb_object_agg(k || '_sp', null::numeric), '{}'::jsonb) as n from h, unnest(h.gases) k)
  select coalesce(jsonb_agg(to_jsonb(l) || blank.n || jsonb_build_object('code', m.code, 'server_now', now(),
      'gas_check', case when l.detected_recipe is not null then jsonb_strip_nulls(jsonb_build_object(
          -- the floors are the collector's (OFF_SCCM)
          'h2', telemetry_gas_check(l.h2, l.h2_sp, 5), 'ch4', telemetry_gas_check(l.ch4, l.ch4_sp, 0.5), 'n2', telemetry_gas_check(l.n2, l.n2_sp, 0.5),
          'co2', telemetry_gas_check(l.co2, l.co2_sp, 0.5), 'ar', telemetry_gas_check(l.ar, l.ar_sp, 0.5))) end,
      'recipe', case when cardinality(h.gases) = 0 then (select r.name from machine_state s join batches b on b.id = s.batch_id join recipes r on r.id = b.recipe_id where s.machine_id = l.machine_id) end,
      'alarms_now', coalesce((select jsonb_agg(jsonb_build_object('label', a.label, 'category', a.category, 'since', a.started_at) order by a.started_at, a.label)
        from machine_alarms a where a.machine_id = l.machine_id and a.cleared_at is null and l.received_at > now() - interval '1 day'
         and (not a.utility or telemetry_running(l.machine_id))), '[]'::jsonb)) order by m.code), '[]'::jsonb)
  from machine_live_state l join machines m on m.id = l.machine_id cross join h cross join blank
  where current_person_id() is not null and m.site_id = any(array(select visible_site_ids()))
$$;

-- 0200 (owner 29-12-2026): zero-touch PLC run hours, one series for the parameter charts, and the signal-only Run Feed.
-- Additive and re-runnable; no existing row is changed. A machine without telemetry behaves exactly as before.
--
--  * Plasma = forward power >= 50 W (an idle generator reads a little); growth = plasma with CH4 >= 0.5 sccm (the collector's "off").
--  * A cycle's PLC hours count only when telemetry covers 98 % of its window; otherwise the manual methane segments, as before.
--  * No CH4 / N2 / CO2 / Ar value leaves the database for anybody but an unlocked Owner (telemetry_hidden()). History keeps each
--    gas's % from its set point ("<gas>_drift"), never the set point itself.

-- what each rolled-up hour held, so hours stay exact after the minutes are pruned (null on hours rolled up before 0200)
alter table public.machine_telemetry_rollup
  add column if not exists cover_min numeric, add column if not exists h2_min numeric, add column if not exists growth_min numeric;

-- signals found in minutes that are about to be pruned (the newer ones are found again on every read)
create table if not exists public.machine_run_events (
  machine_id uuid not null references public.machines(id) on delete cascade,
  kind       text not null,          -- plasma | growth | step | fault
  key        text not null,          -- on / off_ramp / off_trip / off · temp, fp, pres · rp, cda, <flow>, drift_<gas>
  started_at timestamptz not null,
  ended_at   timestamptz not null,
  from_v     numeric, to_v numeric, peak numeric,
  raw        numeric,                -- the gas's own value at the worst minute of a drift (hidden like the gas)
  primary key (machine_id, kind, key, started_at)
);
alter table public.machine_run_events enable row level security;
revoke all on table public.machine_run_events from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke all on table public.machine_run_events from anonymous; end if;
end $$;

-- ── plasma runs and growth runs in the minutes kept ─────────────────────────────────────────────────────
-- a run is over once a minute 9 or more after its end has arrived; "continued" = it began before the minutes kept
create or replace function public.telemetry_runs(p_machine uuid, p_growth boolean)
returns table(from_at timestamptz, to_at timestamptz, closed boolean, continued boolean, trip boolean)
language sql stable security definer set search_path = public as $$
  with hot as (
    select bucket_at as t, (stats->'fp_w'->>0)::numeric as fp, (stats->'ch4'->>0)::numeric as ch4
      from machine_telemetry_hot where machine_id = p_machine),
  ends as (select min(t) as first_t, max(t) as last_t from hot),
  lit as (select t, fp, lag(t) over (order by t) as prev from hot where fp >= 50 and (not p_growth or ch4 >= 0.5)),
  marked as (select t, fp, count(*) filter (where prev is null or t - prev > interval '10 minutes') over (order by t) as grp from lit),
  runs as (
    select min(t) as a, max(t) + interval '1 minute' as b, percentile_cont(0.5) within group (order by fp)::numeric as typical,
           (array_agg(fp order by t desc))[2] as before_last
      from marked group by grp)
  select r.a, r.b, e.last_t >= r.b + interval '9 minutes',
         r.a <= e.first_t + interval '10 minutes' and exists (select 1 from machine_telemetry_rollup x where x.machine_id = p_machine
            and x.hour_at >= date_trunc('hour', e.first_t) - interval '1 hour' and x.hour_at < e.first_t
            and coalesce(case when p_growth then x.growth_min else x.growth_min + x.h2_min end, 0) > 0),
         -- sudden: the power still stood near its usual level in the last minute but one (a ramp-down is already low there)
         coalesce(r.before_last >= 0.7 * r.typical, false)
    from runs r cross join ends e
$$;

-- ── signals from the minutes kept ───────────────────────────────────────────────────────────────────────
-- milestones (plasma on / off, CH4 on / off), steps held 3 min (temp >= 15 °C, FP >= 200 W, pressure >= 3 Torr) and fault episodes
-- (reflected power +100 W, a gas more than 5 % off for 3 min, a water flow down 15 %, CDA under 5.5 bar). Nothing from the first
-- 20 minutes of a plasma run, the last 20 of one that ended, or 15 minutes after CH4 went on or off. Same key within 15 min = one.
create or replace function public.telemetry_signals(p_machine uuid)
returns table(kind text, key text, started_at timestamptz, ended_at timestamptz, from_v numeric, to_v numeric, peak numeric, raw numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  r record; k_ text; base numeric; n int := 0; total numeric; first_at timestamptz; last_at timestamptz; worst numeric; worst_raw numeric;
  p_kind text; p_key text; p_from_at timestamptz; p_to_at timestamptz; p_a numeric; p_b numeric; p_peak numeric; p_raw numeric;
  th numeric; need int; hit boolean; nv numeric; is_step boolean;
begin
  return query
    select 'plasma'::text, 'on'::text, p.from_at, p.from_at, null::numeric, null::numeric, null::numeric, null::numeric
      from telemetry_runs(p_machine, false) p where not p.continued
    union all
    select 'plasma', case when p.trip then 'off_trip' else 'off_ramp' end, p.to_at, p.to_at, null, null, null, null
      from telemetry_runs(p_machine, false) p where p.closed
    union all
    select 'growth', 'on', g.from_at, g.from_at, null, null, null, null from telemetry_runs(p_machine, true) g where not g.continued
    union all
    select 'growth', 'off', g.to_at, g.to_at, null, null, null, null from telemetry_runs(p_machine, true) g
     where g.closed and exists (select 1 from telemetry_runs(p_machine, false) p where p.from_at <= g.to_at and p.to_at >= g.to_at + interval '3 minutes');

  for r in
    with plasma as materialized (select * from telemetry_runs(p_machine, false)),
    growth as materialized (select * from telemetry_runs(p_machine, true)),
    usable as (
      select h.bucket_at as t, h.stats from machine_telemetry_hot h
       where h.machine_id = p_machine
         and exists (select 1 from plasma p where h.bucket_at >= p.from_at + case when p.continued then interval '0' else interval '20 minutes' end
                       and h.bucket_at < p.to_at - case when p.closed then interval '20 minutes' else interval '0' end)
         and not exists (select 1 from growth g where (not g.continued and h.bucket_at >= g.from_at and h.bucket_at < g.from_at + interval '15 minutes')
                           or (g.closed and h.bucket_at >= g.to_at and h.bucket_at < g.to_at + interval '15 minutes')))
    select x.skind, x.skey, u.t, x.v, x.rawv
      from usable u cross join lateral (values
        ('step', 'temp', (u.stats->'temperature_c'->>0)::numeric, null::numeric),
        ('step', 'fp', (u.stats->'fp_w'->>0)::numeric, null),
        ('step', 'pres', (u.stats->'pres_chamber_torr'->>0)::numeric, null),
        ('fault', 'rp', (u.stats->'rp_w'->>2)::numeric, null),
        ('fault', 'cda', (u.stats->'cda_bar'->>1)::numeric, null),
        ('fault', 'chamber_flow', (u.stats->'chamber_flow'->>1)::numeric, null),
        ('fault', 'stage_flow', (u.stats->'stage_flow'->>1)::numeric, null),
        ('fault', 'mw_flow', (u.stats->'mw_flow'->>1)::numeric, null),
        ('fault', 'drift_h2', (u.stats->'h2_drift'->>0)::numeric, (u.stats->'h2'->>0)::numeric),
        ('fault', 'drift_ch4', (u.stats->'ch4_drift'->>0)::numeric, (u.stats->'ch4'->>0)::numeric),
        ('fault', 'drift_n2', (u.stats->'n2_drift'->>0)::numeric, (u.stats->'n2'->>0)::numeric),
        ('fault', 'drift_co2', (u.stats->'co2_drift'->>0)::numeric, (u.stats->'co2'->>0)::numeric),
        ('fault', 'drift_ar', (u.stats->'ar_drift'->>0)::numeric, (u.stats->'ar'->>0)::numeric)
      ) x(skind, skey, v, rawv)
     where x.v is not null
    union all select 'end', '~', 'infinity'::timestamptz, 0, null
    order by 2, 3
  loop
    -- a new key, or a break in the minutes: close what is open
    if k_ is distinct from r.skey or r.t - last_at > interval '10 minutes' then
      if n >= need and not is_step then
        if p_kind is not null and first_at - p_to_at < interval '15 minutes' then
          p_to_at := last_at + interval '1 minute';
          if abs(worst - coalesce(p_a, 0)) > abs(p_peak - coalesce(p_a, 0)) then p_peak := worst; p_raw := worst_raw; end if;
        else
          if p_kind is not null then kind := p_kind; key := p_key; started_at := p_from_at; ended_at := p_to_at; from_v := p_a; to_v := p_b; peak := p_peak; raw := p_raw; return next; end if;
          p_kind := 'fault'; p_key := k_; p_from_at := first_at; p_to_at := last_at + interval '1 minute'; p_a := base; p_b := null; p_peak := worst; p_raw := worst_raw;
        end if;
      end if;
      if k_ is distinct from r.skey and p_kind is not null then
        kind := p_kind; key := p_key; started_at := p_from_at; ended_at := p_to_at; from_v := p_a; to_v := p_b; peak := p_peak; raw := p_raw; return next; p_kind := null;
      end if;
      k_ := r.skey; base := null; n := 0;
    end if;
    exit when r.skind = 'end';
    is_step := r.skind = 'step';
    last_at := case when is_step or n = 0 then r.t else last_at end;

    if is_step then
      need := 3; th := case r.skey when 'temp' then 15 when 'fp' then 200 else 3 end;
      if base is null then base := r.v; n := 0;
      elsif abs(r.v - base) >= th then
        if n > 0 and abs(r.v - total / n) < th then n := n + 1; total := total + r.v; else n := 1; total := r.v; first_at := r.t; end if;
        if n >= need then
          nv := round(total / n, 2);
          if p_kind is not null and first_at - p_to_at < interval '15 minutes' then
            p_b := nv; p_to_at := r.t;
            if abs(p_b - p_a) < th then p_kind := null; end if;   -- it went back: nothing changed
          else
            if p_kind is not null then kind := p_kind; key := p_key; started_at := p_from_at; ended_at := p_to_at; from_v := p_a; to_v := p_b; peak := p_peak; raw := p_raw; return next; end if;
            p_kind := 'step'; p_key := r.skey; p_from_at := first_at; p_to_at := r.t; p_a := round(base, 2); p_b := nv; p_peak := null; p_raw := null;
          end if;
          base := nv; n := 0;
        end if;
      else n := 0;
      end if;
    else
      need := case when r.skey like 'drift_%' then 3 else 1 end;
      if base is null and r.skey in ('rp', 'chamber_flow', 'stage_flow', 'mw_flow') then base := r.v; end if;
      hit := case when r.skey = 'rp' then r.v - base > 100 when r.skey = 'cda' then r.v < 5.5
                  when r.skey like 'drift_%' then abs(r.v) > 5 else base > 0 and r.v < base * 0.85 end;
      if hit then
        if n = 0 then first_at := r.t; worst := r.v; worst_raw := r.rawv;
        elsif (r.skey in ('rp') and r.v > worst) or (r.skey like 'drift_%' and abs(r.v) > abs(worst)) or (r.skey not in ('rp') and r.skey not like 'drift_%' and r.v < worst)
          then worst := r.v; worst_raw := r.rawv; end if;
        n := n + 1; last_at := r.t;
      else
        if n >= need then
          if p_kind is not null and first_at - p_to_at < interval '15 minutes' then
            p_to_at := last_at + interval '1 minute';
            if (r.skey = 'rp' and worst > p_peak) or (r.skey like 'drift_%' and abs(worst) > abs(p_peak)) or (r.skey <> 'rp' and r.skey not like 'drift_%' and worst < p_peak)
              then p_peak := worst; p_raw := worst_raw; end if;
          else
            if p_kind is not null then kind := p_kind; key := p_key; started_at := p_from_at; ended_at := p_to_at; from_v := p_a; to_v := p_b; peak := p_peak; raw := p_raw; return next; end if;
            p_kind := 'fault'; p_key := r.skey; p_from_at := first_at; p_to_at := last_at + interval '1 minute';
            p_a := case when r.skey in ('rp', 'chamber_flow', 'stage_flow', 'mw_flow') then round(base, 2) end; p_b := null; p_peak := worst; p_raw := worst_raw;
          end if;
        end if;
        n := 0; last_at := r.t;
        if r.skey in ('rp', 'chamber_flow', 'stage_flow', 'mw_flow') then base := 0.9 * base + 0.1 * r.v; end if;
      end if;
    end if;
  end loop;
end $$;

-- ── rollup and prune (0187) + what the hour held and the signals that would be lost with its minutes ─────
create or replace function public.telemetry_rollup_and_prune() returns int
language plpgsql security definer set search_path = public as $$
declare n int; cut timestamptz := date_trunc('hour', now() - interval '48 hours'); mid uuid;
begin
  for mid in select distinct machine_id from machine_telemetry_hot where bucket_at < cut loop
    begin
      insert into machine_run_events as e (machine_id, kind, key, started_at, ended_at, from_v, to_v, peak, raw)
      select mid, s.kind, s.key, s.started_at, s.ended_at, s.from_v, s.to_v, s.peak, s.raw from telemetry_signals(mid) s
       where s.started_at < cut and not exists (select 1 from machine_run_events o where o.machine_id = mid and o.kind = s.kind and o.key = s.key
                                                   and s.started_at between o.started_at and o.ended_at + interval '15 minutes')
      on conflict (machine_id, kind, key, started_at) do nothing;
    exception when others then raise warning 'telemetry signals: %', sqlerrm; end;
  end loop;

  with gone as (
    delete from machine_telemetry_hot where bucket_at < cut returning *
  ), per_key as (
    select g.machine_id, date_trunc('hour', g.bucket_at) as hour_at, e.key as k,
           jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
             min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
      from gone g, jsonb_each(g.stats) e group by 1, 2, 3
  ), counts as (
    select machine_id, date_trunc('hour', bucket_at) as hour_at, sum(samples)::int as samples, count(*)::int as rows,
           count(*) filter (where (stats->'fp_w'->>0)::numeric >= 50 and coalesce((stats->'ch4'->>0)::numeric, 0) < 0.5) as h2,
           count(*) filter (where (stats->'fp_w'->>0)::numeric >= 50 and (stats->'ch4'->>0)::numeric >= 0.5) as growth
      from gone group by 1, 2
  ), up as (
    insert into machine_telemetry_rollup(machine_id, hour_at, samples, stats, cover_min, h2_min, growth_min)
    select c.machine_id, c.hour_at, c.samples, coalesce((select jsonb_object_agg(p.k, p.v) from per_key p where p.machine_id = c.machine_id and p.hour_at = c.hour_at), '{}'::jsonb),
           c.rows, c.h2, c.growth
      from counts c
    on conflict (machine_id, hour_at) do update
      set samples = machine_telemetry_rollup.samples + excluded.samples,
          stats = telemetry_stats_merge(machine_telemetry_rollup.stats, excluded.stats),
          cover_min = case when machine_telemetry_rollup.cover_min is not null then least(60, machine_telemetry_rollup.cover_min + excluded.cover_min) end,
          h2_min = machine_telemetry_rollup.h2_min + excluded.h2_min,
          growth_min = machine_telemetry_rollup.growth_min + excluded.growth_min
  )
  select coalesce(sum(rows), 0) into n from counts;
  return n;
end $$;

-- ── ingest (0198) + each gas's % from its set point kept with the minute ────────────────────────────────
create or replace function public.telemetry_drift_stats(p_stats jsonb, p_sample jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare g text; sp numeric; v jsonb; out_ jsonb := p_stats;
begin
  foreach g in array array['h2', 'ch4', 'n2', 'co2', 'ar'] loop
    sp := (p_sample->>(g || '_sp'))::numeric; v := p_stats->g;
    continue when sp is null or sp <= 0 or v is null;
    out_ := out_ || jsonb_build_object(g || '_drift', jsonb_build_array(round(((v->>0)::numeric - sp) / sp * 100, 1),
      round(((v->>1)::numeric - sp) / sp * 100, 1), round(((v->>2)::numeric - sp) / sp * 100, 1), (v->>3)::numeric));
  end loop;
  return out_;
end $$;

do $$
declare src text; fn regprocedure := 'public.telemetry_ingest(text, text, jsonb)'::regprocedure;
  was text := $q$values (mid, at_, p->>'source_file', (x->>'first_serial')::bigint, (x->>'last_serial')::bigint, (x->>'n')::int, x->'stats', x->'latest')$q$;
  now_ text := $q$values (mid, at_, p->>'source_file', (x->>'first_serial')::bigint, (x->>'last_serial')::bigint, (x->>'n')::int,
      -- the set points are the newest sample's: only the minutes next to it are compared with them
      case when jsonb_typeof(s) = 'object' and abs(extract(epoch from at_ - (s->>'at')::timestamptz)) <= 300 then telemetry_drift_stats(x->'stats', s) else x->'stats' end, x->'latest')$q$;
begin
  src := pg_get_functiondef(fn);
  if position('telemetry_drift_stats' in src) > 0 then return; end if;
  if position(was in src) = 0 then raise exception '0200: telemetry_ingest is not the one expected'; end if;
  execute replace(src, was, now_);
end $$;

-- ── run hours from the machine's own log ────────────────────────────────────────────────────────────────
-- null = not covered (no telemetry, older than the split, or a gap): the manual segments count then
create or replace function public.cycle_plc_hours(cid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mid uuid; a timestamptz; b timestamptz; newest timestamptz; cover numeric; h2 numeric; gr numeric;
begin
  select machine_id, date_trunc('minute', start_at), coalesce(shutdown_at, end_at) into mid, a, b from cycles where id = cid and deleted_at is null;
  if a is null or not exists (select 1 from machine_live_state where machine_id = mid) then return null; end if;
  if b is null then   -- still running: up to the newest minute, while the PC is still sending
    select max(bucket_at) into newest from machine_telemetry_hot where machine_id = mid;
    if newest is null or newest < now() - interval '15 minutes' then return null; end if;
    b := newest + interval '1 minute';
  end if;
  if b <= a then return null; end if;
  select coalesce(sum(c), 0), coalesce(sum(t), 0), coalesce(sum(g), 0) into cover, h2, gr from (
    select 1::numeric as c,
           ((stats->'fp_w'->>0)::numeric >= 50 and coalesce((stats->'ch4'->>0)::numeric, 0) < 0.5)::int::numeric as t,
           coalesce((stats->'fp_w'->>0)::numeric >= 50 and (stats->'ch4'->>0)::numeric >= 0.5, false)::int::numeric as g
      from machine_telemetry_hot where machine_id = mid and bucket_at >= a and bucket_at < b
    union all
    select r.cover_min * o.f, r.h2_min * o.f, r.growth_min * o.f
      from machine_telemetry_rollup r
      cross join lateral (select greatest(0, extract(epoch from least(b, r.hour_at + interval '1 hour') - greatest(a, r.hour_at)))::numeric / 3600 as f) o
     where r.machine_id = mid and r.hour_at > a - interval '1 hour' and r.hour_at < b and r.cover_min is not null
  ) x;
  if cover < 0.98 * extract(epoch from b - a) / 60 then return null; end if;
  return jsonb_build_object('treatment_h', round(h2 / 60, 3), 'growth_h', round(gr / 60, 3), 'total_h', round((h2 + gr) / 60, 3));
end $$;

create or replace function public.cycle_manual_hours(cid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select round(coalesce(
    (select sum(extract(epoch from (coalesce(s.end_at, c.shutdown_at, c.end_at, now()) - s.start_at))) / 3600 from cycle_segments s where s.cycle_id = c.id and s.kind = 'methane'),
    extract(epoch from (coalesce(c.shutdown_at, c.end_at, now()) - c.start_at)) / 3600)::numeric, 3)
  from cycles c where c.id = cid $$;

-- deposition hours everywhere (result sheet, um/h, the 40 h rule): active growth from the machine when covered, else the segments
create or replace function public.cycle_deposition_hours(cid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(greatest((cycle_plc_hours(cid)->>'growth_h')::numeric, 0), 0), cycle_manual_hours(cid))
$$;

-- ── live rows (0198) + the running cycle's PLC hours and stage ──────────────────────────────────────────
-- treatment = plasma before CH4; growth; cooldown = CH4 off after growth, or shut down less than 6 h ago; stopped
create or replace function public.telemetry_stage(p_cycle uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare c cycles; h record;
begin
  select * into c from cycles where id = p_cycle and status = 'running';
  if c.id is null then return null; end if;
  select bucket_at, (stats->'fp_w'->>0)::numeric as fp, (stats->'ch4'->>0)::numeric as ch4 into h
    from machine_telemetry_hot where machine_id = c.machine_id order by bucket_at desc limit 1;
  if h.bucket_at is null or h.bucket_at < now() - interval '15 minutes' then return null; end if;
  if coalesce(h.fp, 0) < 50 then return case when c.shutdown_at > now() - interval '6 hours' then 'cooldown' else 'stopped' end; end if;
  if h.ch4 >= 0.5 then return 'growth'; end if;
  return case when exists (select 1 from machine_telemetry_hot where machine_id = c.machine_id and bucket_at >= c.start_at and (stats->'ch4'->>0)::numeric >= 0.5 and (stats->'fp_w'->>0)::numeric >= 50)
                or exists (select 1 from machine_telemetry_rollup where machine_id = c.machine_id and hour_at >= c.start_at and growth_min > 0)
         then 'cooldown' else 'treatment' end;
end $$;

create or replace function public.telemetry_live() returns jsonb
language sql stable security definer set search_path = public as $$
  with h as (select telemetry_hidden() as gases),
  blank as (select coalesce(jsonb_object_agg(k, null::numeric) || jsonb_object_agg(k || '_sp', null::numeric), '{}'::jsonb) as n from h, unnest(h.gases) k)
  select coalesce(jsonb_agg(to_jsonb(l) || blank.n || jsonb_build_object('code', m.code, 'server_now', now(),
      'gas_check', case when l.detected_recipe is not null then jsonb_strip_nulls(jsonb_build_object(
          -- the floors are the collector's (OFF_SCCM)
          'h2', telemetry_gas_check(l.h2, l.h2_sp, 5), 'ch4', telemetry_gas_check(l.ch4, l.ch4_sp, 0.5), 'n2', telemetry_gas_check(l.n2, l.n2_sp, 0.5),
          'co2', telemetry_gas_check(l.co2, l.co2_sp, 0.5), 'ar', telemetry_gas_check(l.ar, l.ar_sp, 0.5))) end,
      'run_hours', (select case when p.x is not null then p.x || jsonb_build_object('cycle_id', s.cycle_id) end
                      from machine_state s cross join lateral (select cycle_plc_hours(s.cycle_id) as x) p where s.machine_id = l.machine_id and s.cycle_id is not null),
      'recipe', case when cardinality(h.gases) = 0 then (select r.name from machine_state s join batches b on b.id = s.batch_id join recipes r on r.id = b.recipe_id where s.machine_id = l.machine_id) end,
      'alarms_now', coalesce((select jsonb_agg(jsonb_build_object('label', a.label, 'category', a.category, 'since', a.started_at) order by a.started_at, a.label)
        from machine_alarms a where a.machine_id = l.machine_id and a.cleared_at is null and l.received_at > now() - interval '1 day'
         and (not a.utility or telemetry_running(l.machine_id))), '[]'::jsonb)) order by m.code), '[]'::jsonb)
  from machine_live_state l join machines m on m.id = l.machine_id cross join h cross join blank
  where current_person_id() is not null and m.site_id = any(array(select visible_site_ids()))
$$;

-- ── one series for the parameter charts ─────────────────────────────────────────────────────────────────
-- hours older than the minutes kept = hourly (avg / min / max); the rest = the minutes, joined so that at most ~360 points come back
create or replace function public.telemetry_series(p_machine uuid, p_from timestamptz, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a timestamptz; b timestamptz := least(coalesce(p_to, now()), now()); hide text[] := telemetry_hidden(); step_ int;
begin
  if not telemetry_may_read(p_machine) then raise exception 'NOT_ALLOWED'; end if;
  a := greatest(coalesce(p_from, b - interval '48 hours'), b - interval '90 days');
  select greatest(1, ceil(extract(epoch from max(bucket_at) - min(bucket_at)) / 60 / 360))::int into step_
    from machine_telemetry_hot where machine_id = p_machine and bucket_at >= a and bucket_at <= b;
  return jsonb_build_object('step', coalesce(step_, 1),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('at', hour_at, 'stats', stats - hide) order by hour_at)
        from machine_telemetry_rollup where machine_id = p_machine and hour_at >= date_trunc('hour', a) and hour_at <= b), '[]'::jsonb),
    'points', coalesce((
      with per_key as (
        select to_timestamp(floor(extract(epoch from h.bucket_at) / (step_ * 60)) * step_ * 60) as at_, e.key as k,
               jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
                 min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
          from machine_telemetry_hot h, jsonb_each(h.stats - hide) e
         where h.machine_id = p_machine and h.bucket_at >= a and h.bucket_at <= b group by 1, 2)
      select jsonb_agg(jsonb_build_object('at', at_, 'stats', s) order by at_) from (select at_, jsonb_object_agg(k, v) as s from per_key group by at_) y), '[]'::jsonb));
end $$;

-- ── the Run Feed's signals for one run ──────────────────────────────────────────────────────────────────
-- From up to 12 h before the start (never into the run before) to the end. No gas value except a drift's own, and that one only
-- for who may see the gas.
create or replace function public.run_signal(p_cycle uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c cycles; a timestamptz; b timestamptz; hide text[] := telemetry_hidden(); ev jsonb; al jsonb; sh jsonb; oldest timestamptz;
begin
  select * into c from cycles where id = p_cycle and deleted_at is null;
  if c.id is null or not telemetry_may_read(c.machine_id) then raise exception 'NOT_ALLOWED'; end if;
  if c.start_at is null or not exists (select 1 from machine_live_state where machine_id = c.machine_id) then
    return jsonb_build_object('connected', false, 'hours', null, 'stage', null, 'events', '[]'::jsonb, 'alarms', '[]'::jsonb, 'shifts', '[]'::jsonb);
  end if;
  a := greatest(c.start_at - interval '12 hours', coalesce((select max(coalesce(o.shutdown_at, o.end_at)) from cycles o
         where o.machine_id = c.machine_id and o.id <> c.id and o.deleted_at is null and o.start_at < c.start_at), '-infinity'));
  b := coalesce(c.end_at, now());
  if c.shutdown_at is not null then b := least(b, c.shutdown_at + interval '6 hours'); end if;
  select min(bucket_at) into oldest from machine_telemetry_hot where machine_id = c.machine_id;

  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'key', key, 'at', started_at, 'end', ended_at, 'from', from_v, 'to', to_v, 'peak', peak,
           'raw', case when key like 'drift_%' and not (substr(key, 7) = any(hide)) then raw end) order by started_at, kind, key), '[]'::jsonb) into ev
    from (
      select e.kind, e.key, e.started_at, e.ended_at, e.from_v, e.to_v, e.peak, e.raw from machine_run_events e
       where e.machine_id = c.machine_id and e.started_at >= a and e.started_at <= b
      union all
      select s.kind, s.key, s.started_at, s.ended_at, s.from_v, s.to_v, s.peak, s.raw from telemetry_signals(c.machine_id) s
       where s.started_at >= a and s.started_at <= b
         and not exists (select 1 from machine_run_events o where o.machine_id = c.machine_id and o.kind = s.kind and o.key = s.key
                           and s.started_at between o.started_at and o.ended_at + interval '15 minutes')
    ) x;

  -- LabVIEW alarms that began within 10 minutes of each other are one card; the stopped-reactor bundle never
  select coalesce(jsonb_agg(jsonb_build_object('at', first_at, 'end', last_at, 'labels', labels) order by first_at), '[]'::jsonb) into al from (
    select min(started_at) as first_at, case when bool_or(cleared_at is null) then null else max(cleared_at) end as last_at, jsonb_agg(distinct label) as labels
      from (select *, count(*) filter (where gap) over (order by started_at, id) as grp from (
              select id, label, started_at, cleared_at, coalesce(started_at - max(coalesce(cleared_at, last_seen_at))
                       over (order by started_at, id rows between unbounded preceding and 1 preceding) > interval '10 minutes', true) as gap
                from machine_alarms where machine_id = c.machine_id and not idle and started_at >= a and started_at <= b) q) g
     group by grp) z;

  -- 08:00 / 20:00 IST shifts from the hours kept, only while the plasma was on
  with hours as (
    select hour_at, stats, (h2_min + growth_min)::numeric as lit from machine_telemetry_rollup
     where machine_id = c.machine_id and hour_at >= date_trunc('hour', a) and hour_at <= b and (oldest is null or hour_at < date_trunc('hour', oldest))
    union all
    select date_trunc('hour', h.bucket_at), jsonb_build_object(
             'temperature_c', jsonb_build_array(avg((h.stats->'temperature_c'->>0)::numeric), min((h.stats->'temperature_c'->>1)::numeric), max((h.stats->'temperature_c'->>2)::numeric)),
             'fp_w', jsonb_build_array(avg((h.stats->'fp_w'->>0)::numeric)), 'pres_chamber_torr', jsonb_build_array(avg((h.stats->'pres_chamber_torr'->>0)::numeric))),
           count(*)::numeric
      from machine_telemetry_hot h where h.machine_id = c.machine_id and h.bucket_at >= a and h.bucket_at <= b and (h.stats->'fp_w'->>0)::numeric >= 50
     group by 1),
  per_shift as (
    select floor((extract(epoch from hour_at) + 1800 + 19800 - 28800) / 43200) as n, sum(lit) as lit,
           min((stats->'temperature_c'->>1)::numeric) as lo, max((stats->'temperature_c'->>2)::numeric) as hi,
           percentile_cont(0.5) within group (order by (stats->'fp_w'->>0)::numeric)::numeric as fp,
           percentile_cont(0.5) within group (order by (stats->'pres_chamber_torr'->>0)::numeric)::numeric as pres
      from hours where lit > 0 group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('from', to_timestamp(n * 43200 + 28800 - 19800), 'hours', round(least(lit, 720) / 60, 1),
           'temp_lo', round(lo), 'temp_hi', round(hi), 'fp', round(fp), 'pres', round(pres, 1)) order by n), '[]'::jsonb) into sh from per_shift;

  return jsonb_build_object('connected', true, 'hours', cycle_plc_hours(c.id), 'stage', telemetry_stage(c.id), 'events', ev, 'alarms', al, 'shifts', sh);
end $$;

do $$ declare f text; begin
  foreach f in array array['telemetry_runs(uuid, boolean)', 'telemetry_signals(uuid)', 'telemetry_drift_stats(jsonb, jsonb)', 'telemetry_rollup_and_prune()',
      'cycle_plc_hours(uuid)', 'cycle_manual_hours(uuid)', 'telemetry_stage(uuid)', 'telemetry_series(uuid, timestamptz, timestamptz)', 'run_signal(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function public.%s from anonymous', f); end if;
  end loop;
end $$;
grant execute on function public.telemetry_series(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.run_signal(uuid) to authenticated;
notify pgrst, 'reload schema';

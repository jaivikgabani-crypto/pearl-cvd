-- 0201 (owner 30-12-2026): PLC physics from the live floor (PE02, PE03, PE06). Additive and re-runnable. Needs 0200.
--
--  * Plasma ON only above the idle power of the machine's rated size (machines.capacity_kw): the PLC idles at about 600 W on a 6 kW
--    reactor and 1200 W on a 10 kW one. Rated 6 kW or less: fp_w > 600. Everything else, or no rating: fp_w > 1200. (0200: >= 50.)
--  * A PC that sends one reading every 5 minutes (a run file of 50 MB or more) is fully covered: each reading stands for the minutes
--    up to the next one, at most 5. A 1-minute PC stays exact. A longer silence is still a gap, so the 98 % gate stays strict.
--  * Treatment = the recipe the machine names matches "Treatment Run". A minute without a recipe falls back to plasma with CH4 off.
--  * Chamber open / closed = chamber pressure (atmosphere / vacuum), never the rotary pump.
--  * The recipe name is kept with the hour and returned with the chart series and the run's signals (the Run Feed badge).
--  * O2 joins CH4 / N2 / CO2 / Ar: no value leaves the database for anybody but an unlocked Owner. H2 stays for everyone.
--  * Existing rows: only rolled-up hours are corrected, and only where it is certain (see the end of the file).

alter table public.machine_telemetry_hot add column if not exists recipe text;   -- what the collector named for this reading
alter table public.machine_telemetry_rollup
  add column if not exists treat_min numeric,       -- null = rolled up before 0201: h2_min stands for it
  add column if not exists step_min smallint,      -- minutes one reading stood for (1 or 5); null = before 0201
  add column if not exists recipe text;            -- the recipe named most in the hour

create or replace function public.telemetry_plasma_w(p_machine uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when coalesce(m.capacity_kw, k.capacity_kw) <= 6 then 600 else 1200 end::numeric
    from machines m left join machine_models k on k.id = m.model_id where m.id = p_machine
$$;

create or replace function public.telemetry_is_treatment(p_recipe text) returns boolean
language sql immutable set search_path = public as $$ select coalesce(p_recipe ~* 'treatment[ _-]*run', false) $$;

-- ── the minutes kept, each with what it stands for ──────────────────────────────────────────────────────
-- step = 5 when the nearest neighbour is 4 to 6 minutes away (a 5-minute PC), else 1. cover = up to the next reading, at most step.
-- is_treat: plasma and the named recipe is a Treatment Run (no recipe: plasma with CH4 off). growth: plasma, CH4 on, not treatment.
create or replace function public.telemetry_minutes(p_machine uuid)
returns table(t timestamptz, step int, cover int, samples int, stats jsonb, recipe text, fp numeric, plasma boolean, is_treat boolean, growth boolean)
language sql stable security definer set search_path = public as $$
  with x as (
    select h.bucket_at, h.samples, h.stats, h.recipe,
           extract(epoch from h.bucket_at - lag(h.bucket_at) over w) / 60 as prev,
           extract(epoch from lead(h.bucket_at) over w - h.bucket_at) / 60 as next
      from machine_telemetry_hot h where h.machine_id = p_machine
    window w as (order by h.bucket_at)),
  y as (select x.*, case when least(x.prev, x.next) between 3.5 and 6 then 5 else 1 end as step from x),   -- least() skips a null
  z as (
    select y.*, greatest(1, least(y.step, coalesce(floor(y.next), y.step)))::int as cover,
           (y.stats->'fp_w'->>0)::numeric as fp, (y.stats->'ch4'->>0)::numeric as ch4,
           coalesce((y.stats->'fp_w'->>0)::numeric > telemetry_plasma_w(p_machine), false) as plasma
      from y),
  v as (select z.*, z.plasma and case when z.recipe is null then coalesce(z.ch4, 0) < 0.5 else telemetry_is_treatment(z.recipe) end as is_treat from z)
  select v.bucket_at, v.step, v.cover, v.samples, v.stats, v.recipe, v.fp, v.plasma, v.is_treat,
         v.plasma and not v.is_treat and coalesce(v.ch4 >= 0.5, false)
    from v
$$;

-- ── plasma runs and growth runs ─────────────────────────────────────────────────────────────────────────
-- as 0200, on telemetry_minutes; ramp_at = the end of the last reading still at 90 % of the run's usual power
drop function if exists public.telemetry_runs(uuid, boolean);
create function public.telemetry_runs(p_machine uuid, p_growth boolean)
returns table(from_at timestamptz, to_at timestamptz, closed boolean, continued boolean, trip boolean, ramp_at timestamptz)
language sql stable security definer set search_path = public as $$
  with hot as materialized (select * from telemetry_minutes(p_machine)),
  ends as (select min(t) as first_t, max(t + make_interval(mins => cover)) as last_end from hot),
  lit as (select t, cover, fp, lag(t) over (order by t) as prev from hot where plasma and (not p_growth or growth)),
  marked as (select t, cover, fp, count(*) filter (where prev is null or t - prev > interval '10 minutes') over (order by t) as grp from lit),
  runs as (
    select grp, min(t) as a, max(t + make_interval(mins => cover)) as b, percentile_cont(0.5) within group (order by fp)::numeric as typical,
           (array_agg(fp order by t desc))[2] as before_last
      from marked group by grp)
  select r.a, r.b, e.last_end >= r.b + interval '10 minutes',
         r.a <= e.first_t + interval '10 minutes' and exists (select 1 from machine_telemetry_rollup x where x.machine_id = p_machine
            and x.hour_at >= date_trunc('hour', e.first_t) - interval '1 hour' and x.hour_at < e.first_t
            and coalesce(case when p_growth then x.growth_min else x.growth_min + x.h2_min end, 0) > 0),
         -- sudden: the power still stood near its usual level in the last reading but one (a ramp-down is already low there)
         coalesce(r.before_last >= 0.7 * r.typical, false),
         coalesce((select max(k.t + make_interval(mins => k.cover)) from marked k where k.grp = r.grp and k.fp >= 0.9 * r.typical), r.b)
    from runs r cross join ends e
$$;

-- ── signals: 0200 + the ramp-down start, chamber open / closed and Treatment Run start / end ────────────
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
    -- peak of an off = minutes from the start of the ramp-down (last minute near the usual power) to plasma off
    select 'plasma', case when p.trip then 'off_trip' else 'off_ramp' end, p.to_at, p.to_at, null, null,
           round(extract(epoch from p.to_at - p.ramp_at) / 60), null
      from telemetry_runs(p_machine, false) p where p.closed
    union all
    select 'growth', 'on', g.from_at, g.from_at, null, null, null, null from telemetry_runs(p_machine, true) g where not g.continued
    union all
    select 'growth', 'off', g.to_at, g.to_at, null, null, null, null from telemetry_runs(p_machine, true) g
     where g.closed and exists (select 1 from telemetry_runs(p_machine, false) p where p.from_at <= g.to_at and p.to_at >= g.to_at + interval '3 minutes');

  -- Treatment Run start / end, only from the recipe the machine names (never guessed from the gas)
  return query
    with m as materialized (select * from telemetry_minutes(p_machine)),
    ends as (select min(t) as first_t, max(t + make_interval(mins => cover)) as last_end from m),
    lit as (select t, cover, lag(t) over (order by t) as prev from m where is_treat and recipe is not null),
    marked as (select t, cover, count(*) filter (where prev is null or t - prev > interval '10 minutes') over (order by t) as grp from lit),
    runs as (select min(t) as a, max(t + make_interval(mins => cover)) as b from marked group by grp)
    select 'treatment'::text, x.k, x.at_, x.at_, null::numeric, null::numeric, null::numeric, null::numeric
      from runs r cross join ends e cross join lateral (values
        ('on', r.a, r.a > e.first_t + interval '10 minutes' or not exists (select 1 from machine_telemetry_rollup o where o.machine_id = p_machine
                      and o.hour_at >= date_trunc('hour', e.first_t) - interval '1 hour' and o.hour_at < e.first_t and o.treat_min > 0)),
        ('off', r.b, e.last_end >= r.b + interval '10 minutes')) x(k, at_, show)
     where x.show;

  -- chamber open / closed from the chamber pressure alone (never from the rotary pump, which stays on while the chamber is loaded):
  -- atmosphere from 500 Torr, vacuum at 300 Torr or less, in between says nothing. TPR270 only stands in when there is no chamber gauge.
  return query
    with p as (
      select h.bucket_at as t, coalesce((h.stats->'pres_chamber_torr'->>0)::numeric, (h.stats->'tpr270_torr'->>0)::numeric) as torr
        from machine_telemetry_hot h where h.machine_id = p_machine),
    s as (select t, torr, case when torr >= 500 then 'open' when torr <= 300 then 'closed' end as st from p),
    d as (select t, torr, st, lag(st) over (order by t) as was, lag(torr) over (order by t) as before_ from s where st is not null)
    select 'chamber'::text, d.st, d.t, d.t, round(d.before_, 1), round(d.torr, 1), null::numeric, null::numeric
      from d where d.was is not null and d.was <> d.st;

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

-- ── rollup and prune (0200) on what each reading stands for ─────────────────────────────────────────────
create or replace function public.telemetry_rollup_and_prune() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; k int; cut timestamptz := date_trunc('hour', now() - interval '48 hours'); mid uuid;
begin
  for mid in select distinct machine_id from machine_telemetry_hot where bucket_at < cut loop
    begin
      insert into machine_run_events as e (machine_id, kind, key, started_at, ended_at, from_v, to_v, peak, raw)
      select mid, s.kind, s.key, s.started_at, s.ended_at, s.from_v, s.to_v, s.peak, s.raw from telemetry_signals(mid) s
       where s.started_at < cut and not exists (select 1 from machine_run_events o where o.machine_id = mid and o.kind = s.kind and o.key = s.key
                                                   and s.started_at between o.started_at and o.ended_at + interval '15 minutes')
      on conflict (machine_id, kind, key, started_at) do nothing;
    exception when others then raise warning 'telemetry signals: %', sqlerrm; end;

    -- read first (a reading's cover needs its neighbours), then delete
    with gone as materialized (
      select date_trunc('hour', m.t) as hour_at, m.* from telemetry_minutes(mid) m where m.t < cut
    ), per_key as (
      select g.hour_at, e.key as k,
             jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
               min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
        from gone g, jsonb_each(g.stats) e group by 1, 2
    ), counts as (
      select hour_at, sum(samples)::int as samples, count(*)::int as rows, least(60, sum(cover)) as cover,
             least(60, coalesce(sum(cover) filter (where plasma and not growth), 0)) as h2,
             least(60, coalesce(sum(cover) filter (where growth), 0)) as growth,
             least(60, coalesce(sum(cover) filter (where is_treat), 0)) as is_treat, max(step) as step,
             mode() within group (order by recipe) as recipe
        from gone group by 1
    ), up as (
      insert into machine_telemetry_rollup as r (machine_id, hour_at, samples, stats, cover_min, h2_min, growth_min, treat_min, step_min, recipe)
      select mid, c.hour_at, c.samples, coalesce((select jsonb_object_agg(p.k, p.v) from per_key p where p.hour_at = c.hour_at), '{}'::jsonb),
             c.cover, c.h2, c.growth, c.is_treat, c.step, c.recipe
        from counts c
      on conflict (machine_id, hour_at) do update
        set samples = r.samples + excluded.samples,
            stats = telemetry_stats_merge(r.stats, excluded.stats),
            cover_min = case when r.cover_min is not null then least(60, r.cover_min + excluded.cover_min) end,
            h2_min = r.h2_min + excluded.h2_min,
            growth_min = r.growth_min + excluded.growth_min,
            treat_min = coalesce(r.treat_min, r.h2_min) + excluded.treat_min,
            step_min = greatest(r.step_min, excluded.step_min),
            recipe = coalesce(excluded.recipe, r.recipe)
    )
    select coalesce(sum(rows), 0) into k from counts;
    delete from machine_telemetry_hot where machine_id = mid and bucket_at < cut;
    n := n + k;
  end loop;
  return n;
end $$;

-- ── ingest (0200) + the recipe kept with each reading it was named for ─────────────────────────────────
do $$
declare src text; fn regprocedure := 'public.telemetry_ingest(text, text, jsonb)'::regprocedure;
  was text := $q$  busy := telemetry_running(mid);$q$;
  now_ text := $q$  -- the name belongs to the newest sample: only the readings of this send next to it, and only with the plasma on
  if s->>'detected_recipe_name' is not null and coalesce((s->>'fp_w')::numeric > telemetry_plasma_w(mid), true) then
    update machine_telemetry_hot set recipe = left(s->>'detected_recipe_name', 80)
     where machine_id = mid and abs(extract(epoch from bucket_at - (s->>'at')::timestamptz)) <= 300
       and bucket_at in (select (value->>'at')::timestamptz from jsonb_array_elements(coalesce(p->'points', '[]'::jsonb)));
  end if;
  busy := telemetry_running(mid);$q$;
begin
  src := pg_get_functiondef(fn);
  if position('update machine_telemetry_hot set recipe' in src) > 0 then return; end if;
  if position(was in src) = 0 then raise exception '0201: telemetry_ingest is not the one expected'; end if;
  execute replace(src, was, now_);
end $$;

-- ── run hours ───────────────────────────────────────────────────────────────────────────────────────────
-- null = not covered (no telemetry, older than the split, or a gap): the manual segments count then
create or replace function public.cycle_plc_hours(cid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mid uuid; a timestamptz; b timestamptz; newest record; cover_ numeric; h2 numeric; gr numeric; tr numeric;
begin
  select machine_id, date_trunc('minute', start_at), coalesce(shutdown_at, end_at) into mid, a, b from cycles where id = cid and deleted_at is null;
  if a is null or not exists (select 1 from machine_live_state where machine_id = mid) then return null; end if;
  if b is null then   -- still running: up to the newest reading, while the PC is still sending
    select m.t, m.cover into newest from telemetry_minutes(mid) m order by m.t desc limit 1;
    if newest.t is null or newest.t < now() - make_interval(mins => 14 + newest.cover) then return null; end if;
    b := greatest(newest.t + interval '1 minute', least(newest.t + make_interval(mins => newest.cover), date_trunc('minute', now())));
  end if;
  if b <= a then return null; end if;
  select coalesce(sum(c), 0), coalesce(sum(h), 0), coalesce(sum(g), 0), coalesce(sum(t), 0) into cover_, h2, gr, tr from (
    -- a reading counts for the part of it inside the run
    select o.n as c, case when m.plasma and not m.growth then o.n else 0 end as h,
           case when m.growth then o.n else 0 end as g, case when m.is_treat then o.n else 0 end as t
      from telemetry_minutes(mid) m
      cross join lateral (select greatest(0, extract(epoch from least(b, m.t + make_interval(mins => m.cover)) - greatest(a, m.t)))::numeric / 60 as n) o
     where m.t < b and m.t > a - interval '5 minutes'
    union all
    select r.cover_min * o.f, r.h2_min * o.f, r.growth_min * o.f, coalesce(r.treat_min, r.h2_min) * o.f
      from machine_telemetry_rollup r
      cross join lateral (select greatest(0, extract(epoch from least(b, r.hour_at + interval '1 hour') - greatest(a, r.hour_at)))::numeric / 3600 as f) o
     where r.machine_id = mid and r.hour_at > a - interval '1 hour' and r.hour_at < b and r.cover_min is not null
  ) x;
  if cover_ < 0.98 * extract(epoch from b - a) / 60 then return null; end if;
  -- total = all plasma-on time; treatment and growth are parts of it
  return jsonb_build_object('treatment_h', round(tr / 60, 3), 'growth_h', round(gr / 60, 3), 'total_h', round((h2 + gr) / 60, 3));
end $$;

create or replace function public.telemetry_stage(p_cycle uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare c cycles; h record; thr numeric;
begin
  select * into c from cycles where id = p_cycle and status = 'running';
  if c.id is null then return null; end if;
  select m.t, m.cover, m.plasma, m.is_treat, m.growth, m.recipe into h from telemetry_minutes(c.machine_id) m order by m.t desc limit 1;
  if h.t is null or h.t < now() - make_interval(mins => 14 + h.cover) then return null; end if;
  if not h.plasma then return case when c.shutdown_at > now() - interval '6 hours' then 'cooldown' else 'stopped' end; end if;
  if h.is_treat and h.recipe is not null then return 'treatment'; end if;
  if h.growth then return 'growth'; end if;
  thr := telemetry_plasma_w(c.machine_id);
  return case when exists (select 1 from machine_telemetry_hot where machine_id = c.machine_id and bucket_at >= c.start_at and (stats->'ch4'->>0)::numeric >= 0.5 and (stats->'fp_w'->>0)::numeric > thr)
                or exists (select 1 from machine_telemetry_rollup where machine_id = c.machine_id and hour_at >= c.start_at and growth_min > 0)
         then 'cooldown' else 'treatment' end;
end $$;

-- ── live rows (0200): no recipe check while the generator only idles ────────────────────────────────────
create or replace function public.telemetry_live() returns jsonb
language sql stable security definer set search_path = public as $$
  with h as (select telemetry_hidden() as gases),
  blank as (select coalesce(jsonb_object_agg(k, null::numeric) || jsonb_object_agg(k || '_sp', null::numeric), '{}'::jsonb) as n from h, unnest(h.gases) k)
  select coalesce(jsonb_agg(to_jsonb(l) || blank.n
      -- an idle generator (600 W on 6 kW, 1200 W above) is not a recipe step: no name and no gas check then
      || case when l.fp_w <= telemetry_plasma_w(l.machine_id) then jsonb_build_object('detected_recipe', null) else '{}'::jsonb end
      || jsonb_build_object('code', m.code, 'server_now', now(),
      'gas_check', case when l.detected_recipe is not null and not coalesce(l.fp_w <= telemetry_plasma_w(l.machine_id), false) then jsonb_strip_nulls(jsonb_build_object(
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

-- ── the chart series (0200), now with the recipe LabVIEW names beside each point ─────────────────────
create or replace function public.telemetry_series(p_machine uuid, p_from timestamptz, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a timestamptz; b timestamptz := least(coalesce(p_to, now()), now()); hide text[] := telemetry_hidden(); step_ int;
begin
  if not telemetry_may_read(p_machine) then raise exception 'NOT_ALLOWED'; end if;
  a := greatest(coalesce(p_from, b - interval '48 hours'), b - interval '90 days');
  select greatest(1, ceil(extract(epoch from max(bucket_at) - min(bucket_at)) / 60 / 360))::int into step_
    from machine_telemetry_hot where machine_id = p_machine and bucket_at >= a and bucket_at <= b;
  return jsonb_build_object('step', coalesce(step_, 1),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('at', hour_at, 'stats', stats - hide, 'recipe', recipe) order by hour_at)
        from machine_telemetry_rollup where machine_id = p_machine and hour_at >= date_trunc('hour', a) and hour_at <= b), '[]'::jsonb),
    'points', coalesce((
      with per_key as (
        select to_timestamp(floor(extract(epoch from h.bucket_at) / (step_ * 60)) * step_ * 60) as at_, e.key as k,
               jsonb_build_array(round(sum((e.value->>0)::numeric * (e.value->>3)::numeric) / sum((e.value->>3)::numeric), 4),
                 min((e.value->>1)::numeric), max((e.value->>2)::numeric), sum((e.value->>3)::numeric)) as v
          from machine_telemetry_hot h, jsonb_each(h.stats - hide) e
         where h.machine_id = p_machine and h.bucket_at >= a and h.bucket_at <= b group by 1, 2)
      , named as (
        select to_timestamp(floor(extract(epoch from h.bucket_at) / (step_ * 60)) * step_ * 60) as at_, mode() within group (order by h.recipe) as recipe
          from machine_telemetry_hot h where h.machine_id = p_machine and h.bucket_at >= a and h.bucket_at <= b and h.recipe is not null group by 1)
      select jsonb_agg(jsonb_build_object('at', y.at_, 'stats', y.s, 'recipe', n.recipe) order by y.at_)
        from (select at_, jsonb_object_agg(k, v) as s from per_key group by at_) y left join named n using (at_)), '[]'::jsonb));
end $$;

-- ── the Run Feed's signals (0200): shift hours on what each reading stands for ─────────────────────────
create or replace function public.run_signal(p_cycle uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c cycles; a timestamptz; b timestamptz; hide text[] := telemetry_hidden(); ev jsonb; al jsonb; sh jsonb; oldest timestamptz; rc jsonb;
begin
  select * into c from cycles where id = p_cycle and deleted_at is null;
  if c.id is null or not telemetry_may_read(c.machine_id) then raise exception 'NOT_ALLOWED'; end if;
  if c.start_at is null or not exists (select 1 from machine_live_state where machine_id = c.machine_id) then
    return jsonb_build_object('connected', false, 'hours', null, 'stage', null, 'events', '[]'::jsonb, 'alarms', '[]'::jsonb, 'shifts', '[]'::jsonb, 'recipes', '[]'::jsonb);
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
    select date_trunc('hour', h.t), jsonb_build_object(
             'temperature_c', jsonb_build_array(avg((h.stats->'temperature_c'->>0)::numeric), min((h.stats->'temperature_c'->>1)::numeric), max((h.stats->'temperature_c'->>2)::numeric)),
             'fp_w', jsonb_build_array(avg((h.stats->'fp_w'->>0)::numeric)), 'pres_chamber_torr', jsonb_build_array(avg((h.stats->'pres_chamber_torr'->>0)::numeric))),
           sum(h.cover)::numeric
      from telemetry_minutes(c.machine_id) h where h.t >= a and h.t <= b and h.plasma
     group by 1),
  per_shift as (
    select floor((extract(epoch from hour_at) + 1800 + 19800 - 28800) / 43200) as n, sum(lit) as lit,
           min((stats->'temperature_c'->>1)::numeric) as lo, max((stats->'temperature_c'->>2)::numeric) as hi,
           percentile_cont(0.5) within group (order by (stats->'fp_w'->>0)::numeric)::numeric as fp,
           percentile_cont(0.5) within group (order by (stats->'pres_chamber_torr'->>0)::numeric)::numeric as pres
      from hours where lit > 0 group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('from', to_timestamp(n * 43200 + 28800 - 19800), 'hours', round(least(lit, 720) / 60, 1),
           'temp_lo', round(lo), 'temp_hi', round(hi), 'fp', round(fp), 'pres', round(pres, 1)) order by n), '[]'::jsonb) into sh from per_shift;

  -- which recipe LabVIEW named, as stretches of the run (a silence over 75 minutes ends one)
  with named as (
    select hour_at as f, hour_at + interval '1 hour' as t, recipe from machine_telemetry_rollup
     where machine_id = c.machine_id and recipe is not null and hour_at >= date_trunc('hour', a) and hour_at <= b and (oldest is null or hour_at < date_trunc('hour', oldest))
    union all
    select bucket_at, bucket_at, recipe from machine_telemetry_hot where machine_id = c.machine_id and recipe is not null and bucket_at >= a and bucket_at <= b),
  marked as (select *, case when recipe is distinct from lag(recipe) over w or f - lag(t) over w > interval '75 minutes' then 1 else 0 end as brk from named window w as (order by f))
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'from', f, 'to', t) order by f), '[]'::jsonb) into rc
    from (select min(recipe) as name, min(f) as f, max(t) as t from (select *, sum(brk) over (order by f) as g from marked) m group by g) z;

  return jsonb_build_object('connected', true, 'hours', cycle_plc_hours(c.id), 'stage', telemetry_stage(c.id), 'events', ev, 'alarms', al, 'shifts', sh, 'recipes', rc);
end $$;

-- ── hours rolled up before 0201 ─────────────────────────────────────────────────────────────────────────
-- 1. an hour whose highest forward power never passed the machine's idle had no plasma at all
update public.machine_telemetry_rollup r set h2_min = 0, growth_min = 0, treat_min = 0
 where r.step_min is null and (r.h2_min > 0 or r.growth_min > 0)
   and (r.stats->'fp_w'->>2)::numeric <= public.telemetry_plasma_w(r.machine_id);
-- 2. a machine whose kept readings are all 5 minutes apart: an hour of at most 12 readings had counted each as 1 minute
update public.machine_telemetry_rollup r
   set cover_min = least(60, r.cover_min * 5), h2_min = least(60, r.h2_min * 5), growth_min = least(60, r.growth_min * 5),
       treat_min = least(60, r.treat_min * 5), step_min = 5
 where r.step_min is null and r.cover_min between 1 and 12
   and r.machine_id in (select s.machine_id from (select distinct machine_id from public.machine_telemetry_hot) s
                          cross join lateral (select bool_and(m.step = 5) as slow from public.telemetry_minutes(s.machine_id) m) x where x.slow);

-- ── O2 is a gas too ─────────────────────────────────────────────────────────────────────────────────────
-- Operators see H2 and no other gas (owner 02-12-2026), but a hand-written O2 still left the database with 0194. It goes the
-- way of CH4 / N2 / Ar now: readings_seen and floor_snapshot drop whatever telemetry_hidden() names, and the column is closed.
create or replace function public.telemetry_hidden() returns text[]
language sql stable security definer set search_path = public as $$
  select case when owner_recipe_unlocked() then '{}'::text[] else array['ch4', 'n2', 'o2', 'co2', 'ar'] end
$$;
do $$
declare r text; cols text := (select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns
  where table_schema = 'public' and table_name = 'readings' and column_name not in ('ch4', 'n2', 'o2', 'ar'));
begin
  foreach r in array array['anon', 'authenticated', 'anonymous'] loop
    continue when not exists (select 1 from pg_roles where rolname = r);
    if has_table_privilege(r, 'public.readings', 'select') or has_any_column_privilege(r, 'public.readings', 'select') then
      execute format('revoke select on public.readings from %I', r);
      execute format('grant select (%s) on public.readings to %I', cols, r);
    end if;
  end loop;
end $$;

do $$ declare f text; begin
  foreach f in array array['telemetry_plasma_w(uuid)', 'telemetry_is_treatment(text)', 'telemetry_minutes(uuid)', 'telemetry_runs(uuid, boolean)',
      'telemetry_signals(uuid)', 'telemetry_rollup_and_prune()', 'cycle_plc_hours(uuid)', 'telemetry_stage(uuid)', 'run_signal(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function public.%s from anonymous', f); end if;
  end loop;
end $$;
grant execute on function public.run_signal(uuid) to authenticated;
grant execute on function public.telemetry_series(uuid, timestamptz, timestamptz) to authenticated;
notify pgrst, 'reload schema';

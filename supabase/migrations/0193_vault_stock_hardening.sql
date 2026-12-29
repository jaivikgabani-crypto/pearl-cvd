-- 0193: entering weight (ct) is compulsory for Laser and Polish; "To put in box" time; quieter "No box"; faster box_board();
-- estimated piece ct at Laser / Polish; gas flows and ended sessions closed on the server. Re-runnable; no existing row is changed.
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0193: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

-- ── 1. entering weight ─────────────────────────────────────────────────────
-- the phone sends total_ct; without it (an old phone) only a weight that is exactly known passes, never an estimate
create or replace function public.entering_ct_given(p jsonb) returns numeric language plpgsql immutable as $$
declare v numeric;
begin
  if not p ? 'total_ct' then return null; end if;
  begin v := nullif(trim(p->>'total_ct'), '')::numeric; exception when others then v := null; end;
  if v is null or v <= 0 or v <> v or v > 1000000 then raise exception 'WEIGHT_REQUIRED (enter the total weight of this lot in ct)'; end if;
  return round(v, 4);
end $$;

create or replace function public.laser_entering_ct(p jsonb, p_batch uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare jid uuid := (p->>'job_id')::uuid; v numeric := entering_ct_given(p); n int; known_n int; known numeric; chos int; ids uuid[]; c record; whole boolean := false;
begin
  select count(*), count(*) filter (where issue_weight > 0), coalesce(sum(issue_weight) filter (where issue_weight > 0), 0), count(*) filter (where piece_type = 'chocolate'), array_agg(piece_id)
    into n, known_n, known, chos, ids from laser_job_inputs where job_id = jid;
  if n = 0 then return; end if;
  if v is null then
    if chos > 0 then
      if known_n = n then v := known; end if;
    else
      select * into c from pieces_ct(ids);
      if c.missing = 0 and not coalesce(c.about, false) then v := c.ct;
      elsif p_batch is not null then
        whole := not exists (select 1 from batch_cells bc where bc.batch_id = p_batch and bc.held_at_cycle is null and bc.deleted_at is null and bc.block_id is not null and bc.block_id <> all(ids));
        if whole then v := batch_weight_now(p_batch); end if;
      end if;
    end if;
    if coalesce(v, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (enter the total weight of this lot in ct)'; end if;
  elsif known_n < n and v <= known then
    raise exception 'TOTAL_WEIGHT_TOO_SMALL (the lot weighs more than the % ct of the pieces already weighed)', known;
  end if;
  if not p ? 'total_ct' then return; end if;
  update laser_jobs set input_weight = v where id = jid;
  if n = 1 then update laser_job_inputs set issue_weight = v where job_id = jid; end if;
end $$;

create or replace function public.polish_entering_ct(p jsonb, p_job uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare v numeric := entering_ct_given(p); ids uuid[]; bid uuid; c record;
begin
  select batch_id into bid from polish_jobs where id = p_job;
  select array_agg(piece_id) into ids from polish_job_pieces where job_id = p_job;
  if v is null then
    select * into c from pieces_ct(ids);
    if c.missing = 0 and not coalesce(c.about, false) then v := c.ct;
    elsif bid is not null and not exists (select 1 from batch_cells bc where bc.batch_id = bid and bc.held_at_cycle is null and bc.deleted_at is null and coalesce(bc.seed_id, bc.block_id) <> all(ids)) then
      v := batch_weight_now(bid);
    end if;
    if coalesce(v, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (enter the total weight of this lot in ct)'; end if;
  end if;
  if p ? 'total_ct' then update polish_jobs set weight_in = v where id = p_job; end if;
end $$;

select pg_temp.patch('public.laser_issue(jsonb,timestamptz)', '/* 0193 ct */',
  E'  if cardinality(fin) > 0 then\n    update laser_job_inputs set was_finished',
  E'  if not replay then perform laser_entering_ct(p, bid); end if;   /* 0193 ct */\n  if cardinality(fin) > 0 then\n    update laser_job_inputs set was_finished');

select pg_temp.patch('public.polish_issue(jsonb,timestamptz)', '/* 0193 ct */',
  $o$if n = 0 then raise exception 'NO_PIECES'; end if;$o$,
  $o$if n = 0 then raise exception 'NO_PIECES'; end if;
  perform polish_entering_ct(p, jid);   /* 0193 ct */$o$);

-- the approval hands the lot to polish: what the approver enters, else what the laser weighed less the held pieces
select pg_temp.patch('public.laser_release(handovers,jsonb,timestamptz)', 'lot_ct numeric;',
  'hid uuid;', 'hid uuid; lot_ct numeric; held_ct numeric := 0; given_ct numeric; all_ct numeric; part_ct numeric;');
select pg_temp.patch('public.laser_release(handovers,jsonb,timestamptz)', '/* 0193 lot */',
  $o$sd := coalesce(nullif(p->>'side', ''), s.side);$o$,
  $o$lot_ct := nullif(laser_send_json(h)->>'weight', '')::numeric;   /* 0193 lot */
  sd := coalesce(nullif(p->>'side', ''), s.side);$o$);
select pg_temp.patch('public.laser_release(handovers,jsonb,timestamptz)', '/* 0193 held */',
  'held := held || o.piece_id;', 'held := held || o.piece_id; held_ct := held_ct + wt;   /* 0193 held */');
select pg_temp.patch('public.laser_release(handovers,jsonb,timestamptz)', '/* 0193 total */',
  $o$  for x in select value from jsonb_array_elements(jsonb_build_array(case when cells$o$,
  $o$  given_ct := entering_ct_given(p); all_ct := coalesce(given_ct, lot_ct - held_ct);   /* 0193 total */
  if coalesce(all_ct, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (enter the total weight going to polish in ct)'; end if;
  if cells is not null and stock is not null then   -- two polish jobs: each gets its share, by weight (by count when a piece has none)
    select case when w.missing = 0 and r.missing = 0 and w.ct + r.ct > 0 then round(all_ct * w.ct / (w.ct + r.ct), 4) else round(all_ct * w.n / cardinality(ids), 4) end into part_ct
      from (select (pieces_ct(y.a)).*, cardinality(y.a) n from (select array(select u from unnest(ids) u where exists (select 1 from batch_cells b where b.batch_id = bid and b.held_at_cycle is null and b.block_id = u)) a) y) w,
           (select (pieces_ct(y.a)).* from (select array(select u from unnest(ids) u where not exists (select 1 from batch_cells b where b.batch_id = bid and b.held_at_cycle is null and b.block_id = u)) a) y) r;
  end if;
  for x in select value from jsonb_array_elements(jsonb_build_array(case when cells$o$);
select pg_temp.patch('public.laser_release(handovers,jsonb,timestamptz)', '/* 0193 share */',
  $o$perform station_guard('polish.issue', x);$o$,
  $o$x := x || jsonb_build_object('total_ct', case when part_ct is null then all_ct when x ? 'batch_id' then part_ct else all_ct - part_ct end);   /* 0193 share */
    perform station_guard('polish.issue', x);$o$);

select pg_temp.patch('public.laser_output(jsonb,timestamptz)', 'laser_output_id, weight_in)',
  'notes, laser_output_id)', 'notes, laser_output_id, weight_in)');
select pg_temp.patch('public.laser_output(jsonb,timestamptz)', '(s->>''id'')::uuid, jnum(s, ''weight''));',
  '(s->>''id'')::uuid);', '(s->>''id'')::uuid, jnum(s, ''weight''));');

-- ── 2. "To put in box": a chocolate shows when its cycle ended ─────────────
select pg_temp.patch('public.box_waiting_rows()', '/* 0193 at */',
  'ch.created_at at, ch.box_id', 'coalesce(c.end_at, ch.created_at) /* 0193 at */ at, ch.box_id');

-- ── 3. "No box": only real gaps. Stock from before the vault was in use (never in a box) is not one, and what already waits
-- in "To put in box" is not counted twice ───────────────────────────────────
create or replace function public.box_outside() returns jsonb language sql stable security definer set search_path to 'public' as $$
  with vis as (select array(select visible_site_ids()) s), t0 as (select started_at t from box_placement_start),
  w as materialized (select * from box_waiting_rows()),
  wp as materialized (select id from w where kind = 'chocolate' union select unnest(blocks) from w union select unnest(seeds) from w),
  x as (select c.id, 'chocolate' ty, c.chocolate_no no, c.updated_at at from chocolates c, vis where c.box_id is null and c.deleted_at is null and c.status = 'available' and c.site_id = any(vis.s)
          and (c.last_box_id is not null or c.created_at >= (select t from t0)) and not exists (select 1 from wp where wp.id = c.id)
    union all select k.id, 'block', k.block_no, k.updated_at from blocks k, vis where k.box_id is null and k.last_box_id is not null and k.deleted_at is null and k.status = 'available' and k.site_id = any(vis.s)
          and not exists (select 1 from wp where wp.id = k.id)
    union all select d.id, 'seed', d.seed_no, d.updated_at from seeds d, vis where d.box_id is null and d.last_box_id is not null and d.deleted_at is null and d.status = 'available' and d.site_id = any(vis.s)
          and not exists (select 1 from wp where wp.id = d.id)
    union all select p.id, 'packet', p.box_no, p.created_at from storage_boxes p, vis where p.purpose = 'packet' and p.active and p.in_box_id is null and p.site_id = any(vis.s)
          and (p.created_at >= (select t from t0) or exists (select 1 from box_ledger l where l.lot_kind = 'packet' and l.lot_id = p.id and l.from_vault_id is not null))
          and (exists (select 1 from blocks k where k.box_id = p.id and k.deleted_at is null and k.status = 'available' and not piece_at_work(k.id))
            or exists (select 1 from seeds d where d.box_id = p.id and d.deleted_at is null and d.status = 'available' and not piece_at_work(d.id)))
          and not exists (select 1 from w where w.id = p.id or w.packet_id = p.id))
  select jsonb_build_object('chocolates', (select count(*) from x where ty = 'chocolate'), 'pieces', (select count(*) from x where ty in ('block', 'seed')),
    'packets', (select count(*) from x where ty = 'packet'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'type', y.ty, 'no', y.no)) from (select * from x order by at desc limit 100) y), '[]'::jsonb)) $$;

-- ── 4. box_board(): one box_piece_state() per piece, and lookups that use the indexes ──
do $$
declare src text := pg_get_functiondef('public.box_board()'::regprocedure);
begin
  if src like '%) bs%' then return; end if;
  src := replace(replace(src, 'box_piece_state(k.id)', 'bs.state'), 'box_piece_state(s.id)', 'bs.state');
  if position('limit 1) bc on true' in src) = 0 or position('from seeds s where s.box_id = b.id' in src) = 0 then raise exception '0193: box_board() text not found'; end if;
  src := replace(src, 'limit 1) bc on true', 'limit 1) bc on true cross join lateral (select box_piece_state(k.id) state offset 0) bs');
  execute replace(src, 'from seeds s where s.box_id = b.id', 'from seeds s cross join lateral (select box_piece_state(s.id) state offset 0) bs where s.box_id = b.id');
end $$;

create index if not exists chocolates_batch_idx on public.chocolates (batch_id) where batch_id is not null;

-- same rule, written as two lookups (the OR across both tables read every faced job)
create or replace function public.batch_is_faced(p_batch uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  with g as (select coalesce((select max(c.end_at) from cycles c where c.batch_id = p_batch and c.status = 'completed' and c.deleted_at is null), '-infinity') at)
  select exists (select 1 from g, laser_jobs lj join laser_job_inputs i on i.job_id = lj.id
                  where lj.batch_id = p_batch and 'Same Ht Facing' = any(coalesce(lj.processes, '{}')) and i.status = 'received' and lj.deleted_at is null and i.received_at >= g.at)
      or exists (select 1 from g, chocolates ch join laser_job_inputs i on i.piece_id = ch.id and i.piece_type = 'chocolate' join laser_jobs lj on lj.id = i.job_id
                  where ch.batch_id = p_batch and 'Same Ht Facing' = any(coalesce(lj.processes, '{}')) and i.status = 'received' and lj.deleted_at is null and i.received_at >= g.at) $$;

-- piece_id = any(..) and the output lookup apart, so each uses its index
select pg_temp.patch('public.box_piece_state(uuid)', '/* 0193 faced */',
  $o$where i.status = 'received' and i.received_at >= grown_at and (i.piece_id in (p_id, cho) or exists (select 1 from laser_job_outputs o where o.input_id = i.id and o.piece_id = p_id)))$o$,
  $o$where i.status = 'received' and i.received_at >= grown_at and i.piece_id = any(array[p_id, cho]))   /* 0193 faced */
     or exists (select 1 from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id join laser_jobs j on j.id = i.job_id and j.deleted_at is null and 'Same Ht Facing' = any(coalesce(j.processes, '{}'))
              where o.piece_id = p_id and i.status = 'received' and i.received_at >= grown_at)$o$);

-- ── 5. a batch piece away at Laser / Polish with no weight of its own keeps the share taken off the Lab Floor ──
select pg_temp.patch('public.stock_zones(integer)', 'apart_each as',
  $o$apart as (select bc.batch_id, count(*)::int n, sum(coalesce(o.ct, b.total_weight / nullif(b.total_pieces, 0), 0)) ct
            from one o$o$,
  $o$apart_each as (select distinct on (o.id) o.id pid, bc.batch_id, coalesce(o.ct, b.total_weight / nullif(b.total_pieces, 0)) ct
            from one o$o$);
select pg_temp.patch('public.stock_zones(integer)', 'apart as (select batch_id',
  $o$where o.t <> 'batch' group by bc.batch_id),$o$,
  $o$where o.t <> 'batch' order by o.id),
  apart as (select batch_id, count(*)::int n, sum(coalesce(ct, 0)) ct from apart_each group by batch_id),$o$);
select pg_temp.patch('public.stock_zones(integer)', 'else coalesce(it.ct, e.ct)',
  $o$case when a.n > 0 then greatest(it.ct - a.ct, 0) else it.ct end ct, it.h, it.note,$o$,
  $o$case when a.n > 0 then greatest(it.ct - a.ct, 0) else coalesce(it.ct, e.ct) end ct, it.h, it.note, it.ct is null and e.ct is not null about,$o$);
select pg_temp.patch('public.stock_zones(integer)', 'e.pid = it.id',
  $o$from one it left join apart a on a.batch_id = it.id$o$, $o$from one it left join apart a on a.batch_id = it.id left join apart_each e on e.pid = it.id$o$);
select pg_temp.patch('public.stock_zones(integer)', 'bool_or(about) about',
  $o$round(coalesce(sum(ct), 0), 2) ct from counted$o$, $o$round(coalesce(sum(ct), 0), 2) ct, bool_or(about) about from counted$o$);
select pg_temp.patch('public.stock_zones(integer)', '''about'', coalesce((select bool_or',
  $o$'ct', coalesce((select sum(ct) from subs where subs.z = zn.z), 0),$o$,
  $o$'ct', coalesce((select sum(ct) from subs where subs.z = zn.z), 0), 'about', coalesce((select bool_or(about) from subs where subs.z = zn.z), false),$o$);
select pg_temp.patch('public.stock_zones(integer)', '''ct'', ct, ''about'', about)',
  $o$jsonb_build_object('sub', sub, 'pcs', pcs, 'ch', ch, 'ct', ct)$o$, $o$jsonb_build_object('sub', sub, 'pcs', pcs, 'ch', ch, 'ct', ct, 'about', about)$o$);
select pg_temp.patch('public.stock_zones(integer)', '''about'', c.about',
  $o$'note', c.note, 'pcs', c.n)$o$, $o$'note', c.note, 'pcs', c.n, 'about', c.about)$o$);

-- ── 6. security ────────────────────────────────────────────────────────────
-- a session that was signed out or closed takes no work done after that (1 h grace, as for expiry: phone clocks)
select pg_temp.patch('public.sync_push(jsonb)', '/* 0193 ended */',
  $o$and at <= s.expires_at + interval '1 hour'$o$,
  $o$and at <= s.expires_at + interval '1 hour' and (s.ended_at is null or at <= s.ended_at + interval '1 hour') and p.deleted_at is null   /* 0193 ended */$o$);

-- gas flows are the recipe (telemetry_hidden, 0187): for everyone but the Owner they never leave the readings table either
create or replace function public.readings_seen(p_cycles uuid[]) returns setof public.readings
language sql stable security definer set search_path to 'public' as $$
  with h as (select coalesce(jsonb_object_agg(k, null), '{}'::jsonb) n from unnest(telemetry_hidden()) k)
  select (jsonb_populate_record(r, h.n)).* from h, readings r
   where r.cycle_id = any(p_cycles) and r.deleted_at is null and r.site_id in (select visible_site_ids()) $$;
select pg_temp.patch('public.floor_snapshot()', '- telemetry_hidden()', $o$to_jsonb(r) - 'created_by'$o$, $o$to_jsonb(r) - telemetry_hidden() - 'created_by'$o$);
select pg_temp.patch('public.run_pages()', 'readings_seen', 'join readings r on r.cycle_id = cur.id', 'join readings_seen(array(select id from cur)) r on r.cycle_id = cur.id');

do $$
declare r text; f text; cols text := (select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns
  where table_schema = 'public' and table_name = 'readings' and column_name not in ('ch4', 'n2', 'ar'));
begin
  revoke all on function public.readings_seen(uuid[]) from public;
  foreach r in array array['anon', 'authenticated', 'anonymous'] loop
    continue when not exists (select 1 from pg_roles where rolname = r);
    foreach f in array array['entering_ct_given(jsonb)', 'laser_entering_ct(jsonb,uuid)', 'polish_entering_ct(jsonb,uuid)'] loop
      execute format('revoke all on function public.%s from public, %I', f, r);
    end loop;
    if has_table_privilege(r, 'public.readings', 'select') or has_any_column_privilege(r, 'public.readings', 'select') then
      execute format('revoke select on public.readings from %I', r);
      execute format('grant select (%s) on public.readings to %I', cols, r);
    end if;
    if r <> 'anon' then execute format('grant execute on function public.readings_seen(uuid[]) to %I', r); end if;
  end loop;
  revoke all on function public.box_outside() from public;
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.box_board()', 'execute') then
      execute format('grant execute on function public.box_outside() to %I', r); end if;
  end loop;
end $$;

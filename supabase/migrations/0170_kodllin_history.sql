-- 0170 · one history for a run: Kodllin, the sheet and this app together (owner 24-12-2026)
-- Kodllin often made a new batch for the same run after a few cycles, and batches taken over from the sheet start at cycle 3, 5, 9 …
-- 1. batch_history_links: "the earlier cycles of this batch are in that batch". More than one is possible (P00324: cycles 1, 2 and 4-5 are in three batches). Links only
--    join the story; no cycle, piece or batch is moved or changed.
-- 2. sheet_cycles: a cycle typed in from the paper sheet (0171 has the form). A table of its own on purpose: start rules, weights, counts and reports of the live
--    floor never see it, only the history does. A Kodllin cycle has its kodllin_id; the rest is made in this app.
-- 3. history_search(): batches that may hold the earlier cycles, best match first (same machine + run name, cycle numbers that fit, piece count, height).
-- 4. batch_timeline() / piece_timeline(): every cycle with its era, hours, height and weight in one answer; the phone adds up the totals.
-- 5. A batch made here that goes on from linked cycles starts with the next number (after cycle 3 comes 4).
-- Additive: old phones keep working.

create table if not exists public.batch_history_links (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), batch_id uuid not null references public.batches(id), from_batch_id uuid not null references public.batches(id),
  note text, at timestamptz not null, person_id uuid references public.people(id), constraint batch_history_links_self check (batch_id <> from_batch_id));
comment on table public.batch_history_links is 'The earlier cycles of batch_id are in from_batch_id (often a Kodllin batch of the same run). Only the history is joined, nothing is moved.';
create table if not exists public.sheet_cycles (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), batch_id uuid not null references public.batches(id), cycle_no int not null check (cycle_no between 1 and 60), machine_id uuid references public.machines(id),
  run_no text, start_at timestamptz not null, end_at timestamptz, run_hours numeric(8,2) check (run_hours > 0), pieces int check (pieces > 0), h_in numeric(6,2), h_out numeric(6,2), w_in numeric(10,3), w_out numeric(10,3), is_final boolean not null default false,
  note text, person_id uuid references public.people(id), constraint sheet_cycles_times check (end_at is null or end_at > start_at));
comment on table public.sheet_cycles is 'Earlier cycles typed in from the paper sheet (Sheet backlog). Only for the history of a batch and its next cycle number, never part of the live floor.';
do $$ declare t text; begin
  foreach t in array array['batch_history_links', 'sheet_cycles'] loop
    perform app_std_table(t::regclass);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (site_id in (select visible_site_ids()))', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create unique index if not exists sheet_cycles_once on public.sheet_cycles(batch_id, cycle_no) where deleted_at is null;
do $$ declare t text := 'batch_history_links'; begin
  perform app_std_table(t::regclass);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t || '_read', t);
  execute format('create policy %I on public.%I for select to authenticated using (site_id in (select visible_site_ids()))', t || '_read', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select on public.%I to authenticated', t);
end $$;
create unique index if not exists batch_history_links_once on public.batch_history_links(batch_id, from_batch_id) where deleted_at is null;
create index if not exists batch_history_links_from on public.batch_history_links(from_batch_id) where deleted_at is null;

-- the batch and everything its history goes back to
create or replace function public.batch_chain(p_batch uuid) returns table(id uuid, depth int) language sql stable security definer set search_path to 'public' as $function$
  with recursive ch(id, depth, path) as (
      select p_batch, 0, array[p_batch]
    union all
      select l.from_batch_id, ch.depth + 1, ch.path || l.from_batch_id from ch join batch_history_links l on l.batch_id = ch.id and l.deleted_at is null
       where ch.depth < 12 and l.from_batch_id <> all(ch.path))
  select ch.id, min(ch.depth) from ch group by 1 $function$;

-- the highest cycle number in the linked batches and on the sheet (0 = nothing)
create or replace function public.batch_history_last(p_batch uuid) returns int language sql stable security definer set search_path to 'public' as $function$
  select greatest(coalesce((select max(c.cycle_no) from batch_chain(p_batch) ch join cycles c on c.batch_id = ch.id and c.deleted_at is null where ch.depth > 0), 0),
                  coalesce((select max(c.cycle_no) from batch_chain(p_batch) ch join sheet_cycles c on c.batch_id = ch.id and c.deleted_at is null), 0))::int $function$;

-- one cycle for the timeline. Kodllin wrote the weight AFTER the cycle into "weight entering" (546 of 568 are the chocolate's weight), so it counts as the weight out.
create or replace function public.cycle_story_json(c cycles) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', c.id, 'batch_id', c.batch_id, 'batch_no', b.batch_no, 'no', c.cycle_no, 'era', case when c.kodllin_id is not null then 'kodllin' else 'live' end,
    'machine', (select code from machines where id = c.machine_id), 'run', c.run_no, 'start', c.start_at, 'end', c.end_at, 'running', c.status = 'running' and c.kodllin_id is null, 'final', c.is_final,
    'hours', case when c.run_hours > 0 then c.run_hours when c.kodllin_id is null then cycle_deposition_hours(c.id) end,
    'pcs', coalesce(h.n, nullif(b.total_pieces, 0)), 'h_in', coalesce(h.s, c.avg_batch_height), 'h_out', coalesce(h.f, c.avg_growth, case when c.end_at is not null then ch.height end),
    'w_in', case when c.kodllin_id is null then c.weight_entering end, 'w_out', coalesce(c.output_weight, ch.weight, case when c.kodllin_id is not null then c.weight_entering end),
    'chocolate', ch.chocolate_no, 'mkb', c.mkb_pct, 'out', c.output_type, 'note', nullif(trim(c.end_remark), ''))
  from batches b left join chocolates ch on ch.id = c.output_chocolate_id
    left join lateral (select round(avg(x.start_height), 2) s, round(avg(x.final_height), 2) f, nullif(count(*), 0) n from cycle_cell_heights x where x.cycle_id = c.id) h on true
  where b.id = c.batch_id $function$;
create or replace function public.sheet_story_json(s sheet_cycles) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', s.id, 'batch_id', s.batch_id, 'batch_no', (select batch_no from batches where id = s.batch_id), 'no', s.cycle_no, 'era', 'sheet', 'machine', (select code from machines where id = s.machine_id), 'run', s.run_no,
    'start', s.start_at, 'end', s.end_at, 'running', false, 'final', s.is_final, 'hours', s.run_hours, 'pcs', s.pieces, 'h_in', s.h_in, 'h_out', s.h_out, 'w_in', s.w_in, 'w_out', s.w_out, 'note', nullif(trim(s.note), ''),
    'by', (select name from people where id = s.person_id)) $function$;

create or replace function public.history_batch_json(p_batch uuid) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('batch_id', b.id, 'batch_no', b.batch_no, 'machine', p.machine, 'run', coalesce(b.ident_run, (select run_no from cycles where batch_id = b.id and deleted_at is null and run_no is not null order by cycle_no desc limit 1)),
    'kodllin', b.kodllin_id is not null, 'code', b.kodllin_batch_code, 'pieces', b.total_pieces, 'status', b.status)
  from batches b left join pe_batches(array[p_batch]) p on p.id = b.id where b.id = p_batch $function$;

create or replace function public.batch_timeline(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare b batches; t0 timestamptz;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from batches where id = p_batch and site_id = any(array(select visible_site_ids())) and deleted_at is null; if b.id is null then return null; end if;
  select min(start_at) into t0 from cycles where batch_id = b.id and deleted_at is null;
  return jsonb_build_object('batch', history_batch_json(b.id),
    'links', coalesce((select jsonb_agg(history_batch_json(l.from_batch_id) || jsonb_build_object('id', l.id, 'of', l.batch_id, 'note', l.note, 'at', l.at, 'by', (select name from people where id = l.person_id)) order by ch.depth, l.at)
        from batch_chain(b.id) ch join batch_history_links l on l.batch_id = ch.id and l.deleted_at is null), '[]'::jsonb),
    'next', coalesce((select jsonb_agg(history_batch_json(l.batch_id) order by l.at) from batch_history_links l where l.from_batch_id = b.id and l.deleted_at is null), '[]'::jsonb),
    -- of a linked batch only what came before this batch's own first cycle
    'cycles', coalesce((select jsonb_agg(cycle_story_json(c) order by c.cycle_no, c.start_at) from batch_chain(b.id) ch join cycles c on c.batch_id = ch.id and c.deleted_at is null
        where ch.depth = 0 or t0 is null or c.start_at < t0), '[]'::jsonb)
      || coalesce((select jsonb_agg(sheet_story_json(c) order by c.cycle_no) from batch_chain(b.id) ch join sheet_cycles c on c.batch_id = ch.id and c.deleted_at is null), '[]'::jsonb));
end $function$;

-- the same for one piece: every batch the piece (or the piece it grew from) was in, only the cycles it was in the machine, with its own height; then what these batches link back to
create or replace function public.piece_timeline(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare sites uuid[] := array(select visible_site_ids()); own jsonb; paper jsonb; ids uuid[]; cyc uuid[]; t0 timestamptz; lk jsonb; rest jsonb;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  if p_type = 'chocolate' then
    select array[x.batch_id] into ids from chocolates x where x.id = p_id and x.site_id = any(sites) and x.batch_id is not null;
    select jsonb_agg(cycle_story_json(c)), array_agg(c.id), min(c.start_at) into own, cyc, t0
      from chocolates x join cycles c on c.batch_id = x.batch_id and c.deleted_at is null left join cycles o on o.id = x.origin_cycle_id where x.id = p_id and x.batch_id = any(ids) and (o.id is null or c.cycle_no <= o.cycle_no);
    select jsonb_agg(sheet_story_json(c)) into paper from chocolates x join sheet_cycles c on c.batch_id = x.batch_id and c.deleted_at is null left join cycles o on o.id = x.origin_cycle_id where x.id = p_id and x.batch_id = any(ids) and (o.id is null or c.cycle_no <= o.cycle_no);
  else
    with recursive line(t, id) as (
        select p_type, p_id
      union
        select case when b.seed_id is not null then 'seed' else 'block' end, coalesce(b.seed_id, b.parent_block_id) from line l join blocks b on l.t = 'block' and b.id = l.id where coalesce(b.seed_id, b.parent_block_id) is not null),
    -- a block that left its chocolate after cycle N has nothing to do with the later cycles of that batch
    lim as (select o.batch_id, o.cycle_no from blocks b join chocolates x on x.id = b.chocolate_id join cycles o on o.id = x.origin_cycle_id where p_type = 'block' and b.id = p_id and b.status <> 'in_batch'),
    cell as (select z.id, z.batch_id, z.cell_no, coalesce(z.added_at_cycle, 0) lo, least(coalesce(z.held_at_cycle - 1, 999), coalesce((select max(lim.cycle_no) from lim where lim.batch_id = z.batch_id), 999)) hi
               from (select bc.* from batch_cells bc join line l on (l.t = 'seed' and bc.seed_id = l.id) or (l.t = 'block' and bc.block_id = l.id)
                     union select bc.* from batch_cells bc where p_type = 'seed' and bc.block_id in (select id from blocks where seed_id = p_id)) z join batches b on b.id = z.batch_id and b.site_id = any(sites) where z.deleted_at is null),
    hit as (select distinct on (c.id) c.id cid, c cy, cell.cell_no, x.start_height, x.final_height from cell join cycles c on c.batch_id = cell.batch_id and c.deleted_at is null and c.cycle_no between cell.lo and cell.hi
              left join cycle_cell_heights x on x.cycle_id = c.id and x.cell_id = cell.id order by c.id, x.final_height nulls last)
    select (select array_agg(distinct cell.batch_id) from cell),
           (select jsonb_agg(sheet_story_json(c) || '{"avg": true}'::jsonb) from sheet_cycles c where c.deleted_at is null and exists (select 1 from cell where cell.batch_id = c.batch_id and c.cycle_no between cell.lo and cell.hi)),
           jsonb_agg(cycle_story_json(hit.cy) || jsonb_strip_nulls(jsonb_build_object('cell', hit.cell_no, 'h_in', hit.start_height, 'h_out', hit.final_height)) || jsonb_build_object('avg', coalesce(hit.final_height, hit.start_height) is null)),
           array_agg(hit.cid), min((hit.cy).start_at) into ids, paper, own, cyc, t0 from hit;
  end if;
  if ids is null then return null; end if;
  select coalesce(jsonb_agg(history_batch_json(l.from_batch_id) || jsonb_build_object('id', l.id, 'of', l.batch_id, 'note', l.note, 'at', l.at)), '[]'::jsonb) into lk
    from (select distinct l.* from unnest(ids) i cross join lateral batch_chain(i) ch join batch_history_links l on l.batch_id = ch.id and l.deleted_at is null) l;
  with ch as (select distinct ch.id from unnest(ids) i cross join lateral batch_chain(i) ch where ch.id <> all(ids))
  select coalesce((select jsonb_agg(cycle_story_json(c) || '{"avg": true}'::jsonb) from ch join cycles c on c.batch_id = ch.id and c.deleted_at is null where (t0 is null or c.start_at < t0) and c.id <> all(coalesce(cyc, '{}'))), '[]'::jsonb)
      || coalesce((select jsonb_agg(sheet_story_json(c) || '{"avg": true}'::jsonb) from ch join sheet_cycles c on c.batch_id = ch.id and c.deleted_at is null), '[]'::jsonb) into rest;
  return jsonb_build_object('links', lk, 'next', '[]'::jsonb, 'cycles', coalesce(own, '[]'::jsonb) || coalesce(paper, '[]'::jsonb) || rest);
end $function$;

-- which batches may hold the earlier cycles. p_batch: the batch that needs them (null while a batch is being made). Empty search: only good guesses.
create or replace function public.history_search(p_batch uuid default null, p_q text default null, p_limit int default 30) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare mk text; my text; mm text; q text := nullif(trim(coalesce(p_q, '')), ''); toks text[]; codes uuid[] := '{}'; bad uuid[] := '{}'; f int; t0 timestamptz; h0 numeric; pcs int;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  if p_batch is not null then
    select p.key, p.yy, p.machine, b.total_pieces into mk, my, mm, pcs from pe_batches(array[p_batch]) p join batches b on b.id = p.id; if not found then return '[]'::jsonb; end if;
    select min(c.cycle_no), min(c.start_at), (array_agg(coalesce((select avg(start_height) from cycle_cell_heights where cycle_id = c.id), c.avg_batch_height) order by c.cycle_no))[1] into f, t0, h0 from cycles c where c.batch_id = p_batch and c.deleted_at is null;
    bad := array(select id from batch_chain(p_batch)) || array(with recursive dn(id, d) as (select p_batch, 0 union select l.batch_id, dn.d + 1 from dn join batch_history_links l on l.from_batch_id = dn.id and l.deleted_at is null where dn.d < 12) select id from dn);
  end if;
  if q is not null then
    toks := array(select x from regexp_split_to_table(regexp_replace(upper(q), '[^A-Z0-9]+', ' ', 'g'), '\s+') x where x <> '');
    codes := array(select (x->>'batch_id')::uuid from jsonb_array_elements(coalesce(pe_lookup(q), '[]'::jsonb)) x where x->>'batch_id' is not null union select (x->>'id')::uuid from jsonb_array_elements(coalesce(pe_lookup(q), '[]'::jsonb)) x where x->>'kind' = 'batch');
  elsif p_batch is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(z.j order by z.score desc, z.last_at desc nulls last) from (
    select s.score, s.last_at, history_batch_json(s.id) || jsonb_build_object('score', s.score, 'same_run', s.same_run, 'same_machine', s.same_machine, 'fits', s.fits, 'lo', s.lo, 'hi', s.hi, 'n', s.n, 'start', s.first_at, 'end', s.last_at, 'hours', s.hours,
        'h_out', s.h_out, 'w_out', s.w_out, 'used_by', (select b2.batch_no from batch_history_links l join batches b2 on b2.id = l.batch_id where l.from_batch_id = s.id and l.deleted_at is null limit 1)) j
      from (select x.*, (case when x.same_run then 4 else 0 end) + (case when x.same_machine then 2 else 0 end) + (case when x.fits then 2 else 0 end) + (case when x.pieces = pcs then 2 when abs(x.pieces - pcs) <= 3 then 1 else 0 end)
                    + (case when abs(x.h_out - h0) <= 0.3 then 2 when abs(x.h_out - h0) <= 0.8 then 1 else 0 end) score
              from (select p.id, b.total_pieces pieces, coalesce(p.key = mk and (p.yy is null or my is null or p.yy = my), false)
                             or (mk is not null and exists (select 1 from cycles c cross join lateral pe_run_parts(c.run_no) rp where c.batch_id = p.id and c.deleted_at is null and rp.key = mk and coalesce(rp.yy, my) is not distinct from my)) same_run, coalesce(p.machine = mm, false) same_machine,
                           cy.*, (f is null or cy.hi < f) fits,
                           upper(concat_ws(' ', b.batch_no, regexp_replace(b.batch_no, '[^A-Za-z0-9]', '', 'g'), b.kodllin_batch_code, p.machine, p.key, p.yy, b.ident_run, regexp_replace(coalesce(b.ident_run, ''), '[^A-Za-z0-9]', '', 'g'), cy.runs, regexp_replace(cy.runs, '[^A-Za-z0-9 ]', '', 'g'), b.former_nos::text)) hay
                      from pe_batches() p join batches b on b.id = p.id
                      join lateral (select min(c.cycle_no) lo, max(c.cycle_no) hi, count(*) n, min(c.start_at) first_at, max(coalesce(c.end_at, c.start_at)) last_at, sum(c.run_hours) hours, string_agg(distinct c.run_no, ' ') runs,
                                           (array_agg(c.avg_growth order by c.cycle_no desc))[1] h_out, (array_agg(coalesce(c.output_weight, c.weight_entering) order by c.cycle_no desc))[1] w_out
                                      from cycles c where c.batch_id = p.id and c.deleted_at is null) cy on cy.n > 0
                     where p.id <> all(bad) and (t0 is null or cy.first_at < t0)) x
             where case when q is null then (x.same_run and x.same_machine) or (x.same_run and x.fits and x.pieces = pcs and abs(x.h_out - h0) <= 0.5) or (x.same_machine and x.fits and x.pieces = pcs and abs(x.h_out - h0) <= 0.3)
                        else x.id = any(codes) or not exists (select 1 from unnest(toks) k where position(k in x.hay) = 0) end) s
     order by s.score desc, s.last_at desc nulls last limit greatest(1, least(p_limit, 60))) z), '[]'::jsonb);
end $function$;

-- kind history.link: {batch_id, add: [batch ids], remove: [batch ids], note}; also from a new batch (batch.load … history: [ids])
create or replace function public.history_link(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare b batches; x uuid; s batches; t0 timestamptz; n int := 0; d int := 0; who uuid := coalesce(signer_of(p), current_person_id());
begin
  select * into b from batches where id = (p->>'batch_id')::uuid and site_id = any(array(select visible_site_ids())) and deleted_at is null for update; if b.id is null then raise exception 'UNKNOWN_BATCH'; end if;
  select min(start_at) into t0 from cycles where batch_id = b.id and deleted_at is null;
  for x in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'remove', '[]'::jsonb)) loop
    update batch_history_links set deleted_at = p_at where batch_id = b.id and from_batch_id = x and deleted_at is null; if found then d := d + 1; end if;
  end loop;
  for x in select distinct (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'add', '[]'::jsonb)) loop
    select * into s from batches where id = x and site_id = b.site_id and deleted_at is null; if s.id is null then raise exception 'UNKNOWN_BATCH'; end if;
    if exists (select 1 from batch_chain(s.id) c where c.id = b.id) then raise exception 'HISTORY_LOOP (% goes on from this batch already)', s.batch_no; end if;
    if not exists (select 1 from cycles where batch_id = s.id and deleted_at is null) then raise exception 'HISTORY_EMPTY (% has no cycles)', s.batch_no; end if;
    if t0 is not null and not exists (select 1 from cycles where batch_id = s.id and deleted_at is null and start_at < t0) then raise exception 'HISTORY_LATER (the cycles of % came after this batch, not before)', s.batch_no; end if;
    insert into batch_history_links(site_id, batch_id, from_batch_id, note, at, person_id) values (b.site_id, b.id, s.id, nullif(trim(p->>'note'), ''), p_at, who)
      on conflict (batch_id, from_batch_id) where deleted_at is null do nothing; if found then n := n + 1; end if;
  end loop;
  return jsonb_build_object('batch_id', b.id, 'added', n, 'removed', d, 'last', batch_history_last(b.id));
end $function$;
create or replace function public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'defect.report' then
    r := defect_report(p, p_at);
    if jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then update defect_reports set plans = p->'plans' where id = (r->>'report_id')::uuid; end if;
    perform run_plans_save(c, p, p_at, null, (r->>'report_id')::uuid) from defect_reports d join cycles c on c.id = d.cycle_id where d.id = (r->>'report_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    return r;
  end if;
  if p_kind in ('plan.add', 'plan.close', 'handover.seen') then return run_handover_act(p_kind, p, p_at); end if;
  if p_kind = 'cycle.shutdown' then
    r := cycle_shutdown(p, p_at);
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
    return r;
  end if;
  if p_kind = 'cycle.stage' then return cycle_stage_add(p, p_at); end if;
  if p_kind = 'leak.test' then return cycle_leak_test(p, p_at); end if;
  if p_kind = 'cycle.stop' then return cycle_stop(p, p_at); end if;
  if p_kind = 'cycle.resume' then return cycle_resume(p, p_at); end if;
  if p_kind = 'cycle.reopen' then return cycle_reopen(p, p_at); end if;
  if p_kind = 'cycle.laser_plan' then return cycle_laser_plan(p, p_at); end if;
  if p_kind = 'packet.split' then return packet_split(p, p_at); end if;
  if p_kind = 'heat.round' then return heat_round(p, p_at); end if;
  if p_kind = 'admin.override' then return admin_override(p, p_at); end if;
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then r := laser_receive_separate(p, p_at); return r || laser_separate_packet(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'hold.decide' then return hold_decide(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'batch.pieces' then return batch_pieces(p, p_at); end if;
  if p_kind = 'history.link' then return history_link(p, p_at); end if;
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'box.create' then return box_create(p, p_at); end if;
  if p_kind = 'box.put' then return box_put(p, p_at); end if;
  if p_kind = 'box.take' then return box_take(p, p_at); end if;
  if p_kind = 'box.edit' then return box_edit(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'recipe.change' then return recipe_change(p, p_at); end if;
  if p_kind = 'cycle.start_time' then return cycle_start_time(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'maintenance.log' then return maintenance_log_add(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'batch.load' and jsonb_typeof(p->'history') = 'array' and jsonb_array_length(p->'history') > 0 then
    perform history_link(jsonb_build_object('batch_id', r->>'batch_id', 'add', p->'history', 'signed_by', p->>'signed_by'), p_at); end if;
  if p_kind = 'reading.add' then
    if nullif(trim(p->>'observation'), '') is not null or nullif(p->>'plan', '') is not null then
      update readings set observation = nullif(trim(p->>'observation'), ''), plan = nullif(p->>'plan', ''), plan_hours = nullif(p->>'plan_hours', '')::numeric,
             obs_tags = case when jsonb_typeof(p->'obs_tags') = 'array' then array(select jsonb_array_elements_text(p->'obs_tags')) end,
             plans = case when jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then p->'plans' end
       where id = (p->>'reading_id')::uuid;
    end if;
    perform run_plans_close(rd.cycle_id, p->'plans_close', p_at, signer_of(p)), run_plans_save(c, p, rd.taken_at, rd.id)
       from readings rd join cycles c on c.id = rd.cycle_id where rd.id = (p->>'reading_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    -- a parameter plan is done once a reading shows the value
    update run_plans r2 set closed_at = rd.taken_at, closed_by = signer_of(p), closed_how = 'done' from readings rd
     where rd.id = (p->>'reading_id')::uuid and r2.cycle_id = rd.cycle_id and r2.kind = 'param' and r2.closed_at is null and r2.at < rd.taken_at and r2.data->>'to' ~ '^[0-9.]+$'
       and (to_jsonb(rd)->>(r2.data->>'param'))::numeric = (r2.data->>'to')::numeric;
  end if;
  if p_kind = 'cycle.end' then   -- ended without a shutdown first
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
  end if;
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage' when 'hold.decide' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

create or replace function public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bid uuid; cid text := coalesce(p->>'cycle_id', ''); ph jsonb; r jsonb; c cycles; b batches; dup batches; mc text;
        fresh boolean; mids uuid[]; moid uuid; i int; hs int; signer people;
begin
  bid := coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid));
  fresh := not exists (select 1 from cycles where id = nullif(cid, '')::uuid);   -- a retry of a saved start changes nothing
  select * into b from batches where id = bid;
  if fresh and b.id is not null then
    perform batch_return_guard(b.id);   -- 0157
    -- 0146: cycle 1 cannot take another live batch's machine + run name; cycle 2+ of the same batch is never checked
    if not exists (select 1 from cycles x where x.batch_id = b.id and x.deleted_at is null) and nullif(trim(coalesce(p->>'run_no', '')), '') is not null then
      dup := run_name_taken(p->>'run_no', nullif(p->>'machine_id', '')::uuid, b.site_id, b.id);
      if dup.id is not null and not exists (select 1 from batch_chain(b.id) ch where ch.id = dup.id) then   -- 0170: the run it goes on from is no other batch
        select code into mc from machines where id = dup.ident_machine_id;
        raise exception 'RUN_NAME_TAKEN (% % is already batch %: open it to continue)', mc, dup.ident_run, coalesce(dup.batch_no, dup.id::text);
      end if;
    end if;
    -- 0146: molies confirmed at Start cycle (bottom → top, the last one is the top moly)
    if p ? 'moly_ids' and jsonb_typeof(p->'moly_ids') = 'array' then
      mids := array(select (value #>> '{}')::uuid from jsonb_array_elements(p->'moly_ids') with ordinality e(value, k) order by k);
      if mids is distinct from array(select moly_id from batch_molies where batch_id = b.id order by position) then
        foreach moid in array mids loop
          if not exists (select 1 from molies where id = moid and site_id = b.site_id and moly_is_free(id, b.id)) then
            raise exception 'MOLY_NOT_AVAILABLE (%)', coalesce((select moly_no from molies where id = moid), moid::text);
          end if;
        end loop;
        update molies set status = 'available'
         where id in (select moly_id from batch_molies where batch_id = b.id) and id <> all(mids) and status = 'in_use'
           and not exists (select 1 from batch_molies x join batches y on y.id = x.batch_id
                            where x.moly_id = molies.id and x.batch_id <> b.id and y.deleted_at is null and y.status in ('loaded', 'growing'));
        delete from batch_molies where batch_id = b.id;
        i := 0;
        foreach moid in array mids loop
          i := i + 1; insert into batch_molies(batch_id, moly_id, position) values (b.id, moid, i);
        end loop;
        update molies set status = 'in_use' where id = any(mids);
        update batches set no_of_moly = coalesce(array_length(mids, 1), 0) where id = b.id;
      end if;
    end if;
    -- 0165: never without a moly (typed stacking is a note, it does not count)
    if not exists (select 1 from batch_molies bm join molies mo on mo.id = bm.moly_id where bm.batch_id = b.id and mo.deleted_at is null) then
      raise exception 'MOLY_REQUIRED (pick the top moly before starting the cycle)'; end if;
    if nullif(trim(coalesce(p->>'moly_stacking_text', '')), '') is not null then
      update batches set moly_stacking_text = trim(p->>'moly_stacking_text') where id = b.id;
    end if;
    -- holder Ø = the top moly's Ø (0165: always; it was silently skipped when a piece crossed the circle on paper)
    hs := nullif(p->>'holder_size', '')::numeric::int;
    if hs is not null and hs is distinct from b.holder_size and hs > coalesce(b.seed_size, 0) and hs <= 200 then update batches set holder_size = hs where id = b.id; end if;
  end if;
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then
    if bid is not null and not exists (select 1 from cycles where batch_id = bid) then
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  r := floor_cycle_start_main(p, p_at);
  select * into c from cycles where id = nullif(cid, '')::uuid;
  -- 0170: cycles 1-3 are in the linked history: this one is cycle 4
  if fresh and c.id is not null and c.cycle_no = 1 and batch_history_last(c.batch_id) >= 1 then
    update cycles set cycle_no = batch_history_last(c.batch_id) + 1 where id = c.id returning * into c; r := r || jsonb_build_object('cycle_no', c.cycle_no);
  end if;
  -- 0146: the operator who signed with their PIN on a shared phone is the starter (never the read-only owner)
  if fresh and c.id is not null then
    select * into signer from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active and pe.deleted_at is null
       and coalesce(pe.is_owner, false) = false;
    if signer.id is not null then update cycles set started_by = signer.id, started_by_name = signer.name where id = c.id; end if;
  end if;
  if c.id is not null and c.batch_id is not null
     and not exists (select 1 from cycles x where x.batch_id = c.batch_id and x.deleted_at is null and x.id <> c.id and x.cycle_no < c.cycle_no) then
    select * into b from batches where id = c.batch_id;
    if b.ident_run is null and nullif(trim(c.run_no), '') is not null then
      update batches set (ident_machine_id, ident_run) = (select ri.machine_id, ri.run from run_ident(c.run_no, c.machine_id, b.site_id) ri) where id = b.id;
    elsif b.ident_run is not null and nullif(trim(c.run_no), '') is null then
      update cycles set run_no = case when b.ident_machine_id = c.machine_id then b.ident_run
                                      else (select code from machines where id = b.ident_machine_id) || '/' || b.ident_run end where id = c.id;
    end if;
  end if;
  return r;
end $function$;

create or replace function public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size, 'layout', b.layout, 'layout_version', b.layout_version,
     'recipe', (select name from recipes where id = b.recipe_id),
     'recipe_id', b.recipe_id,
     'recipe_changes', (select jsonb_agg(jsonb_build_object('at', rc.at, 'from', (select name from recipes where id = rc.from_recipe_id), 'to', (select name from recipes where id = rc.to_recipe_id),
                          'by', (select name from people where id = rc.person_id), 'note', rc.note) order by rc.at)
                        from recipe_changes rc where rc.batch_id = b.id and rc.deleted_at is null
                          and rc.cycle_id = (select id from cycles where batch_id = b.id and status = 'running' and deleted_at is null order by cycle_no desc limit 1)), 'moly_stacking_text', b.moly_stacking_text,
     'molies', (select jsonb_agg(jsonb_build_object('id', mo.id, 'position', bm.position, 'moly_no', mo.moly_no, 'kind', mt.kind, 'diameter', mt.diameter, 'thickness', mt.thickness,
                  'button', mt.button_details, 'code', mt.code) order by bm.position desc)
                from batch_molies bm join molies mo on mo.id = bm.moly_id left join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id), 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'weight_now', /* the rule of batch_weight_now(), written in the query: a function call per batch cost ~1 ms each on prod */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = b.id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = b.id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               /* 0160 */ case when not exists (select 1 from cycles x where x.batch_id = b.id and x.status = 'completed' and x.deleted_at is null)
                 then nullif(greatest(b.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is not null), 0), 0), 0) end,
               (select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is null)), 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('id', bc.id, 'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'x', bc.x_mm, 'y', bc.y_mm, 'start_length', bc.start_length, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'piece_id', coalesce(bc.seed_id, bc.block_id), 'barcode', coalesce(sd.barcode, bl.barcode), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     -- 0166: held or added since the last cycle (the calculated weight does not know them)
     'changed', (select jsonb_build_object('held', count(*) filter (where bc.held_at_cycle > z.n), 'added', count(*) filter (where bc.held_at_cycle is null and bc.added_at_cycle > z.n))
                   from (select max(cycle_no) n from cycles where batch_id = b.id and status = 'completed' and deleted_at is null) z join batch_cells bc on bc.batch_id = b.id
                  where z.n is not null and bc.deleted_at is null and (bc.held_at_cycle > z.n or bc.added_at_cycle > z.n) having count(*) > 0),
     'history_last', nullif(batch_history_last(b.id), 0),   -- 0170: the last cycle in the linked history and on the paper sheet
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'route', batch_route(b.id), 'now_heights', batch_now_heights(b.id), 'continued', (select jsonb_build_object('at', k.at, 'weight', k.total_weight, 'held', jsonb_array_length(k.hold)) from batch_continuation(b.id) k where k.id is not null),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'run_no', coalesce(lc.run_no, lc.kodllin_job_no), 'is_final', lc.is_final, 'cycle_id', lc.id, 'final_pending', lc.final_requested_at is not null, 'avg_final', lc.avg_growth, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('id', id, 'chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
  );
end
$function$;

do $$ declare f text; begin
  foreach f in array array['batch_chain(uuid)', 'batch_history_last(uuid)', 'cycle_story_json(cycles)', 'sheet_story_json(sheet_cycles)', 'history_batch_json(uuid)', 'history_link(jsonb, timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array array['batch_timeline(uuid)', 'piece_timeline(text, uuid)', 'history_search(uuid, text, int)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop;
end $$;

-- 0174 · Kodllin backlog for daily use (owner 25-12-2026): matches by the pieces themselves, a preview before linking, an archive by hand
-- 1. history_lines(): which older batches held the same pieces, or the pieces these were cut from. Names repeat (SEP01-26 stands on two batches); pieces do not.
-- 2. history_cands() / history_match(): the older batches that can hold the missing cycles, with everything needed to look before linking. Read only.
-- 3. kind history.archive {batch_ids, on, reason}: an Admin or the Owner puts rows of the workbench away, with a reason, and can take them back. It hides a row, nothing else:
--    stock, status, links and cycles of the batch stay as they are.
-- 4. history_workbench(): four states (needs backlog, open in Kodllin, linked, archived), cycle 0, batches that stand in stock twice (shown, never changed) and old stock whose cycle number nobody checked.
-- 5. cycle_story_json(): old stock was entered with its height as the start height. It is the height after the cycle: read so, not rewritten.
-- 6. history_search(): the same pieces first, then the name; also finds a batch by any piece, packet or chocolate number in it.
-- 7. sheet_cycles.start_day_only / end_day_only: the sheet showed a date without a time.
-- Additive: no row of any older table is changed, old phones keep working.

create table if not exists public.history_archives (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), batch_id uuid not null references public.batches(id), reason text not null check (length(trim(reason)) >= 3), at timestamptz not null, person_id uuid references public.people(id));
comment on table public.history_archives is 'Batches put away by hand in the Kodllin backlog workbench. Only hides the row there; taken back = deleted_at.';
do $$ declare t text := 'history_archives'; begin
  perform app_std_table(t::regclass);
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t || '_read', t);
  execute format('create policy %I on public.%I for select to authenticated using (site_id in (select visible_site_ids()))', t || '_read', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select on public.%I to authenticated', t);
end $$;
create unique index if not exists history_archives_once on public.history_archives(batch_id) where deleted_at is null;
alter table public.sheet_cycles add column if not exists start_day_only boolean not null default false, add column if not exists end_day_only boolean not null default false;

-- old stock (cut-over sheets of December 2026): one finished cycle, no weight in, no height after; the height of its chocolate stands in the start field
create or replace function public.cycle_old_stock(c cycles) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select c.kodllin_id is null and c.status = 'completed' and c.weight_entering is null and c.avg_growth is null and c.avg_batch_height > 0
     and exists (select 1 from chocolates x where x.id = c.output_chocolate_id and x.height = c.avg_batch_height) and not exists (select 1 from cycle_cell_heights h where h.cycle_id = c.id and h.start_height is not null) $function$;
-- … and its number is only the first one the app gave: cycle 1 without any length
create or replace function public.cycle_unsure(c cycles) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select c.cycle_no = 1 and (c.end_at is null or c.end_at <= c.start_at) and cycle_old_stock(c) $function$;

create or replace function public.cycle_story_json(c cycles)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', c.id, 'batch_id', c.batch_id, 'batch_no', b.batch_no, 'no', c.cycle_no, 'era', case when c.kodllin_id is not null then 'kodllin' else 'live' end,
    'machine', (select code from machines where id = c.machine_id), 'run', c.run_no, 'start', c.start_at, 'end', c.end_at, 'running', c.status = 'running' and c.kodllin_id is null, 'final', c.is_final,
    'hours', case when c.run_hours > 0 then c.run_hours when c.kodllin_id is null then cycle_deposition_hours(c.id) end,
    'pcs', coalesce(h.n, nullif(b.total_pieces, 0)), 'h_in', case when not o.old then coalesce(h.s, c.avg_batch_height) end, 'h_out', coalesce(h.f, c.avg_growth, case when c.end_at is not null or o.old then ch.height end),
    'w_in', case when c.kodllin_id is null then c.weight_entering end, 'w_out', coalesce(c.output_weight, ch.weight, case when c.kodllin_id is not null then c.weight_entering end),
    'chocolate', ch.chocolate_no, 'mkb', c.mkb_pct, 'out', c.output_type, 'note', nullif(trim(c.end_remark), '')) || case when o.old and cycle_unsure(c) then '{"unsure": true}'::jsonb else '{}'::jsonb end
  from batches b left join chocolates ch on ch.id = c.output_chocolate_id
    left join lateral (select round(avg(x.start_height), 2) s, round(avg(x.final_height), 2) f, nullif(count(*), 0) n from cycle_cell_heights x where x.cycle_id = c.id) h on true
    cross join lateral (select cycle_old_stock(c) old) o
  where b.id = c.batch_id $function$;

create or replace function public.sheet_story_json(s sheet_cycles)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', s.id, 'batch_id', s.batch_id, 'batch_no', (select batch_no from batches where id = s.batch_id), 'no', s.cycle_no, 'era', 'sheet', 'machine', (select code from machines where id = s.machine_id), 'run', s.run_no,
    'start', s.start_at, 'end', s.end_at, 'running', false, 'final', s.is_final, 'hours', s.run_hours, 'pcs', s.pieces, 'h_in', s.h_in, 'h_out', s.h_out, 'w_in', s.w_in, 'w_out', s.w_out, 'note', nullif(trim(s.note), ''), 'start_day', s.start_day_only, 'end_day', s.end_day_only,
    'by', (select name from people where id = s.person_id),
    'photos', (select jsonb_agg(storage_path order by taken_at) from photos where entity_type = 'sheet_cycle' and entity_id = s.id and deleted_at is null)) $function$;

create or replace function public.sheet_cycles_save(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches; x jsonb; n int; s timestamptz; e timestamptz; h numeric; who uuid := coalesce(signer_of(p), current_person_id()); other record; sid uuid; saved int := 0; gone int := 0;
begin
  if not exists (select 1 from people where id = who and role = 'admin' and deleted_at is null) then raise exception 'ADMIN_ONLY (only an Admin or the Owner types in cycles from the sheet)'; end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and site_id = any(array(select visible_site_ids())) and deleted_at is null for update; if b.id is null then raise exception 'UNKNOWN_BATCH'; end if;
  for x in select value from jsonb_array_elements(coalesce(p->'remove', '[]'::jsonb)) loop
    update sheet_cycles set deleted_at = p_at where batch_id = b.id and cycle_no = (x #>> '{}')::int and deleted_at is null; if found then gone := gone + 1; end if;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(p->'cycles', '[]'::jsonb)) order by (value->>'no')::int loop
    n := (x->>'no')::int; s := (x->>'start_at')::timestamptz; e := (x->>'end_at')::timestamptz; h := (x->>'hours')::numeric;
    if n is null or n not between 1 and 60 then raise exception 'SHEET_CYCLE_NO (the cycle number must be 1 to 60)'; end if;
    if s is null then raise exception 'SHEET_START (cycle % needs its start date)', n; end if;
    if s > p_at or e > p_at then raise exception 'SHEET_FUTURE (cycle % is in the future: check the dates)', n; end if;
    if e is not null and e <= s then raise exception 'SHEET_TIMES (cycle % ends before it starts)', n; end if;
    if e is not null and h > extract(epoch from e - s) / 3600 + 1 then raise exception 'SHEET_HOURS (cycle %: % h do not fit between its start and end)', n, h; end if;
    if exists (select 1 from jsonb_array_elements(batch_timeline(b.id)->'cycles') c where (c->>'no')::int = n and c->>'era' <> 'sheet') then raise exception 'SHEET_NO_TAKEN (cycle % is already recorded)', n; end if;
    -- the numbers and the dates must run the same way
    select (c->>'no')::int no, (c->>'start')::timestamptz st, coalesce((c->>'end')::timestamptz, (c->>'start')::timestamptz) en into other from jsonb_array_elements(batch_timeline(b.id)->'cycles') c
     where (c->>'no')::int <> n and (((c->>'no')::int > n and (c->>'start')::timestamptz < coalesce(e, s)) or ((c->>'no')::int < n and coalesce((c->>'end')::timestamptz, (c->>'start')::timestamptz) > s)) order by abs((c->>'no')::int - n) limit 1;
    if other.no is not null then raise exception 'SHEET_ORDER (cycle % does not fit: cycle % ran from % to %)', n, other.no, to_char(other.st at time zone 'Asia/Kolkata', 'DD Mon YY'), to_char(other.en at time zone 'Asia/Kolkata', 'DD Mon YY'); end if;
    insert into sheet_cycles(site_id, batch_id, cycle_no, machine_id, run_no, start_at, end_at, run_hours, pieces, h_in, h_out, w_in, w_out, note, person_id, start_day_only, end_day_only)
    values (b.site_id, b.id, n, (x->>'machine_id')::uuid, nullif(trim(x->>'run_no'), ''), s, e, h, (x->>'pieces')::int, (x->>'h_in')::numeric, (x->>'h_out')::numeric, (x->>'w_in')::numeric, (x->>'w_out')::numeric, nullif(trim(x->>'note'), ''), who, coalesce((x->>'start_day')::boolean, false), coalesce((x->>'end_day')::boolean, false))
    on conflict (batch_id, cycle_no) where deleted_at is null do update set machine_id = excluded.machine_id, run_no = excluded.run_no, start_at = excluded.start_at, end_at = excluded.end_at, run_hours = excluded.run_hours, pieces = excluded.pieces,
      h_in = excluded.h_in, h_out = excluded.h_out, w_in = excluded.w_in, w_out = excluded.w_out, note = excluded.note, person_id = excluded.person_id, start_day_only = excluded.start_day_only, end_day_only = excluded.end_day_only
    returning id into sid;
    perform floor_add_photos(x->'photos', b.site_id, 'sheet_cycle', sid, 'sheet'); saved := saved + 1;
  end loop;
  return jsonb_build_object('batch_id', b.id, 'saved', saved, 'removed', gone);
end $function$;

-- the pieces of these batches in other batches: same = the very same piece, line = that, or a piece it was cut from, or the chocolate it was cut out of. cells = which places.
-- A harvested seed starts a new life, so its mother block is not followed.
create or replace function public.history_lines(p_batches uuid[]) returns table(root uuid, other uuid, same int, line int, cells int[]) language sql stable security definer set search_path to 'public' as $function$
  with recursive ln(root, cell, t, id, d) as (
      select bc.batch_id, bc.cell_no, case when bc.seed_id is not null then 's' else 'b' end, coalesce(bc.seed_id, bc.block_id), 0 from batch_cells bc where bc.batch_id = any(p_batches) and bc.deleted_at is null and coalesce(bc.seed_id, bc.block_id) is not null
    union
      select ln.root, ln.cell, v.t, v.id, ln.d + 1 from ln join blocks b on ln.t = 'b' and b.id = ln.id cross join lateral (values ('b', b.parent_block_id), ('s', b.seed_id)) v(t, id) where v.id is not null and ln.d < 12),
  hit as (select ln.root, o.batch_id other, ln.cell, ln.d from ln join batch_cells o on o.seed_id = ln.id where ln.t = 's' and o.batch_id <> ln.root and o.deleted_at is null
    union all select ln.root, o.batch_id, ln.cell, ln.d from ln join batch_cells o on o.block_id = ln.id where ln.t = 'b' and o.batch_id <> ln.root and o.deleted_at is null
    union all select ln.root, c.batch_id, ln.cell, 1 from ln join blocks b on b.id = ln.id join chocolates c on c.id = b.chocolate_id where ln.t = 'b' and c.batch_id is not null and c.batch_id <> ln.root)
  select hit.root, hit.other, (count(distinct hit.cell) filter (where hit.d = 0))::int, count(distinct hit.cell)::int, array_agg(distinct hit.cell order by hit.cell) from hit group by 1, 2 $function$;

-- older batches that may hold earlier cycles of these: they share pieces (a third or more), or carry the same machine and run name. by_name alone is a weak hint, the phone says so.
create or replace function public.history_cands(p_batches uuid[]) returns table(root uuid, id uuid, same int, line int, cells int[], by_name boolean) language sql stable security definer set search_path to 'public' as $function$
  with pb as materialized (select p.id, p.machine, p.key, p.yy, b.total_pieces pcs from pe_batches() p join batches b on b.id = p.id where b.status <> 'cancelled'),
  ln as materialized (select * from history_lines(p_batches)),
  t as materialized (select pb.*, (select min(c.start_at) from cycles c where c.batch_id = pb.id and c.deleted_at is null) s from pb where pb.id = any(p_batches)),
  x as (select t.id root, o.id, t.s, t.pcs, coalesce(ln.same, 0) same, coalesce(ln.line, 0) line, coalesce(ln.cells, '{}') cells, coalesce(o.machine = t.machine and o.key = t.key and (o.yy is null or t.yy is null or o.yy = t.yy), false) by_name
          from t join pb o on o.id <> t.id left join ln on ln.root = t.id and ln.other = o.id)
  select x.root, x.id, x.same, x.line, x.cells, x.by_name from x where (x.by_name or x.line >= greatest(2, ceil(coalesce(x.pcs, 0) * 0.3)))
     and exists (select 1 from cycles c where c.batch_id = x.id and c.deleted_at is null and (x.s is null or c.start_at < x.s)) $function$;
revoke all on function public.cycle_old_stock(cycles), public.cycle_unsure(cycles), public.history_lines(uuid[]), public.history_cands(uuid[]) from public, anon, authenticated;

-- one batch and what could be joined before it, to look before linking. p_ids: these batches (somebody ticked them); without it the ones that fit by pieces or name.
-- seen = on how many places a piece is known in any older batch: 0 means the pieces were registered again in this app and cannot be compared
create or replace function public.history_match(p_batch uuid, p_ids uuid[] default null) returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
declare t jsonb; s timestamptz; pcs int; h jsonb;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  t := batch_timeline(p_batch); if t is null then return null; end if;
  select min(start_at) into s from cycles where batch_id = p_batch and deleted_at is null;
  select count(*) into pcs from batch_cells where batch_id = p_batch and deleted_at is null and coalesce(seed_id, block_id) is not null;
  return jsonb_build_object('batch', t->'batch' || jsonb_build_object('note', (select nullif(trim(notes), '') from batches where id = p_batch), 'cells', pcs), 'cycles', t->'cycles', 'linked', (select coalesce(jsonb_agg(ch.id), '[]'::jsonb) from batch_chain(p_batch) ch where ch.depth > 0),
    'seen', coalesce((select max(l.line) from history_lines(array[p_batch]) l join batches o on o.id = l.other and o.status <> 'cancelled' and o.deleted_at is null where exists (select 1 from cycles c where c.batch_id = l.other and c.deleted_at is null and (s is null or c.start_at < s))), 0),
    'cands', coalesce((select jsonb_agg(history_batch_json(z.id) || jsonb_build_object('same', z.same, 'line', z.line, 'cells', to_jsonb(z.cells), 'by_name', z.by_name, 'note', (select nullif(trim(notes), '') from batches where id = z.id),
          'used_by', (select b2.batch_no from batch_history_links l join batches b2 on b2.id = l.batch_id where l.from_batch_id = z.id and l.batch_id <> p_batch and l.deleted_at is null limit 1),
          'cycles', (select coalesce(jsonb_agg(cycle_story_json(c) order by c.cycle_no), '[]'::jsonb) from cycles c where c.batch_id = z.id and c.deleted_at is null and (s is null or c.start_at < s))) order by z.line desc, z.by_name desc)
        from (select c.id, c.same, c.line, c.cells, c.by_name from history_cands(array[p_batch]) c where p_ids is null or c.id = any(p_ids)
              union all
              select b.id, coalesce(l.same, 0), coalesce(l.line, 0), coalesce(l.cells, '{}'), false from batches b left join history_lines(array[p_batch]) l on l.other = b.id
               where b.id = any(p_ids) and b.id <> p_batch and b.deleted_at is null and b.site_id = any(array(select visible_site_ids())) and b.id not in (select c.id from history_cands(array[p_batch]) c)) z
        where z.id not in (select ch.id from batch_chain(p_batch) ch)), '[]'::jsonb));
end $function$;
revoke all on function public.history_match(uuid, uuid[]) from public, anon; grant execute on function public.history_match(uuid, uuid[]) to authenticated;

-- kind history.archive: {batch_ids: [..], on: true|false, reason, signed_by}
create or replace function public.history_archive_save(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare who uuid := coalesce(signer_of(p), current_person_id()); ids uuid[] := array(select distinct (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'batch_ids', '[]'::jsonb))); why text := nullif(trim(p->>'reason'), ''); n int; k int;
begin
  if not exists (select 1 from people where id = who and role = 'admin' and deleted_at is null) then raise exception 'ADMIN_ONLY (only an Admin or the Owner archives batches here)'; end if;
  if cardinality(ids) not between 1 and 500 then raise exception 'ARCHIVE_NONE (tick the batches first)'; end if;
  select count(*) into k from batches where id = any(ids) and site_id = any(array(select visible_site_ids())) and deleted_at is null; if k <> cardinality(ids) then raise exception 'UNKNOWN_BATCH'; end if;
  if coalesce((p->>'on')::boolean, true) then
    if length(why) >= 3 then null; else raise exception 'ARCHIVE_REASON (write why they are archived)'; end if;
    insert into history_archives(site_id, batch_id, reason, at, person_id) select site_id, id, why, p_at, who from batches where id = any(ids) on conflict (batch_id) where deleted_at is null do nothing;
  else update history_archives set deleted_at = p_at where batch_id = any(ids) and deleted_at is null; end if;
  get diagnostics n = row_count; return jsonb_build_object('n', n);
end $function$;
revoke all on function public.history_archive_save(jsonb, timestamptz) from public, anon, authenticated;

-- Every batch whose history is not simply 1, 2, 3 … in this app.
-- tab: todo = in work and cycles are missing · open = still growing in Kodllin, nothing missing, no cycle in this app · linked = older cycles are joined or typed in · archived = finished, or put away by hand (archive).
-- late = its own cycles do not start at 1 or have a hole (a cycle 0 is no hole): the "x of y complete" counter. unsure = old stock whose cycle 1 nobody checked. twin = the same batch stands in stock a second time.
-- cands = older batches for the missing cycles (the phone picks the set that fits); match = the same by name only, for phones not updated yet. jit off: compiling took 2 s, running 60 ms.
create or replace function public.history_workbench() returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
begin
  if not (can('admin.manage') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  return (with pb as materialized (select p.*, b.status, b.kodllin_id is not null kod, b.kodllin_batch_code code, b.total_pieces pcs, b.ident_run, nullif(trim(b.notes), '') note, coalesce(b.status in ('growing', 'loaded'), false) live from pe_batches() p join batches b on b.id = p.id where b.status <> 'cancelled'),
    cy as materialized (select c.batch_id, min(c.cycle_no) lo, max(c.cycle_no) hi, count(*) n, min(c.start_at) s, max(coalesce(c.end_at, c.start_at)) e, array_agg(c.cycle_no) nos, sum(c.run_hours) hours, (array_agg(c.run_no order by c.cycle_no desc) filter (where c.run_no is not null))[1] run,
                          (array_agg(c.avg_growth order by c.cycle_no desc))[1] h_out, (array_agg(c.avg_batch_height order by c.cycle_no))[1] h_in, (array_agg(coalesce(c.output_weight, x.weight, case when c.kodllin_id is not null then c.weight_entering end) order by c.cycle_no desc))[1] w_out, bool_or(c.kodllin_id is null) app
                          from cycles c join pb on pb.id = c.batch_id left join chocolates x on x.id = c.output_chocolate_id where c.deleted_at is null group by 1),
    un as materialized (select c.batch_id from cycles c where c.kodllin_id is null and c.cycle_no = 1 and c.deleted_at is null and c.weight_entering is null and cycle_unsure(c)),
    ar as materialized (select a.batch_id, jsonb_build_object('reason', a.reason, 'at', a.at, 'by', (select name from people where id = a.person_id)) j from history_archives a where a.deleted_at is null),
    lk as materialized (select l.batch_id, l.from_batch_id from batch_history_links l where l.deleted_at is null),
    sh as materialized (select batch_id, array_agg(cycle_no order by cycle_no) nos, min(start_at) s from sheet_cycles where deleted_at is null group by 1),
    ch as materialized (select x.batch_id root, c.id from (select distinct batch_id from lk) x cross join lateral batch_chain(x.batch_id) c where c.depth > 0),
    -- the numbers that are there: its own, the ones typed in, and what came before in the linked batches
    has as materialized (select pb.id, array(select distinct z.no from (select unnest(cy.nos) no union all select unnest(sh.nos) union all
                             select c.cycle_no from ch join cycles c on c.batch_id = ch.id and c.deleted_at is null where ch.root = pb.id and (cy.s is null or c.start_at < cy.s) union all
                             select unnest(s2.nos) from ch join sh s2 on s2.batch_id = ch.id where ch.root = pb.id) z order by 1) nos, coalesce(cy.hi > (select count(*) from unnest(cy.nos) u where u > 0), false) late
                           from pb left join cy on cy.batch_id = pb.id left join sh on sh.batch_id = pb.id where cy.hi > (select count(*) from unnest(cy.nos) u where u > 0) or sh.batch_id is not null or pb.kod or exists (select 1 from un where un.batch_id = pb.id and pb.live) or exists (select 1 from ar where ar.batch_id = pb.id)
                              or exists (select 1 from lk where pb.id in (lk.batch_id, lk.from_batch_id))),
    r0 as materialized (select pb.*, cy.lo, cy.hi, cy.n, cy.s, cy.e, cy.run, cy.hours, cy.h_in, cy.h_out, cy.w_out, coalesce(cy.app, false) app, has.nos, has.late, array(select g from generate_series(1, greatest(cy.hi, has.nos[cardinality(has.nos)])) g where g <> all(has.nos)) missing, sh.nos sheet, ar.j archive, un.batch_id is not null unsure,
                 (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, f.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status) || jsonb_build_object('lo', f.lo, 'hi', f.hi) order by f.lo) from lk l join pb o on o.id = l.from_batch_id left join cy f on f.batch_id = l.from_batch_id where l.batch_id = pb.id) links,
                 (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, f.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status)) from lk l join pb o on o.id = l.batch_id left join cy f on f.batch_id = l.batch_id where l.from_batch_id = pb.id) next
            from has join pb on pb.id = has.id left join cy on cy.batch_id = pb.id left join sh on sh.batch_id = pb.id left join ar on ar.batch_id = pb.id left join un on un.batch_id = pb.id),
    r as materialized (select r0.*, case when r0.archive is not null then 'archived' when r0.live and cardinality(r0.missing) > 0 then 'todo' when r0.links is not null or r0.next is not null or r0.sheet is not null then 'linked' when r0.live and r0.kod and not r0.app then 'open'
                              when r0.live then 'linked' else 'archived' end tab from r0),
    -- of an older batch only the cycles before this one began count (it can have gone on beside it)
    cd as materialized (select c.*, array(select y.cycle_no from cycles y where y.batch_id = c.id and y.deleted_at is null and y.start_at < cy.s order by 1) nos from history_cands(array(select id from r where tab = 'todo')) c join cy on cy.batch_id = c.root),
    ln as materialized (select l.* from history_lines(array(select id from r where tab in ('todo', 'open'))) l join pb on pb.id = l.other)
    select jsonb_agg(jsonb_build_object('batch_id', r.id, 'batch_no', r.batch_no, 'machine', r.machine, 'run', coalesce(r.ident_run, r.run), 'now', r.now_machine, 'kodllin', r.kod, 'code', r.code, 'status', r.status, 'live', r.live, 'late', r.late, 'pieces', r.pcs,
        'first', r.lo, 'last', r.hi, 'start', r.s, 'end', r.e, 'hours', r.hours, 'h_out', r.h_out, 'have', to_jsonb(r.nos), 'missing', to_jsonb(r.missing), 'sheet', to_jsonb(coalesce(r.sheet, '{}')), 'links', coalesce(r.links, '[]'::jsonb), 'next', coalesce(r.next, '[]'::jsonb), 'tab', r.tab)
        || jsonb_strip_nulls(jsonb_build_object('archive', r.archive, 'unsure', nullif(r.unsure, false), 'note', case when r.tab = 'todo' or r.unsure then left(r.note, 300) end,
          -- the same machine, pieces, end day and ct in Kodllin and in the old-stock sheet: one batch, counted twice. Only said here.
          'twin', case when r.live and r.pcs > 0 and r.w_out > 0 then (select jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, oc.run), 'kodllin', o.kod) from pb o join cy oc on oc.batch_id = o.id
             where o.id <> r.id and o.live and o.kod <> r.kod and o.machine = r.machine and o.pcs = r.pcs and abs(oc.w_out - r.w_out) <= 0.02 and (oc.e at time zone 'Asia/Kolkata')::date = (r.e at time zone 'Asia/Kolkata')::date
               and not exists (select 1 from ch where (ch.root, ch.id) in ((r.id, o.id), (o.id, r.id))) limit 1) end,
          'seen', case when r.tab = 'todo' then (select max(l.line) from ln l join cy oc on oc.batch_id = l.other where l.root = r.id and oc.s < r.s) end,
          'went', case when r.tab = 'open' then (select jsonb_agg(z.j) from (select jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, oc.run), 'same', l.same) j from ln l join pb o on o.id = l.other join cy oc on oc.batch_id = o.id
             where l.root = r.id and oc.s >= r.e and l.same >= greatest(2, ceil(r.pcs * 0.3)) order by l.same desc limit 3) z) end,
          'cands', case when r.tab = 'todo' then (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, oc.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status, 'lo', oc.lo, 'hi', oc.hi, 'n', oc.n, 'nos', to_jsonb(cd.nos), 'hours', oc.hours,
               'h_out', oc.h_out, 'start', oc.s, 'end', oc.e, 'same', cd.same, 'line', cd.line, 'cells', to_jsonb(cd.cells), 'by_name', cd.by_name) order by cd.line desc, oc.lo)
             from cd join pb o on o.id = cd.id join cy oc on oc.batch_id = o.id where cd.root = r.id and cd.nos && r.missing and not exists (select 1 from ch where (ch.root, ch.id) in ((r.id, o.id), (o.id, r.id)))) end))
        -- older batches of the same machine and run whose numbers are missing here
        || jsonb_build_object('match', case when r.tab = 'todo' then (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, oc.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status, 'lo', oc.lo, 'hi', oc.hi, 'n', oc.n, 'hours', oc.hours, 'h_out', oc.h_out, 'start', oc.s, 'end', oc.e) order by oc.lo)
             from cd join pb o on o.id = cd.id join cy oc on oc.batch_id = o.id where cd.root = r.id and cd.by_name and cd.nos && r.missing and not exists (select 1 from ch where (ch.root, ch.id) in ((r.id, o.id), (o.id, r.id)))) end)
      order by r.live desc, r.s desc nulls last) from r);
end $function$;
revoke all on function public.history_workbench() from public, anon; grant execute on function public.history_workbench() to authenticated;

create or replace function public.history_search(p_batch uuid DEFAULT NULL::uuid, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare qq text := upper(trim(coalesce(p_q, ''))); nm int; mk text; my text; mm text; q text := nullif(trim(coalesce(p_q, '')), ''); toks text[]; codes uuid[] := '{}'; bad uuid[] := '{}'; f int; t0 timestamptz; h0 numeric; pcs int;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  if p_batch is not null then
    select p.key, p.yy, p.machine, b.total_pieces into mk, my, mm, pcs from pe_batches(array[p_batch]) p join batches b on b.id = p.id; if not found then return '[]'::jsonb; end if;
    select min(c.cycle_no), min(c.start_at), (array_agg(coalesce((select avg(start_height) from cycle_cell_heights where cycle_id = c.id), c.avg_batch_height) order by c.cycle_no))[1] into f, t0, h0 from cycles c where c.batch_id = p_batch and c.deleted_at is null;
    bad := array(select id from batch_chain(p_batch)) || array(with recursive dn(id, d) as (select p_batch, 0 union select l.batch_id, dn.d + 1 from dn join batch_history_links l on l.from_batch_id = dn.id and l.deleted_at is null where dn.d < 12) select id from dn);
  end if;
  select count(*) into nm from batch_cells where batch_id = p_batch and deleted_at is null and coalesce(seed_id, block_id) is not null;
  if q is not null then
    toks := array(select x from regexp_split_to_table(regexp_replace(upper(q), '[^A-Z0-9]+', ' ', 'g'), '\s+') x where x <> '');
    codes := array(select (x->>'batch_id')::uuid from jsonb_array_elements(coalesce(pe_lookup(q), '[]'::jsonb)) x where x->>'batch_id' is not null union select (x->>'id')::uuid from jsonb_array_elements(coalesce(pe_lookup(q), '[]'::jsonb)) x where x->>'kind' = 'batch'
      -- 0174: any number on a label: a piece, a chocolate, a packet
      union select bc.batch_id from seeds e join batch_cells bc on bc.seed_id = e.id and bc.deleted_at is null where e.deleted_at is null and qq in (upper(e.seed_no), upper(e.barcode), upper(e.short_code))
      union select bc.batch_id from blocks e join batch_cells bc on bc.block_id = e.id and bc.deleted_at is null where e.deleted_at is null and qq in (upper(e.block_no), upper(e.barcode), upper(e.short_code))
      union select c.batch_id from blocks e join chocolates c on c.id = e.chocolate_id where e.deleted_at is null and c.batch_id is not null and qq in (upper(e.block_no), upper(e.barcode), upper(e.short_code))
      union select batch_id from chocolates where deleted_at is null and batch_id is not null and qq in (upper(chocolate_no), upper(barcode), upper(short_code))
      union select (pe_packet(sb.id)->>'batch_id')::uuid from storage_boxes sb where sb.purpose = 'packet' and upper(sb.box_no) = qq and sb.site_id = any(array(select visible_site_ids())));
  elsif p_batch is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(z.j order by z.score desc, z.last_at desc nulls last) from (
    select s.score, s.last_at, history_batch_json(s.id) || jsonb_build_object('score', s.score, 'same_run', s.same_run, 'same_machine', s.same_machine, 'fits', s.fits, 'lo', s.lo, 'hi', s.hi, 'n', s.n, 'start', s.first_at, 'end', s.last_at, 'hours', s.hours,
        'h_out', s.h_out, 'w_out', s.w_out, 'same', s.same, 'line', s.line, 'used_by', (select b2.batch_no from batch_history_links l join batches b2 on b2.id = l.batch_id where l.from_batch_id = s.id and l.deleted_at is null limit 1)) j
      from (select x.*, (case when x.same_run then 4 else 0 end) + (case when x.same_machine then 2 else 0 end) + (case when x.fits then 2 else 0 end) + (case when x.pieces = pcs then 2 when abs(x.pieces - pcs) <= 3 then 1 else 0 end)
                    + (case when abs(x.h_out - h0) <= 0.3 then 2 when abs(x.h_out - h0) <= 0.8 then 1 else 0 end)
                    + (case when x.line > 0 and nm > 0 then ceil(10.0 * x.same / nm + 4.0 * x.line / nm)::int else 0 end) score   -- 0174: the pieces themselves say more than any name
              from (select p.id, b.total_pieces pieces, coalesce(p.key = mk and (p.yy is null or my is null or p.yy = my), false)
                             or (mk is not null and exists (select 1 from cycles c cross join lateral pe_run_parts(c.run_no) rp where c.batch_id = p.id and c.deleted_at is null and rp.key = mk and coalesce(rp.yy, my) is not distinct from my)) same_run, coalesce(p.machine = mm, false) same_machine,
                           cy.*, (f is null or cy.hi < f) fits, coalesce(hl.same, 0) same, coalesce(hl.line, 0) line,
                           upper(concat_ws(' ', b.batch_no, regexp_replace(b.batch_no, '[^A-Za-z0-9]', '', 'g'), b.kodllin_batch_code, p.machine, p.key, p.yy, b.ident_run, regexp_replace(coalesce(b.ident_run, ''), '[^A-Za-z0-9]', '', 'g'), cy.runs, regexp_replace(cy.runs, '[^A-Za-z0-9 ]', '', 'g'), b.former_nos::text)) hay
                      from pe_batches() p join batches b on b.id = p.id left join history_lines(case when p_batch is null then '{}'::uuid[] else array[p_batch] end) hl on hl.other = p.id
                      join lateral (select min(c.cycle_no) lo, max(c.cycle_no) hi, count(*) n, min(c.start_at) first_at, max(coalesce(c.end_at, c.start_at)) last_at, sum(c.run_hours) hours, string_agg(distinct c.run_no, ' ') runs,
                                           (array_agg(c.avg_growth order by c.cycle_no desc))[1] h_out, (array_agg(coalesce(c.output_weight, c.weight_entering) order by c.cycle_no desc))[1] w_out
                                      from cycles c where c.batch_id = p.id and c.deleted_at is null) cy on cy.n > 0
                     where p.id <> all(bad) and (t0 is null or cy.first_at < t0)) x
             where case when q is null then x.line >= greatest(2, ceil(nm * 0.3)) or (x.same_run and x.same_machine) or (x.same_run and x.fits and x.pieces = pcs and abs(x.h_out - h0) <= 0.5) or (x.same_machine and x.fits and x.pieces = pcs and abs(x.h_out - h0) <= 0.3)
                        else x.id = any(codes) or not exists (select 1 from unnest(toks) k where position(k in x.hay) = 0) end) s
     order by s.score desc, s.last_at desc nulls last limit greatest(1, least(p_limit, 60))) z), '[]'::jsonb);
end $function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'history.sheet' then 'admin.manage' when 'history.archive' then 'admin.manage' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise' when 'polish.ghanti' then 'polish.work'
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
    when 'admin.fix' then '*'   -- 0172: a plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

create or replace function public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare need text := sync_required_permission(p_kind); r jsonb; v_ask boolean := false; v_ok uuid;
begin
  -- deny by default: an action nobody gave a right to is refused, never let through
  if need is null then raise exception 'UNKNOWN_KIND %', p_kind; end if;
  -- the owner only looks (0149): one gate for every action, with the few the owner is meant to do
  if coalesce((select is_owner from people where id = current_person_id()), false)
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall', 'history.link', 'history.sheet', 'history.archive') then   -- 0171, 0174: the record of the past
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  if p_kind = 'admin.fix' then return admin_fix(p, p_at); end if;
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.send' then return laser_send(p, p_at); end if;       -- 0157: work + group photo + destination, in one save
  if p_kind = 'laser.resend' then return laser_resend(p, p_at); end if;
  if p_kind = 'polish.send' then return polish_send(p, p_at); end if;     -- 0159: heights + total ct + group photo, to the Lab Office
  if p_kind = 'polish.resend' then return polish_resend(p, p_at); end if;
  if p_kind = 'history.archive' then return history_archive_save(p, p_at); end if;
  if p_kind = 'polish.ghanti' then return polish_ghanti_set(p, p_at); end if;   -- 0173
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); perform laser_return_moves_on(p, p_at); end if;
  if p_kind = 'laser.output' then r := laser_output(p, p_at); perform return_after(p_kind, p, p_at); return r; end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'result.edit' then return result_edit(p, p_at); end if;
  if p_kind in ('final.approve', 'final.keep') then return final_decide(p_kind, p, p_at); end if;
  -- Final needs an Admin (0149): signed on the spot with the Admin's PIN, else it is saved as a request and the batch stays usable
  if p_kind = 'batch.finish' and not is_plain_admin() then return final_request(p, p_at); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) then
    v_ok := final_approver(p);
    if v_ok is null then v_ask := true; p := p || '{"is_final": false}'::jsonb; end if;
  end if;
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  -- 0172: a laser or polish issue an Admin cancels is in the log too
  if p_kind in ('laser.cancel', 'polish.cancel') and is_plain_admin() and not coalesce((r->>'already')::boolean, false) then
    perform admin_log(gen_random_uuid(), case p_kind when 'laser.cancel' then 'cancel_laser' else 'cancel_polish' end, coalesce(l.site_id, o.site_id), p->>'reason', p_at, jsonb_build_object('job', coalesce(l.job_no, o.job_no), 'issued', coalesce(l.issued_at, o.issued_at)),
      jsonb_build_object('back in stock', coalesce(r->'cancelled', r->'stock_back')), case p_kind when 'laser.cancel' then 'laser' else 'polish' end, (p->>'job_id')::uuid, coalesce(l.job_no, o.job_no), coalesce((r->>'cancelled')::int, (r->>'stock_back')::int))
      from (select 1) z left join laser_jobs l on p_kind = 'laser.cancel' and l.id = (p->>'job_id')::uuid left join polish_jobs o on p_kind = 'polish.cancel' and o.id = (p->>'job_id')::uuid;
  end if;
  perform pr3_after(p_kind, p, r);
  perform signer_after(p_kind, p);
  perform return_after(p_kind, p, p_at);
  if v_ask and not coalesce((r->>'already')::boolean, false) then
    update cycles set final_requested_at = p_at, final_requested_by = coalesce(ended_by, current_person_id()) where id = (p->>'cycle_id')::uuid;
    r := r || '{"final_pending": true}'::jsonb;
  elsif v_ok is not null and not coalesce((r->>'already')::boolean, false) then
    perform final_log((p->>'cycle_id')::uuid, v_ok, 'approve', 'Approved with the Admin PIN at Result', p_at);
  elsif p_kind = 'cycle.start' then   -- grown again: an open Final request is answered by the start itself
    update cycles set final_requested_at = null, final_requested_by = null
     where final_requested_at is not null and batch_id = (select batch_id from cycles where id = nullif(p->>'cycle_id', '')::uuid);
  end if;
  return r;
end $function$;

-- 0206 (PR #189): Make a batch is one polished-first flow; more than half of one batch's pieces = its next cycle.
-- 1. A closed batch (completed / cancelled, never had a Final cycle) does not keep pieces "in_batch": PKT-58 (10 blocks, polished 30-12) stayed
--    there, because the laser separation and polish only asked "has it a batch cell?", never "is that batch still open?".
-- 2. batch.next: the next cycle of a waiting batch with pieces left out (held) and others added, in one save.
-- 3. batch.load `take`: pieces of a waiting batch can go into a new batch (the mix with no majority).
-- 4. piece_parents(): which batch and cycle every free piece comes from.
-- Additive and safe to run twice. No existing row is changed by this file.
set local lock_timeout = '10s';

-- ── 1. closed batches let go of their pieces ────────────────────────────────
create or replace function public.batch_closed(p_batch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from batches b where b.id = p_batch and b.status in ('completed', 'cancelled')
                   and not exists (select 1 from cycles c where c.batch_id = b.id and c.is_final and c.status = 'completed' and c.deleted_at is null)) $$;

-- pieces marked in_batch that only a closed batch knows: nobody holds them, no open batch has them, they are not out at laser / polish
create or replace function public.closed_batch_release(p_ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare x record; n int := 0; was_type text := coalesce(current_setting('app.event_type', true), ''); was_note text := coalesce(current_setting('app.event_note', true), '');
begin
  for x in
    select p.t, p.id, (select b.batch_no from batch_cells c join batches b on b.id = c.batch_id where coalesce(c.seed_id, c.block_id) = p.id and c.deleted_at is null and batch_closed(c.batch_id) order by c.created_at desc limit 1) no
      from (select 'block' t, k.id from blocks k where k.id = any(p_ids) and k.status = 'in_batch' and k.deleted_at is null
            union all select 'seed', s.id from seeds s where s.id = any(p_ids) and s.status = 'in_batch' and s.deleted_at is null
              and not exists (select 1 from blocks z where z.seed_id = s.id and not z.seed_separated and z.deleted_at is null)) p
     where exists (select 1 from batch_cells c where coalesce(c.seed_id, c.block_id) = p.id and c.deleted_at is null and batch_closed(c.batch_id))
       and not exists (select 1 from batch_cells c join batches b on b.id = c.batch_id where coalesce(c.seed_id, c.block_id) = p.id and c.deleted_at is null and c.released_at is null
                          and b.deleted_at is null and (c.held_at_cycle is not null or b.status in ('loaded', 'growing')))
       and not piece_at_work(p.id)
  loop
    perform app_event('status_changed'), set_config('app.event_note', 'Its batch ' || coalesce(x.no, '') || ' is closed: in stock again', true);
    if x.t = 'block' then update blocks set status = 'available' where id = x.id; else update seeds set status = 'available' where id = x.id; end if;
    n := n + 1;
  end loop;
  if n > 0 then perform app_event(was_type), set_config('app.event_note', was_note, true); end if;
  return n;
end $$;

-- checked at the end of the save, so the laser's own steps are never changed under its feet. Imported (Kodllin) rows are left as they came.
create or replace function public.closed_batch_piece() returns trigger language plpgsql security definer set search_path = public as $$
begin perform closed_batch_release(array[new.id]); return null; end $$;
drop trigger if exists zz_closed_batch_upd on public.blocks;
create constraint trigger zz_closed_batch_upd after update of status on public.blocks deferrable initially deferred for each row when (new.status = 'in_batch') execute function public.closed_batch_piece();
drop trigger if exists zz_closed_batch_ins on public.blocks;
create constraint trigger zz_closed_batch_ins after insert on public.blocks deferrable initially deferred for each row when (new.status = 'in_batch' and new.kodllin_id is null) execute function public.closed_batch_piece();
drop trigger if exists zz_closed_batch_upd on public.seeds;
create constraint trigger zz_closed_batch_upd after update of status on public.seeds deferrable initially deferred for each row when (new.status = 'in_batch') execute function public.closed_batch_piece();

-- a polish job made "from a batch" never moved its pieces out of in_batch. For a closed batch they are at polish while they are out …
create or replace function public.closed_batch_to_polish() returns trigger language plpgsql security definer set search_path = public as $$
declare bid uuid := (select batch_id from batch_cells where id = new.cell_id); was text := coalesce(current_setting('app.event_type', true), '');
begin
  if batch_closed(bid) then
    perform app_event('sent_to_polish');
    if new.piece_type = 'seed' then update seeds set status = 'at_polish' where id = new.piece_id and status in ('available', 'in_batch');
    else update blocks set status = 'at_polish' where id = new.piece_id and status in ('available', 'in_batch'); end if;
    perform app_event(was);
  end if;
  return null;
end $$;
drop trigger if exists zz_closed_batch_out on public.polish_job_pieces;
create trigger zz_closed_batch_out after insert on public.polish_job_pieces for each row when (new.cell_id is not null) execute function public.closed_batch_to_polish();

-- … and come back into stock when the job is received or cancelled (a piece held at polish stays in the batch's hold box)
create or replace function public.closed_batch_from_polish() returns trigger language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  ids := array(select piece_id from polish_job_pieces where job_id = new.id and cell_id is not null);
  if cardinality(ids) = 0 then return null; end if;
  update blocks set status = 'in_batch' where id = any(ids) and status = 'at_polish' and not piece_at_work(id);
  update seeds set status = 'in_batch' where id = any(ids) and status = 'at_polish' and not piece_at_work(id);
  perform closed_batch_release(ids);
  return null;
end $$;
drop trigger if exists zz_closed_batch_back on public.polish_jobs;
create constraint trigger zz_closed_batch_back after update of status on public.polish_jobs deferrable initially deferred for each row
  when (new.status in ('received', 'cancelled') and old.status is distinct from new.status) execute function public.closed_batch_from_polish();

-- ── 3. a piece leaves a waiting batch for another one ───────────────────────
create or replace function public.batch_take(p_ids uuid[], p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare x uuid; bc batch_cells; b batches; lc cycles; k batch_continuations; w numeric; n int;
begin
  foreach x in array p_ids loop
    select c.* into bc from batch_cells c join batches q on q.id = c.batch_id
     where coalesce(c.seed_id, c.block_id) = x and c.deleted_at is null and c.released_at is null and c.held_at_cycle is null and q.deleted_at is null and q.status in ('loaded', 'growing')
     order by c.created_at desc limit 1;
    continue when bc.id is null;   -- already free
    select * into b from batches where id = bc.batch_id for update;
    if b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_BATCH'; end if;
    if exists (select 1 from cycles where batch_id = b.id and status = 'running' and deleted_at is null) then raise exception 'BATCH_IS_GROWING (% is on a machine)', b.batch_no; end if;
    select * into lc from cycles where batch_id = b.id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
    if lc.id is null or lc.is_final then raise exception 'PIECE_NOT_AVAILABLE (% is waiting in % and cannot be taken out here)', coalesce((select block_no from blocks where id = x), (select seed_no from seeds where id = x)), b.batch_no; end if;
    if lc.output_type is distinct from 'pieces' then raise exception 'HOLD_NEEDS_SEPARATE_PIECES (the pieces are still joined in one chocolate: separate it at the laser first)'; end if;
    if piece_at_work(x) then raise exception 'PIECE_IS_BUSY (%)', coalesce(piece_busy(bc.piece_type, x), 'at laser or polish'); end if;
    perform handover_guard_piece(x, null);
    w := coalesce((select weight from blocks where id = x), (select weight from seeds where id = x), bc.start_weight, 0);
    update batch_cells set held_at_cycle = lc.cycle_no + 1, hold_reason = 'OK · Moved to another batch' where id = bc.id;
    perform hold_release(jsonb_build_object('cell_id', bc.id, 'to', 'stock'), p_at);
    select count(*) into n from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null;
    update batches set total_pieces = n, status = case when n = 0 then 'completed' else status end where id = b.id;
    k := batch_continuation(b.id);
    if k.id is not null and k.total_weight - w > 0 then update batch_continuations set total_weight = k.total_weight - w where id = k.id; end if;
    bc := null;
  end loop;
end $$;

-- ── 2. the next cycle of a waiting batch: keep, hold back, add ──────────────
create or replace function public.batch_next(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; lc cycles; bc batch_cells; it jsonb; r jsonb; v_next int; i int := 0; n int; h numeric; x uuid; pt text; v_no text; v_status text; v_site uuid; v_w numeric; v_l numeric; v_wd numeric; v_h numeric;
        adds jsonb := case when jsonb_typeof(p->'add') = 'array' then p->'add' else '[]'::jsonb end; holds jsonb := case when jsonb_typeof(p->'hold') = 'array' then p->'hold' else '[]'::jsonb end;
        hs jsonb := coalesce(p->'heights', '{}'::jsonb); places jsonb; changed boolean; more jsonb := '{}';
begin
  if exists (select 1 from batch_continuations where id = (p->>'id')::uuid) then return jsonb_build_object('id', p->>'id', 'batch_id', p->>'batch_id', 'already', true); end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_BATCH'; end if;
  if b.status not in ('loaded', 'growing') then raise exception 'BATCH_NOT_WAITING (% is closed: make a new batch that goes on from it)', b.batch_no; end if;
  if coalesce(nullif(p->>'layout_version', '')::int, 0) <> b.layout_version then
    raise exception 'LAYOUT_CHANGED (the piece numbers of % changed after this form was opened: go back, open it again and check the numbers)', coalesce(b.batch_no, 'this batch'); end if;
  select * into lc from cycles where batch_id = b.id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.id is null then raise exception 'NO_CYCLE_YET (a new batch is made with every piece)'; end if;
  v_next := lc.cycle_no + 1;
  if jsonb_array_length(adds) > 0 and lc.output_type is distinct from 'pieces' then
    raise exception 'HOLD_NEEDS_SEPARATE_PIECES (the pieces are still joined in one chocolate: separate it at the laser first)'; end if;

  -- the pieces that stay (and the ones held back) are the same continuation as always
  r := batch_continue(jsonb_build_object('id', p->>'id', 'batch_id', b.id, 'total_weight', p->'total_weight', 'photos', p->'photos',
    'heights', coalesce((select jsonb_object_agg(c.cell_no::text, hs->(coalesce(c.seed_id, c.block_id)::text)) from batch_cells c where c.batch_id = b.id and c.held_at_cycle is null and c.deleted_at is null
                           and hs ? (coalesce(c.seed_id, c.block_id)::text)), '{}'::jsonb),
    'hold', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('cell_no', c.cell_no, 'reason', y->>'reason', 'weight', y->'weight'))) from jsonb_array_elements(holds) y
                        join batch_cells c on c.batch_id = b.id and c.held_at_cycle is null and c.deleted_at is null and case when y->>'cell_id' is null then c.cell_no = (y->>'cell_no')::int else c.id = (y->>'cell_id')::uuid end), '[]'::jsonb)), p_at);
  if (r->>'held')::int <> jsonb_array_length(holds) then raise exception 'UNKNOWN_PIECE (a held piece is not in this batch any more)'; end if;

  for it in select value from jsonb_array_elements(adds) loop
    i := i + 1; x := (it->>'piece_id')::uuid; pt := it->>'piece_type';
    perform batch_take(array[x], p_at);
    if pt = 'seed' then select seed_no, status, site_id, weight, length, width, height into v_no, v_status, v_site, v_w, v_l, v_wd, v_h from seeds where id = x and deleted_at is null for update;
    elsif pt = 'block' then select block_no, status, site_id, weight, length, width, height into v_no, v_status, v_site, v_w, v_l, v_wd, v_h from blocks where id = x and deleted_at is null for update;
    else raise exception 'BAD_PIECE_TYPE'; end if;
    if v_no is null then raise exception 'UNKNOWN_PIECE'; end if;
    if v_site <> b.site_id then raise exception 'PIECE_ON_OTHER_SITE %', v_no; end if;
    if v_status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE % (is %)', v_no, v_status; end if;
    perform handover_guard_piece(x, null);
    h := round(jnum(hs, x::text), 2);
    if coalesce(h, 0) <= 0 then raise exception 'HEIGHT_REQUIRED (%: measure its height)', v_no; end if;
    perform height_unit(v_no, h, case when v_h <= 20 then v_h end);
    select * into bc from batch_cells where batch_id = b.id and coalesce(seed_id, block_id) = x;
    if bc.id is not null then
      if bc.held_at_cycle is null then raise exception 'ALREADY_IN_BATCH %', v_no; end if;
      update batch_cells set held_at_cycle = null, hold_reason = null, released_at = null, released_to = null, deleted_at = null, held_ct = null, "row" = -1000 - i, col = 0,
             added_at_cycle = v_next, start_weight = v_w, start_length = v_l, start_width = v_wd, start_height = h, stock_height = v_h where id = bc.id;
    else
      insert into batch_cells(batch_id, cell_no, "row", col, piece_type, seed_id, block_id, start_weight, start_length, start_width, start_height, stock_height, added_at_cycle)
      values (b.id, (select coalesce(max(cell_no), 0) + 1 from batch_cells where batch_id = b.id), -1000 - i, 0, pt, case when pt = 'seed' then x end, case when pt = 'block' then x end,
              v_w, v_l, v_wd, h, case when v_h is distinct from h then v_h end, v_next) returning * into bc;
    end if;
    perform app_event('loaded');
    if pt = 'seed' then update seeds set status = 'in_batch' where id = x; else update blocks set status = 'in_batch' where id = x; end if;
    perform app_event(null);
    more := more || jsonb_build_object((select cell_no from batch_cells where id = bc.id)::text, h);
  end loop;
  if more <> '{}'::jsonb then update batch_continuations set heights = heights || more where id = (p->>'id')::uuid; end if;

  -- where every piece lies now; the numbers follow the places (0153)
  places := coalesce((select jsonb_agg(jsonb_build_object('cell_id', c.id, 'row', y->'row', 'col', y->'col', 'x', y->'x', 'y', y->'y')) from jsonb_array_elements(case when jsonb_typeof(p->'cells') = 'array' then p->'cells' else '[]'::jsonb end) y
              join batch_cells c on c.batch_id = b.id and coalesce(c.seed_id, c.block_id) = (y->>'piece_id')::uuid and c.held_at_cycle is null and c.deleted_at is null), '[]'::jsonb);
  changed := jsonb_array_length(places) > 0 and (i > 0 or jsonb_array_length(holds) > 0 or b.layout->'rows' is distinct from p#>'{layout,rows}'
    or exists (select 1 from jsonb_array_elements(places) y join batch_cells c on c.id = (y->>'cell_id')::uuid where c."row" <> (y->>'row')::int or c.col <> (y->>'col')::int));
  if changed then perform batch_layout_set(b.id, jsonb_build_object('cells', places, 'layout', p->'layout', 'holder_size', p->'holder_size'), 'Make a batch: cycle ' || v_next, false);
  elsif i > 0 then raise exception 'LAYOUT_INCOMPLETE (the added pieces have no place)'; end if;

  select count(*) into n from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null;
  update batches set total_pieces = n where id = b.id;
  return jsonb_strip_nulls(jsonb_build_object('id', p->>'id', 'batch_id', b.id, 'batch_no', b.batch_no, 'pieces', n, 'held', jsonb_array_length(holds), 'added', i, 'cycle', v_next,
    'packets', case when i > 0 then batch_load_measured(b.id, p || jsonb_build_object('next_add', v_next), p_at) end));
end $$;

-- ── 4. where every free piece comes from ────────────────────────────────────
create or replace function public.piece_parents() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('floor.load_batch') or can('stock.view')) then raise exception 'NOT_ALLOWED'; end if;
  return (
    with free as (
      select s.id, x.batch_id, x.held_at_cycle from seeds s
        join lateral (select c.batch_id, c.held_at_cycle from batch_cells c where c.seed_id = s.id and c.deleted_at is null order by c.created_at desc limit 1) x on true
       where s.status = 'available' and s.deleted_at is null and s.site_id = any(array(select visible_site_ids()))
      union all
      select k.id, coalesce(x.batch_id, ch.batch_id), x.held_at_cycle from blocks k
        left join lateral (select c.batch_id, c.held_at_cycle from batch_cells c where c.block_id = k.id and c.deleted_at is null order by c.created_at desc limit 1) x on true
        left join chocolates ch on ch.id = k.chocolate_id
       where k.status = 'available' and k.deleted_at is null and k.site_id = any(array(select visible_site_ids()))),
    bat as (
      select b.id, b.batch_no, b.ident_machine_id, m.code, b.ident_run,
             greatest(coalesce((select max(c.cycle_no) from cycles c where c.batch_id = b.id and c.status = 'completed' and c.deleted_at is null), 0), batch_history_last(b.id)) cycle,
             case when exists (select 1 from cycles c where c.batch_id = b.id and c.is_final and c.status = 'completed' and c.deleted_at is null) then 'final'
                  when not exists (select 1 from cycles c where c.batch_id = b.id and c.deleted_at is null) then 'bare'   -- nothing to link as history
                  when exists (select 1 from batch_history_links l join batches n on n.id = l.batch_id where l.from_batch_id = b.id and l.deleted_at is null and n.deleted_at is null and coalesce(n.status, '') <> 'cancelled') then 'continued'
                  when b.status in ('loaded', 'growing') then 'live' else 'closed' end state
        from batches b left join machines m on m.id = b.ident_machine_id
       where b.id in (select batch_id from free where batch_id is not null) and b.deleted_at is null)
    select jsonb_build_object(
      'batches', coalesce((select jsonb_object_agg(id, jsonb_build_object('no', batch_no, 'machine_id', ident_machine_id, 'machine', code, 'run', ident_run, 'cycle', cycle, 'state', state)) from bat where cycle > 0), '{}'::jsonb),
      'pieces', coalesce((select jsonb_object_agg(f.id, jsonb_build_array(f.batch_id, coalesce(f.held_at_cycle - 1, b.cycle))) from free f join bat b on b.id = f.batch_id where b.cycle > 0), '{}'::jsonb)));
end $$;

revoke all on function public.batch_closed(uuid), public.closed_batch_release(uuid[]), public.closed_batch_piece(), public.closed_batch_to_polish(), public.closed_batch_from_polish(),
  public.batch_take(uuid[], timestamptz), public.batch_next(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.piece_parents() from public, anon;
grant execute on function public.piece_parents() to authenticated;

-- ── the existing functions learn the new save (each patch is applied once) ──
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0206: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

select pg_temp.patch('public.sync_required_permission(text)', 'batch.next', $q$when 'batch.load' then 'floor.load_batch'$q$, $q$when 'batch.load' then 'floor.load_batch' when 'batch.next' then 'floor.load_batch'$q$);
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'batch_next', $q$  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;$q$,
  $q$  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'batch.next' then return batch_next(p, p_at); end if;   -- 0206$q$);
select pg_temp.patch('public.sync_apply_core(text, jsonb, timestamptz)', 'batch_take', $q$  r := sync_apply_floor(p_kind, p, p_at);$q$,
  $q$  if p_kind = 'batch.load' and jsonb_typeof(p->'take') = 'array' and not exists (select 1 from batches where id = nullif(p->>'batch_id', '')::uuid) then
    perform batch_take(array(select v::uuid from jsonb_array_elements_text(p->'take') v), p_at); end if;   -- 0206
  r := sync_apply_floor(p_kind, p, p_at);$q$);
-- a batch that goes on from a closed one keeps its run name (the old one is part of its history)
select pg_temp.patch('public.floor_batch_load(jsonb, timestamptz)', '/* 0206 */', $q$    if dup.id is not null then$q$,
  $q$    if dup.id is not null and not /* 0206 */ (batch_closed(dup.id) and exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(p->'history') = 'array' then p->'history' else '[]'::jsonb end) v, batch_chain(v::uuid) c where c.id = dup.id)) then$q$);
-- out of the box, and the box rules, as for every other way into a batch
do $$ declare src text := pg_get_functiondef('public.box_after(text, jsonb)'::regprocedure); old text := $q$('batch.load', 'batch.pieces', 'batch.continue')$q$; begin
  if src not like '%batch.next%' then
    if src not like '%' || old || '%' then raise exception '0206: box_after not patched'; end if;
    execute replace(src, old, $q$('batch.load', 'batch.pieces', 'batch.continue', 'batch.next')$q$); end if;
end $$;
do $$ declare f oid := (select oid from pg_proc where proname = 'box_ledger_add' and pronamespace = 'public'::regnamespace); src text := pg_get_functiondef(f); old text := $q$'batch.continue', 'cycle.start') then 'LOAD_BATCH'$q$; begin
  if src not like '%batch.next%' then
    if src not like '%' || old || '%' then raise exception '0206: box_ledger_add not patched'; end if;
    execute replace(src, old, $q$'batch.continue', 'batch.next', 'cycle.start') then 'LOAD_BATCH'$q$); end if;
end $$;
-- packets of the pieces added by batch.next: only those, on top of what the batch already says about its packets
select pg_temp.patch('public.batch_load_measured(uuid, jsonb, timestamptz)', 'next_add', $q$b.created_at <> now() then return b.sources;$q$, $q$(b.created_at <> now() and not p ? 'next_add') then return b.sources;$q$);
select pg_temp.patch('public.batch_load_measured(uuid, jsonb, timestamptz)', '/* 0206 new */', $q$where q.batch_id = b.id and q.deleted_at is null group by$q$,
  $q$where q.batch_id = b.id and q.deleted_at is null and /* 0206 new */ (not p ? 'next_add' or (q.added_at_cycle = (p->>'next_add')::int and q.held_at_cycle is null)) group by$q$);
select pg_temp.patch('public.batch_load_measured(uuid, jsonb, timestamptz)', '/* 0206 lot */', $q$md5(b.id || x.id::text)::uuid$q$, $q$md5(b.id || x.id::text || /* 0206 lot */ coalesce(p->>'next_add', ''))::uuid$q$);
select pg_temp.patch('public.batch_load_measured(uuid, jsonb, timestamptz)', '/* 0206 both */', $q$update batches set sources = res where id = b.id;$q$,
  $q$update batches set sources = /* 0206 both */ case when p ? 'next_add' then coalesce(sources, '[]'::jsonb) || res else res end where id = b.id;$q$);

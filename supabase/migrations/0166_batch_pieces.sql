-- 0166 · hold, add and swap belong to the batch (owner 24-12-2026)
-- 1. batch.pieces: hold / put back / add / swap a piece of a batch, only while it waits for its next cycle (never while it grows, at the laser or
--    at polish). Same right as starting a cycle. A piece that never grew goes straight back to stock when it is swapped out; one that has grown goes
--    to the hold box as OK or REJECT. The place decides the number, as everywhere (0153).
-- 2. batch_detail: ids, place, hold reason and "left the hold box" per piece, for the batch page. floor_batch_json: `changed` (held / added since the last cycle).
-- 3. polish_returns(): the pieces that came back from polish and are free, per return, for Make a batch.
-- 4. floor_pieces: the colour of each piece, as an extra last field, for the colour filter.
-- 5. batch_now_heights: a piece added after the last cycle keeps its own height (it is not the faced chocolate's).
-- cycle.start still takes `hold` from phones on the old version. Additive: nothing is taken away.

create or replace function public.batch_pieces(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare b batches; bc batch_cells; lc cycles; k batch_continuations; op text := coalesce(p->>'op', ''); v_next int; v_row int; v_col int; v_x numeric; v_y numeric; v_key text; v_off int; v_place int;
        v_type text := p->>'piece_type'; v_piece uuid := nullif(p->>'piece_id', '')::uuid; v_no text; v_status text; v_site uuid; v_w numeric; v_l numeric; v_wd numeric; v_h numeric; v_new uuid; v_out numeric := 0; v_in numeric := 0; v_add numeric := 0; v_was numeric; n int;
        v_reason text := nullif(trim(coalesce(p->>'reason', '')), '');
begin
  if op not in ('hold', 'unhold', 'add', 'swap') then raise exception 'BAD_ACTION (hold, unhold, add or swap)'; end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_BATCH'; end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running' and deleted_at is null) then raise exception 'BATCH_IS_GROWING (pieces are held, added or swapped only before the cycle starts)'; end if;
  if b.status not in ('loaded', 'growing') then raise exception 'BATCH_NOT_WAITING (is %)', b.status; end if;
  select * into lc from cycles where batch_id = b.id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.is_final then raise exception 'FINAL_BATCH (the final cycle is done)'; end if;
  if exists (select 1 from laser_jobs where batch_id = b.id and status in ('issued', 'partly_received') and deleted_at is null)
     or exists (select 1 from chocolates where id = lc.output_chocolate_id and status = 'at_laser') then raise exception 'AT_LASER (receive the pieces from the laser first)'; end if;
  if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued' and deleted_at is null) then raise exception 'ALREADY_AT_POLISH (receive the pieces from polish first)'; end if;
  if lc.id is not null and lc.output_type is distinct from 'pieces' then
    raise exception 'HOLD_NEEDS_SEPARATE_PIECES (the pieces are still joined in one chocolate: separate it at the laser first)'; end if;
  v_next := coalesce(lc.cycle_no, 0) + 1;
  if op <> 'add' then
    select * into bc from batch_cells where id = (p->>'cell_id')::uuid and batch_id = b.id and deleted_at is null for update;
    if bc.id is null then raise exception 'UNKNOWN_PIECE'; end if;
    perform handover_guard_piece(coalesce(bc.seed_id, bc.block_id), null);   -- sent back but not accepted yet: accept it first
    select coalesce(sd.seed_no, bl.block_no), coalesce(sd.weight, bl.weight, bc.start_weight, 0) into v_no, v_out
      from (select 1) z left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id;
  end if;

  if op = 'unhold' then   -- a mistake put right: only a piece held since the last cycle whose place is still free; the rest goes through the hold box
    if bc.held_at_cycle is null then return jsonb_build_object('batch_id', b.id, 'cell_id', bc.id, 'already', true); end if;
    if bc.released_at is not null or bc.held_at_cycle <> v_next then raise exception 'NOT_ON_HOLD (this piece is not held from this batch any more: see the hold box)'; end if;
    perform hold_release(jsonb_build_object('cell_id', bc.id, 'to', 'batch'), p_at);
    v_in := v_out; v_out := 0;
  end if;

  if op = 'hold' or (op = 'swap' and lc.id is not null) then
    if bc.held_at_cycle is not null then
      if op = 'hold' then return jsonb_build_object('batch_id', b.id, 'cell_id', bc.id, 'already', true); end if;
      raise exception 'ALREADY_ON_HOLD (add a piece on its place instead)'; end if;
    if v_reason is null or v_reason !~* '^\s*(ok|reject)(?![a-z0-9])' then raise exception 'HOLD_REASON_REQUIRED (say OK or REJECT, and why)'; end if;
    if op = 'hold' and not exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null and id <> bc.id) then
      raise exception 'NO_PIECES (every piece would be held)'; end if;
    v_h := cell_latest_height(bc.id);
    update batch_cells set held_at_cycle = v_next, hold_reason = v_reason where id = bc.id;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, coalesce(bc.seed_id, bc.block_id), v_no, 'held', p_at, v_h, b.id, b.site_id, 'Held in the batch before cycle ' || v_next || ': ' || v_reason, current_person_id(), 'batch_cells', bc.id);
  elsif op = 'swap' then   -- never grown: back to stock as it came
    if bc.held_at_cycle is not null then raise exception 'ALREADY_ON_HOLD (add a piece on its place instead)'; end if;
    update batch_cells set held_at_cycle = v_next, hold_reason = coalesce(v_reason, 'OK · Swapped before cycle 1') where id = bc.id;
    perform hold_release(jsonb_build_object('cell_id', bc.id, 'to', 'stock'), p_at);
  end if;

  if op in ('add', 'swap') then
    if coalesce(nullif(p->>'layout_version', '')::int, 0) <> b.layout_version then
      raise exception 'LAYOUT_CHANGED (the piece numbers of % changed after this page was opened: open it again and check the numbers)', coalesce(b.batch_no, 'this batch'); end if;
    if op = 'swap' then v_row := bc."row"; v_col := bc.col; v_x := bc.x_mm; v_y := bc.y_mm;
    else v_row := (p->>'row')::int; v_col := (p->>'col')::int; v_x := jnum(p, 'x'); v_y := jnum(p, 'y'); end if;
    if v_row is null or v_col is null then raise exception 'PLACE_REQUIRED (tap the place on the holder)'; end if;
    if exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null and "row" = v_row and col = v_col) then raise exception 'SPOT_TAKEN (row %, place %)', v_row, v_col; end if;
    if jsonb_typeof(b.layout->'rows') = 'array' then   -- the place must be one of the rows; a place that was switched off is used again
      v_off := (select max(v::int) from jsonb_array_elements_text(b.layout->'rows') v); n := coalesce((b.layout->'rows'->>(v_row - 1))::int, 0);
      v_place := v_col - (v_off - n) / 2; v_key := v_row || '-' || v_place;
      if v_row < 1 or n = 0 or v_place not between 1 and n then raise exception 'CELL_OUTSIDE_GRID (row %, place %)', v_row, v_col; end if;
      if v_x is null or v_y is null then raise exception 'CELL_PLACE_MISSING (row %, place %)', v_row, v_col; end if;
      if coalesce(b.layout->'off', '[]'::jsonb) ? v_key then update batches set layout = jsonb_set(layout, '{off}', (layout->'off') - v_key) where id = b.id; end if;
    elsif v_row not between 1 and 60 or v_col not between 1 and 60 then raise exception 'CELL_OUTSIDE_GRID (row %, place %)', v_row, v_col; end if;
    if v_type = 'seed' then select seed_no, status, site_id, weight, length, width, height into v_no, v_status, v_site, v_w, v_l, v_wd, v_h from seeds where id = v_piece and deleted_at is null for update;
    elsif v_type = 'block' then select block_no, status, site_id, weight, length, width, height into v_no, v_status, v_site, v_w, v_l, v_wd, v_h from blocks where id = v_piece and deleted_at is null for update;
    else raise exception 'BAD_PIECE_TYPE'; end if;
    if v_no is null then raise exception 'UNKNOWN_PIECE'; end if;
    if v_site <> b.site_id then raise exception 'PIECE_ON_OTHER_SITE %', v_no; end if;
    if v_status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE % (is %)', v_no, v_status; end if;
    perform handover_guard_piece(v_piece, null);
    v_in := coalesce(v_w, 0); v_add := v_in;
    select id, start_weight into v_new, v_was from batch_cells where batch_id = b.id and coalesce(seed_id, block_id) = v_piece;
    if v_new is not null then   -- it was in this batch before and went back to stock: the same row again
      v_add := v_in - coalesce(v_was, 0);
      update batch_cells set held_at_cycle = null, hold_reason = null, released_at = null, released_to = null, deleted_at = null, "row" = v_row, col = v_col, x_mm = v_x, y_mm = v_y where id = v_new;
      if not exists (select 1 from cycle_cell_heights where cell_id = v_new) then   -- it never grew here: its details as they are now
        update batch_cells set start_weight = v_w, start_length = v_l, start_width = v_wd, start_height = v_h, added_at_cycle = v_next where id = v_new; end if;
    else
      insert into batch_cells(batch_id, cell_no, "row", col, piece_type, seed_id, block_id, start_weight, start_length, start_width, start_height, added_at_cycle, x_mm, y_mm)
      values (b.id, (select coalesce(max(cell_no), 0) + 1 from batch_cells where batch_id = b.id), v_row, v_col, v_type, case when v_type = 'seed' then v_piece end, case when v_type = 'block' then v_piece end,
              v_w, v_l, v_wd, v_h, v_next, v_x, v_y) returning id into v_new;
    end if;
    perform app_event('loaded');
    if v_type = 'seed' then update seeds set status = 'in_batch' where id = v_piece; else update blocks set status = 'in_batch' where id = v_piece; end if;
    perform app_event(null);
    perform batch_layout_renumber(b.id, case op when 'add' then 'Piece added before cycle ' else 'Piece swapped before cycle ' end || v_next);
  end if;

  -- pieces, carats and deposition follow. A batch that never grew: its total still counts what was held (the phone takes that off, 0160)
  select count(*) into n from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null;
  update batches set total_pieces = n, total_weight = case when lc.id is null and v_add <> 0 then coalesce(total_weight, 0) + v_add else total_weight end,
         deposition_area_pct = case when deposition_area_pct is null or coalesce(holder_size, 0) <= 0 then deposition_area_pct else least(999.99, round((
           select 100 * sum(coalesce(nullif(start_length, 0), b.seed_size) * coalesce(nullif(start_width, 0), b.seed_size)) / (pi() * power(b.holder_size / 2.0, 2))::numeric from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null), 2)) end
   where id = b.id;
  k := batch_continuation(b.id);   -- weighed before this change: the pieces' own weights are taken off or put on
  if k.id is not null and k.total_weight - v_out + v_in > 0 then update batch_continuations set total_weight = k.total_weight - v_out + v_in where id = k.id; end if;
  return jsonb_build_object('batch_id', b.id, 'op', op, 'cell_id', coalesce(v_new, bc.id), 'pieces', n, 'cycle', v_next);
end $function$;
revoke all on function public.batch_pieces(jsonb, timestamp with time zone) from public, anon, authenticated;

create or replace function public.polish_returns(p_days integer default 45)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not (can('floor.load_batch') or can('stock.view')) then raise exception 'NOT_ALLOWED'; end if;
  return (with last as (
      select distinct on (pp.piece_id) pp.piece_id, pp.piece_type, pp.job_id, coalesce(pp.held, false) held from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id
       where j.status = 'received' and j.deleted_at is null and j.received_at > now() - make_interval(days => least(greatest(coalesce(p_days, 45), 1), 365)) and j.site_id = any(array(select visible_site_ids()))
       order by pp.piece_id, j.received_at desc),
    free as (
      select l.job_id, l.piece_type, l.piece_id, coalesce(s.box_id, k.box_id) box_id from last l
        left join seeds s on l.piece_type = 'seed' and s.id = l.piece_id left join blocks k on l.piece_type = 'block' and k.id = l.piece_id
       where not l.held and coalesce(s.status, k.status) = 'available' and coalesce(s.deleted_at, k.deleted_at) is null)
    select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb) from (
      select j.received_at at, jsonb_build_object('job_id', j.id, 'job_no', j.job_no, 'at', j.received_at, 'batch_no', b.batch_no, 'machine', (select code from machines where id = b.ident_machine_id), 'run', b.ident_run, 'after_cycle', j.after_cycle,
               'box', case when count(distinct f.box_id) = 1 and count(f.box_id) = count(*) then (select coalesce(sb.name, sb.box_no) from storage_boxes sb where sb.id = (array_agg(f.box_id))[1]) end,
               'pending', exists (select 1 from handovers h where h.kind = 'polish_return' and h.job_id = j.id and h.status = 'pending_receipt' and h.deleted_at is null),
               'pieces', jsonb_agg(jsonb_build_object('t', f.piece_type, 'id', f.piece_id))) j
        from free f join polish_jobs j on j.id = f.job_id left join batches b on b.id = j.batch_id
       group by j.id, b.id) x);
end $function$;
revoke all on function public.polish_returns(integer) from public, anon;
grant execute on function public.polish_returns(integer) to authenticated;

create or replace function public.batch_detail(p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from batches where id = p_batch_id and site_id = any(array(select visible_site_ids())) and deleted_at is null;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_id', b.id, 'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'status', b.status, 'machine', (select code from machines where id = b.machine_id),
    'seed_size', b.seed_size, 'seed_make', b.seed_make, 'recipe', (select name from recipes where id = b.recipe_id),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object(
        'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'type', bc.piece_type, 'no', coalesce(s.seed_no, bl.block_no),
        'from_seed', (select coalesce(ss.short_code, ss.seed_no) from seeds ss where ss.id = bl.seed_id),
        'color', co.code, 'weight', bc.start_weight, 'start_height', bc.start_height,
        'height', coalesce((select h.final_height from cycle_cell_heights h join cycles c on c.id = h.cycle_id
                             where h.cell_id = bc.id and h.final_height is not null and c.deleted_at is null order by c.cycle_no desc limit 1), bc.start_height),
        'held', bc.held_at_cycle is not null, 'cell_id', bc.id, 'piece_id', coalesce(bc.seed_id, bc.block_id), 'x', bc.x_mm, 'y', bc.y_mm,   -- 0166
        'hold_reason', bc.hold_reason, 'held_at_cycle', bc.held_at_cycle, 'left', bc.released_to) order by bc.cell_no)
      from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
      left join colors co on co.id = coalesce(s.color_id, bl.color_id)
      where bc.batch_id = b.id), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'path', x.storage_path, 'kind', x.kind, 'cycle_no', x.cycle_no, 'taken_at', x.taken_at) order by x.taken_at desc)
      from (select distinct on (a.storage_path) a.* from (
              select ph.id, ph.storage_path, ph.kind, c.cycle_no, ph.taken_at, 0 as pref
                from photos ph join cycles c on c.id = ph.entity_id
               where ph.entity_type = 'cycle' and c.batch_id = b.id and c.deleted_at is null and ph.deleted_at is null
              union all
              select ph.id, ph.storage_path, ph.kind, null::int, ph.taken_at, 1
                from photos ph where ph.entity_type = 'batch' and ph.entity_id = b.id and ph.deleted_at is null) a
            order by a.storage_path, a.pref, a.cycle_no) x), '[]'::jsonb));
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

create or replace function public.batch_now_heights(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k batch_continuations; lc cycles; faced numeric;
begin
  k := batch_continuation(p_batch);
  if k.id is not null then
    return (select jsonb_object_agg(bc.cell_no::text, jnum(k.heights, bc.cell_no::text)) from batch_cells bc
             where bc.batch_id = p_batch and bc.held_at_cycle is null and jnum(k.heights, bc.cell_no::text) > 0);
  end if;
  select * into lc from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1;
  if lc.id is null then return null; end if;
  select e.height into faced from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at and e.height > 0
   order by e.at desc limit 1;
  -- newest first: after polish, after laser separation (the piece itself, then the chocolate's piece), faced chocolate, final height of the cycle
  return (
    select jsonb_object_agg(x.cell_no::text, x.h) from (
      select bc.cell_no, coalesce(pol.h, same.h, cut.h, faced, ch.final_height) h
        from batch_cells bc
        left join (select distinct on (pp.cell_id) pp.cell_id, pp.height_after h
                     from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id join batch_cells b2 on b2.id = pp.cell_id
                    where b2.batch_id = p_batch and pj.status = 'received' and (pj.after_cycle = lc.cycle_no or pj.issued_at >= lc.end_at) and pp.height_after is not null
                    order by pp.cell_id, pj.received_at desc) pol on pol.cell_id = bc.id
        left join (select distinct on (o.piece_id) o.piece_id, o.height h
                     from laser_jobs j join laser_job_inputs i on i.job_id = j.id join laser_job_outputs o on o.input_id = i.id
                    where j.batch_id = p_batch and o.role = 'same_piece' and j.issued_at >= lc.end_at and o.height is not null
                    order by o.piece_id, o.created_at desc) same on same.piece_id = bc.block_id
        left join (select distinct on (o.cell_no) o.cell_no, o.height h
                     from laser_job_inputs i join laser_job_outputs o on o.input_id = i.id
                    where i.piece_id = lc.output_chocolate_id and o.role = 'cell_piece' and o.height is not null
                    order by o.cell_no, o.created_at desc) cut on cut.cell_no = bc.cell_no
        left join cycle_cell_heights ch on ch.cycle_id = lc.id and ch.cell_id = bc.id
       where bc.batch_id = p_batch and bc.held_at_cycle is null and bc.added_at_cycle <= lc.cycle_no) x where x.h is not null);   -- 0166: a piece added after it has its own height
end $function$;

create or replace function public.floor_pieces()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height,
                         case when s.origin = 'slice' then 'Sliced from block ' || coalesce(bl.block_no, '?') || coalesce(' · ' || bt.batch_no, '')
                                || coalesce(' (' || rc.name || ')', '')
                              when rec.found then 'Seed removed from block ' || coalesce(rec.block_no, '?') end,
                         nm.machine, nm.run, (select code from colors where id = s.color_id)))   -- 0166: the colour, last
                       from seeds s
                       left join blocks bl on bl.id = s.from_block_id
                       left join batches bt on bt.id = s.from_batch_id
                       left join recipes rc on rc.id = bt.recipe_id
                       left join lateral (
                         select true as found, (select ib.block_no from laser_job_outputs o2 join laser_job_inputs i on i.id = o2.input_id
                                                 join blocks ib on ib.id = i.piece_id
                                                 where o2.piece_type = 'seed' and o2.piece_id = s.id and o2.role = 'recovered_seed'
                                                 order by o2.id desc limit 1) as block_no
                         from laser_job_outputs o where o.piece_type = 'seed' and o.piece_id = s.id and o.role = 'recovered_seed' limit 1
                       ) rec on s.origin is distinct from 'slice'
                       left join lateral (
                         select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                          where x.id = coalesce(s.from_batch_id, (select bc.batch_id from batch_cells bc where bc.seed_id = s.id and bc.deleted_at is null
                                                                   order by bc.created_at desc limit 1))
                       ) nm on true
                       where s.status = 'available' and s.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height, null, nm.machine, nm.run, (select code from colors where id = b.color_id)))
                        from blocks b
                        left join lateral (
                          select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                           where x.id = coalesce((select ch.batch_id from chocolates ch where ch.id = b.chocolate_id),
                                                 (select bc.batch_id from batch_cells bc where bc.block_id = b.id and bc.deleted_at is null order by bc.created_at desc limit 1),
                                                 (select bc.batch_id from batch_cells bc where bc.seed_id = b.seed_id and b.seed_id is not null and bc.deleted_at is null
                                                   order by bc.created_at desc limit 1))
                        ) nm on true
                        where b.status = 'available' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'finished', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height, null, nm.machine, nm.run, (select code from colors where id = b.color_id)))
                          from blocks b
                          left join lateral (
                            select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                             where x.id = coalesce((select ch.batch_id from chocolates ch where ch.id = b.chocolate_id),
                                                   (select bc.batch_id from batch_cells bc where bc.block_id = b.id and bc.deleted_at is null order by bc.created_at desc limit 1),
                                                   (select bc.batch_id from batch_cells bc where bc.seed_id = b.seed_id and b.seed_id is not null and bc.deleted_at is null
                                                     order by bc.created_at desc limit 1))
                          ) nm on true
                          where b.status = 'finished' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb))
$function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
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

create or replace function public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'defect.report' then return defect_report(p, p_at); end if;
  if p_kind = 'cycle.shutdown' then return cycle_shutdown(p, p_at); end if;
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
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'reading.add' and (nullif(trim(p->>'observation'), '') is not null or nullif(p->>'plan', '') is not null) then
    update readings set observation = nullif(trim(p->>'observation'), ''), plan = nullif(p->>'plan', ''), plan_hours = nullif(p->>'plan_hours', '')::numeric
     where id = (p->>'reading_id')::uuid;
  end if;
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

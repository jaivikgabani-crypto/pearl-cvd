-- 0162 (24-12-2026): rows read from the plotting photo, Hold only on separate pieces, starting weight in Edit result. Adds and tightens only: no data changes here.
--  1. batch_layout_set() : one way to give the pieces of a batch new rows. Used by layout.correct, batch.continue, cycle.start and hold.release.
--                          Pieces are moved by id (heights and defects go along); a re-pack never changes a piece number, held pieces leave gaps.
--  2. layout.correct     : anyone may save the rows of a batch that has none yet; saved rows are corrected by a Shift Incharge / Admin only.
--  3. Hold               : only when the last cycle is separate pieces (ended so, or separated at the laser). Refused on a joined chocolate.
--  4. cycle.start        : "add piece" is refused, pieces are added only in Make a batch.
--  5. result.edit        : the starting weight can be corrected; the chocolate / pieces switch is locked by Final and by held pieces.
-- Safe to run twice. Not touched: laser.receive_*, laser.output, polish.receive.

-- ── 0. helper used only inside this file (as in 0149 / 0153): replace one text in a function's live definition; stops if the text is not there
create or replace function public._m0162_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0162: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. new rows for the pieces on the holder
-- p: { layout: {rows, size}, cells: [{cell_id, row, col, x, y}], holder_size? }. Every piece on the holder is in the list once.
-- p_keep: the numbers must stay as they are (the pieces lie in number order, left → right, top → bottom); else they are counted again when the order changed.
-- true = the numbers changed (layout_version is then one higher).
create or replace function public.batch_layout_set(p_batch uuid, p jsonb, p_reason text, p_keep boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare b batches; n int; v_n int; places int; x jsonb; hs int; sz numeric := jnum(p->'layout', 'size');
begin
  select * into b from batches where id = p_batch for update;
  if jsonb_typeof(p->'cells') is distinct from 'array' then raise exception 'LAYOUT_INCOMPLETE (no pieces were sent)'; end if;
  select count(*) into n from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null;
  select count(distinct bc.id) into v_n from jsonb_array_elements(p->'cells') c join batch_cells bc on bc.id = (c->>'cell_id')::uuid and bc.batch_id = b.id and bc.held_at_cycle is null and bc.deleted_at is null;
  if n = 0 or v_n <> n or jsonb_array_length(p->'cells') <> n then raise exception 'LAYOUT_INCOMPLETE (% of % pieces have a place)', v_n, n; end if;
  if jsonb_typeof(p #> '{layout,rows}') is distinct from 'array' or coalesce(sz, 0) <= 0 then raise exception 'LAYOUT_INCOMPLETE (the rows or the seed size are missing)'; end if;
  -- the saved rows are full and no piece was held since: changing them is a correction (Shift Incharge / Admin)
  if b.layout is not null then
    select sum(v::int) into places from jsonb_array_elements_text(b.layout->'rows') v;
    if places - coalesce(jsonb_array_length(b.layout->'off'), 0) = n then perform layout_may_edit(); end if;
  end if;
  hs := coalesce(b.holder_size, round(jnum(p, 'holder_size'))::int);   -- an old batch without a holder Ø gets it here
  if hs is null or hs <= sz or hs > 200 then raise exception 'HOLDER_SIZE_REQUIRED (enter the holder Ø in mm, up to 200)'; end if;
  perform layout_check(p->'cells', hs);
  if p_keep and exists (select 1 from (select bc.cell_no, lag(bc.cell_no) over (order by (c->>'row')::int, (c->>'col')::int) prev
                                         from jsonb_array_elements(p->'cells') c join batch_cells bc on bc.id = (c->>'cell_id')::uuid) q where prev > cell_no) then
    raise exception 'NUMBERS_MUST_STAY (the pieces must lie in number order, left to right, row by row; a shift incharge can move them in Correct layout)'; end if;
  perform batch_layout_keep(b.id, p_reason);
  update batch_cells set "row" = -("row"), col = -(col) where batch_id = b.id and held_at_cycle is null and deleted_at is null;   -- free every place first
  for x in select value from jsonb_array_elements(p->'cells') loop
    update batch_cells set "row" = (x->>'row')::int, col = (x->>'col')::int, x_mm = jnum(x, 'x'), y_mm = jnum(x, 'y') where id = (x->>'cell_id')::uuid; end loop;
  update batch_cells set x_mm = null, y_mm = null where batch_id = b.id and held_at_cycle is not null and x_mm is not null;   -- a held piece has no place in the new rows
  update batches set layout = p->'layout', holder_size = hs, seed_size = coalesce(seed_size, round(sz)::int) where id = b.id;
  return batch_layout_renumber(b.id, p_reason) is not null;
end $$;
revoke all on function public.batch_layout_set(uuid, jsonb, text, boolean) from public, anon, authenticated;

-- ── 2. rows set from the plotting photo (was 0153; the move itself is now batch_layout_set)
create or replace function public.layout_correct(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; may boolean := is_plain_admin() or coalesce((select role = 'supervisor' and not is_owner from people where id = current_person_id()), false); moved boolean;
begin
  select * into b from batches where id = nullif(p->>'batch_id', '')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'BATCH_NOT_FOUND'; end if;
  if b.layout is not null then perform layout_may_edit();            -- saved rows: Shift Incharge / Admin
  elsif not may and not can('floor.load_batch') then raise exception 'ROLE_LOCKED (only who makes batches, a shift incharge or an admin can do this)'; end if;
  if b.status not in ('loaded', 'growing') then raise exception 'BATCH_FINISHED (its layout is history now)'; end if;
  if coalesce(nullif(p->>'layout_version', '')::int, 0) <> b.layout_version then
    raise exception 'LAYOUT_CHANGED (the piece numbers of % changed after this form was opened: go back, open it again and check the numbers)', coalesce(b.batch_no, 'this batch'); end if;
  -- the first rows of an old batch change no number and so no version: an End cycle form open on another phone still saves
  moved := batch_layout_set(b.id, p, 'Rows set from the plotting photo', not may);   -- its own line: inside an "and" the call could be skipped
  if not moved and b.layout is not null then
    update batches set layout_version = layout_version + 1 where id = b.id; end if;
  return jsonb_build_object('batch_id', b.id, 'layout_version', (select layout_version from batches where id = b.id));
end $$;
revoke all on function public.layout_correct(jsonb, timestamptz) from public, anon, authenticated;

-- ── 3. Same-batch continuation: Hold only on separate pieces; the rows as re-packed
select _m0162_patch('public.batch_continue(jsonb, timestamptz)', 'HOLD_NEEDS_SEPARATE_PIECES',
  $o$  held := array(select (x->>'cell_no')::int from jsonb_array_elements(hold) x);$o$,
  $n$  held := array(select (x->>'cell_no')::int from jsonb_array_elements(hold) x);
  if cardinality(held) > 0 and lc.output_type is distinct from 'pieces' then
    raise exception 'HOLD_NEEDS_SEPARATE_PIECES (the pieces are still joined in one chocolate: separate it at the laser first)'; end if;$n$);
select _m0162_patch('public.batch_continue(jsonb, timestamptz)', 'batch_layout_set',
  $o$  update batches set total_pieces = n where id = b.id;$o$,
  $n$  if jsonb_typeof(p->'cells') = 'array' then perform batch_layout_set(b.id, p, 'Re-packed after cycle ' || lc.cycle_no, true); end if;
  update batches set total_pieces = n where id = b.id;$n$);

-- ── 4. Start cycle: the same Hold rule, no added pieces, the rows as re-packed
select _m0162_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'fresh boolean',
  $o$declare r jsonb := floor_cycle_start_core(p, p_at);$o$,
  $n$declare fresh boolean := not exists (select 1 from cycles where id = (p->>'cycle_id')::uuid); r jsonb := floor_cycle_start_core(p, p_at);$n$);
select _m0162_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'HOLD_NEEDS_SEPARATE_PIECES',
  $o$    raise exception 'HOLD_ADD_ONLY_FOR_REGROWTH'; end if;$o$,
  $n$    raise exception 'HOLD_ADD_ONLY_FOR_REGROWTH'; end if;
  if jsonb_array_length(coalesce(p->'add', '[]'::jsonb)) > 0 then
    raise exception 'ADD_ONLY_IN_MAKE_A_BATCH (pieces are added only in Make a batch: start again without the added piece, or make a new batch)'; end if;
  if jsonb_array_length(coalesce(p->'hold', '[]'::jsonb)) > 0 and (select y.output_type from cycles y where y.batch_id = c.batch_id and y.status = 'completed'
       and y.deleted_at is null and y.cycle_no < c.cycle_no order by y.cycle_no desc limit 1) is distinct from 'pieces' then
    raise exception 'HOLD_NEEDS_SEPARATE_PIECES (the pieces are still joined in one chocolate: separate it at the laser first)'; end if;$n$);
select _m0162_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'batch_layout_set',
  $o$  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;$o$,
  $n$  if fresh and jsonb_typeof(p->'cells') = 'array' then perform batch_layout_set(c.batch_id, p, 'Re-packed at cycle ' || c.cycle_no, true); end if;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;$n$);
-- the top moly's Ø: held pieces do not count; when new rows come with the start, they are checked against the new Ø (layout_check in batch_layout_set)
select _m0162_patch('public.floor_cycle_start(jsonb, timestamptz)', 'bc.held_at_cycle is null',
  $o$into ok from batch_cells bc where bc.batch_id = b.id;$o$,
  $n$into ok from batch_cells bc where bc.batch_id = b.id and bc.held_at_cycle is null and bc.deleted_at is null;$n$);
select _m0162_patch('public.floor_cycle_start(jsonb, timestamptz)', $m$jsonb_typeof(p->'cells')$m$,
  $o$if coalesce(ok, false) then update batches set holder_size = hs$o$,
  $n$if coalesce(ok, false) or jsonb_typeof(p->'cells') = 'array' then update batches set holder_size = hs$n$);

-- ── 5. back from the hold box: when its place is gone the rows are set again, all pieces keep their numbers
select _m0162_patch('public.hold_release(jsonb, timestamptz)', 'PLACE_GONE',
  $o$    if exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and row = bc.row and col = bc.col) then raise exception 'SPOT_TAKEN (cell % is used by another piece)', bc.cell_no; end if;
    update batch_cells set held_at_cycle = null, hold_reason = null where id = bc.id;$o$,
  $n$    if jsonb_typeof(p->'cells') = 'array' then   -- new rows for all pieces, this one included (it waits on a place outside the holder until they are set)
      update batch_cells set held_at_cycle = null, hold_reason = null, "row" = "row" + 1000 where id = bc.id;
      perform batch_layout_set(b.id, p, 'Piece back from the hold box', true);
    else
      if (b.layout is not null and bc.x_mm is null) or exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and row = bc.row and col = bc.col) then
        raise exception 'PLACE_GONE (the place of piece % is not free any more: set the pieces in each row again)', bc.cell_no; end if;
      update batch_cells set held_at_cycle = null, hold_reason = null where id = bc.id;
    end if;$n$);

-- ── 6. Edit result: the starting weight; Final and held pieces lock the chocolate / pieces switch
select _m0162_patch('public.result_edit_locks(uuid)', 'It is Final',
  $o$  v_out := coalesce(v_final, case when lasered then$o$,
  $n$  v_out := coalesce(v_final, case when c.is_final then 'It is Final: take Final off first, as its own correction'
                                  when exists (select 1 from batch_cells where batch_id = c.batch_id and held_at_cycle > c.cycle_no and deleted_at is null) then 'Pieces of this result are on Hold or were released from it' end,
                    case when lasered then$n$);
select _m0162_patch('public.result_edit(jsonb, timestamptz)', 'v_in numeric', $o$v_w numeric; v_out text;$o$, $n$v_w numeric; v_in numeric; v_out text;$n$);
select _m0162_patch('public.result_edit(jsonb, timestamptz)', 'Starting weight',
  $o$  -- reason and end time$o$,
  $n$  -- the weight that went in (0162): mistyped at the start; net weight and ct/h follow below. Only this cycle's figures use it, so it is never locked
  v_in := coalesce(round(jnum(p, 'weight_entering'), 3), c.weight_entering);
  if v_in is distinct from c.weight_entering then
    if v_in <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if; v_fields := v_fields || 'Starting weight'::text; end if;

  -- reason and end time$n$);
select _m0162_patch('public.result_edit(jsonb, timestamptz)', 'weight_entering = v_in',
  $o$update cycles set output_weight = v_w, net_weight = case when v_w is not null and weight_entering is not null then v_w - weight_entering else net_weight end where id = c.id;$o$,
  $n$update cycles set output_weight = v_w, weight_entering = v_in, net_weight = case when v_w is not null and v_in is not null then v_w - v_in else net_weight end where id = c.id;$n$);

drop function public._m0162_patch(regprocedure, text, text, text);

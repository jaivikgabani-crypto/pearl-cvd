-- 0110 (owner 11-12-2026): when a batch is made, each piece's length, width, height and ct are taken (shown from stock, can be
-- changed, all four needed); what is entered goes on the batch cell and the piece. At the laser only height and ct per piece.

CREATE OR REPLACE FUNCTION public.floor_batch_load_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare st machine_state; m machines; bid uuid := (p->>'batch_id')::uuid; c jsonb; n int; i int := 0;
        ss int := (p->>'seed_size')::int; hs int := (p->>'holder_size')::int; g int; cx numeric; cy numeric;
        sd seeds; bl blocks; tw numeric := 0; vl numeric; vw numeric; vh numeric; vwt numeric; bno text; mid uuid; v_site uuid; on_machine boolean := nullif(p->>'machine_id', '') is not null;
begin
  if exists (select 1 from batches where id = bid) then
    return (select jsonb_build_object('batch_id', id, 'batch_no', batch_no) from batches where id = bid);
  end if;
  if on_machine then   -- old app: loaded straight onto a cleaned machine
    st := floor_machine((p->>'machine_id')::uuid);
    select * into m from machines where id = st.machine_id; v_site := m.site_id;
    if st.state <> 'available' then raise exception 'LOAD_NEEDS_AVAILABLE (machine is %; finish the cleaning checklist first)', st.state; end if;
    if st.batch_id is not null and exists (select 1 from batches where id = st.batch_id and status in ('loaded','growing')) then
      raise exception 'MACHINE_ALREADY_HAS_A_BATCH';
    end if;
  else
    v_site := (current_device()).site_id;
    if v_site is null or v_site <> all(array(select visible_site_ids())) then raise exception 'NO_SITE_FOR_THIS_DEVICE'; end if;
  end if;
  if ss is null or hs is null or ss < 1 or hs > 200 or ss >= hs then raise exception 'SEED_SIZE_MUST_BE_LESS_THAN_HOLDER_SIZE (1-200)'; end if;
  n := jsonb_array_length(coalesce(p->'cells', '[]'::jsonb));
  if n = 0 then raise exception 'BATCH_HAS_NO_PIECES'; end if;
  g := hs / ss;

  bno := 'P' || next_number('batch_no');   -- simple batch number (owner 05-12-2026): no machine prefix, a batch moves between machines
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, deposition_area_pct, layout_diagonal_mm,
                      no_of_moly, moly_stacking_text, seed_size, holder_size, notes, loaded_at)
  values (bid, bno, m.id, v_site, nullif(p->>'recipe_id','')::uuid, 'batch', jnum(p,'deposition_area_pct'), jnum(p,'layout_diagonal_mm'),
          jsonb_array_length(coalesce(p->'moly_ids','[]'::jsonb)), nullif(p->>'moly_stacking_text',''), ss, hs, nullif(p->>'notes',''), p_at);

  for c in select value from jsonb_array_elements(p->'cells') order by (value->>'cell_no')::int loop
    i := i + 1;
    if (c->>'cell_no')::int <> i then raise exception 'CELLS_MUST_BE_NUMBERED_1_TO_N_WITHOUT_GAPS (expected %)', i; end if;
    if (c->>'row')::int not between 1 and g or (c->>'col')::int not between 1 and g then raise exception 'CELL_OUTSIDE_GRID (cell %)', i; end if;
    cx := ((c->>'col')::int - 0.5) * ss - hs / 2.0; cy := ((c->>'row')::int - 0.5) * ss - hs / 2.0;
    if sqrt(cx * cx + cy * cy) > hs / 2.0 then raise exception 'CELL_OUTSIDE_HOLDER_CIRCLE (cell %)', i; end if;
    if c->>'piece_type' = 'seed' then
      select * into sd from seeds where id = (c->>'piece_id')::uuid for update;
      if sd.id is null then raise exception 'UNKNOWN_SEED (cell %)', i; end if;
      if sd.site_id <> v_site then raise exception 'SEED_ON_OTHER_SITE %', sd.seed_no; end if;
      if sd.status <> 'available' then raise exception 'SEED_NOT_AVAILABLE % (is %)', sd.seed_no, sd.status; end if;
      -- each piece is measured when a batch is made (owner 11-12-2026): L / W / H / ct as entered, else the stock record; all four needed
      vl := coalesce(nullif(jnum(c, 'start_length'), 0), sd.length); vw := coalesce(nullif(jnum(c, 'start_width'), 0), sd.width);
      vh := coalesce(nullif(jnum(c, 'start_height'), 0), sd.height); vwt := coalesce(nullif(jnum(c, 'start_weight'), 0), sd.weight);
      if coalesce(vl, 0) <= 0 or coalesce(vw, 0) <= 0 or coalesce(vh, 0) <= 0 or coalesce(vwt, 0) <= 0 then
        raise exception 'PIECE_SIZE_REQUIRED cell % (%: length, width, height and ct)', i, sd.seed_no; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, vwt, vl, vw, vh);
      update seeds set status = 'in_batch', length = vl, width = vw, height = vh, weight = vwt where id = sd.id;
      tw := tw + vwt;
    else
      select * into bl from blocks where id = (c->>'piece_id')::uuid for update;
      if bl.id is null then raise exception 'UNKNOWN_BLOCK (cell %)', i; end if;
      if bl.site_id <> v_site then raise exception 'BLOCK_ON_OTHER_SITE %', bl.block_no; end if;
      if bl.status <> 'available' then raise exception 'BLOCK_NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      vl := coalesce(nullif(jnum(c, 'start_length'), 0), bl.length); vw := coalesce(nullif(jnum(c, 'start_width'), 0), bl.width);
      vh := coalesce(nullif(jnum(c, 'start_height'), 0), bl.height); vwt := coalesce(nullif(jnum(c, 'start_weight'), 0), bl.weight);
      if coalesce(vl, 0) <= 0 or coalesce(vw, 0) <= 0 or coalesce(vh, 0) <= 0 or coalesce(vwt, 0) <= 0 then
        raise exception 'PIECE_SIZE_REQUIRED cell % (%: length, width, height and ct)', i, bl.block_no; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, vwt, vl, vw, vh);
      update blocks set status = 'in_batch', length = vl, width = vw, height = vh, weight = vwt where id = bl.id;
      tw := tw + vwt;
    end if;
  end loop;

  i := 0;
  for mid in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'moly_ids','[]'::jsonb)) loop
    i := i + 1;
    if not exists (select 1 from molies where id = mid and site_id = v_site and status = 'available') then raise exception 'MOLY_NOT_AVAILABLE'; end if;
    insert into batch_molies(batch_id, moly_id, position) values (bid, mid, i);
    update molies set status = 'in_use' where id = mid;
  end loop;

  update batches set total_pieces = n, total_weight = tw where id = bid;
  if on_machine then perform floor_set_state(m.id, 'loaded', p_at, bid, null, st.checklist_run_id); end if;
  return jsonb_build_object('batch_id', bid, 'batch_no', bno);
end $function$;

-- Pearl CVD · simple numbers + seed → block at the first separation (owner 05-12-2026). Backward compatible.
-- 1. New blocks: B + running number (= its short code; barcode 3 + 9 digits from the same number). New batches: P + running number, no machine prefix.
--    Both keep the app's high range (owner decision 01-12-2026, Kodllin runs in parallel): first new block B20001, first new batch P1002.
--    Existing numbers stay as they are. Chocolates stay CH_ + number.
-- 2. When a chocolate comes back from the laser separated into pieces, or a cycle ends as separate pieces, every piece that is still a seed
--    becomes a new block (seed attached, same colour, height from the laser / final height). The seed is used (consumed): "Grown into block Bxxxx".
--    The batch cell points to the block from then on. Pieces that are already blocks keep their number.
-- 3. Seed Remove at the laser: the seed gets back its own number and is available again; the block has seed attached = no.

create or replace function next_block_no(out p_no text, out p_barcode text) language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  loop
    n := next_number('barcode_block');
    p_no := 'B' || n; p_barcode := '3' || lpad(n::text, 9, '0');
    exit when not exists (select 1 from blocks where block_no = p_no or barcode = p_barcode);
  end loop;
end $$;
revoke all on function next_block_no() from public, anon, authenticated;

-- a batch cell holding a seed → a new block grown on that seed; returns the block id
create or replace function seed_to_block(p_cell uuid, p_h numeric, p_w numeric, p_at timestamptz, p_status text, p_ref_table text, p_ref uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare bc batch_cells; s seeds; b batches; nb record; kid uuid := gen_random_uuid();
begin
  select * into bc from batch_cells where id = p_cell for update;
  if bc.id is null then raise exception 'UNKNOWN_CELL'; end if;
  if bc.seed_id is null then return bc.block_id; end if;
  select * into s from seeds where id = bc.seed_id for update;
  select * into b from batches where id = bc.batch_id;
  select * into nb from next_block_no();
  perform set_config('app.event_note', 'From seed ' || s.seed_no || ' · ' || coalesce(b.batch_no, 'batch') || ' cell ' || bc.cell_no, true);
  perform app_event('created');
  insert into blocks(id, block_no, barcode, site_id, seed_id, color_id, stress_id, weight, length, width, height, size_band_id, grow_count, seed_separated, status)
  values (kid, nb.p_no, nb.p_barcode, coalesce(b.site_id, s.site_id), s.id, s.color_id, s.stress_id, p_w, s.length, s.width, coalesce(p_h, s.height),
          band_for_height(coalesce(p_h, s.height)), (select count(*) from cycles where batch_id = bc.batch_id and status = 'completed'), false, p_status);
  update batch_cells set piece_type = 'block', block_id = kid, seed_id = null where id = bc.id;
  perform set_config('app.event_note', 'Grown into block ' || nb.p_no || ' · ' || coalesce(b.batch_no, 'batch') || ' cell ' || bc.cell_no, true);
  perform app_event('grown_into_block');
  update seeds set status = 'consumed' where id = s.id;
  perform app_event(null); perform set_config('app.event_note', '', true);
  return kid;
end $$;
revoke all on function seed_to_block(uuid, numeric, numeric, timestamptz, text, text, uuid) from public, anon, authenticated;

-- a cycle that ended as separate pieces: its seeds become blocks with their final height (and weight if weighed)
create or replace function cycle_pieces_to_blocks(p_cycle uuid, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare c cycles; bc batch_cells; h cycle_cell_heights; res jsonb := '[]'::jsonb; kid uuid;
begin
  select * into c from cycles where id = p_cycle;
  if c.id is null or c.output_type <> 'pieces' then return res; end if;
  for bc in select * from batch_cells where batch_id = c.batch_id and held_at_cycle is null and seed_id is not null order by cell_no loop
    select * into h from cycle_cell_heights where cycle_id = c.id and cell_id = bc.id;
    kid := seed_to_block(bc.id, h.final_height, h.final_weight, p_at, case when c.is_final then 'finished' else 'in_batch' end, 'cycle', c.id);
    res := res || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', (select block_no from blocks where id = kid)));
  end loop;
  return res;
end $$;
revoke all on function cycle_pieces_to_blocks(uuid, timestamptz) from public, anon, authenticated;

-- Seed Remove at the laser: the seed under the block gets back its own number and is available again
create or replace function block_seed_remove(p_block uuid, p_at timestamptz, p_ref uuid) returns void language plpgsql security definer set search_path = public as $$
declare k blocks;
begin
  select * into k from blocks where id = p_block for update;
  if k.id is null or k.seed_id is null or k.seed_separated then return; end if;
  perform set_config('app.event_note', 'Seed removed at the laser · seed ' || coalesce((select seed_no from seeds where id = k.seed_id), '?') || ' is free again', true);
  perform app_event('seed_removed');
  update blocks set seed_separated = true where id = k.id;
  perform set_config('app.event_note', 'Back from block ' || k.block_no || ' (seed removed at the laser)', true);
  perform app_event('seed_removed');
  update seeds set status = 'available' where id = k.seed_id;
  perform app_event(null); perform set_config('app.event_note', '', true);
end $$;
revoke all on function block_seed_remove(uuid, timestamptz, uuid) from public, anon, authenticated;

-- batch load: simple batch number
CREATE OR REPLACE FUNCTION public.floor_batch_load_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare st machine_state; m machines; bid uuid := (p->>'batch_id')::uuid; c jsonb; n int; i int := 0;
        ss int := (p->>'seed_size')::int; hs int := (p->>'holder_size')::int; g int; cx numeric; cy numeric;
        sd seeds; bl blocks; tw numeric := 0; bno text; mid uuid; v_site uuid; on_machine boolean := nullif(p->>'machine_id', '') is not null;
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
    if v_site is null or v_site not in (select visible_site_ids()) then raise exception 'NO_SITE_FOR_THIS_DEVICE'; end if;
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
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height);
      update seeds set status = 'in_batch' where id = sd.id;
      tw := tw + coalesce(sd.weight, 0);
    else
      select * into bl from blocks where id = (c->>'piece_id')::uuid for update;
      if bl.id is null then raise exception 'UNKNOWN_BLOCK (cell %)', i; end if;
      if bl.site_id <> v_site then raise exception 'BLOCK_ON_OTHER_SITE %', bl.block_no; end if;
      if bl.status <> 'available' then raise exception 'BLOCK_NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height);
      update blocks set status = 'in_batch' where id = bl.id;
      tw := tw + coalesce(bl.weight, 0);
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
revoke all on function floor_batch_load_core(jsonb, timestamptz) from public, anon, authenticated;

-- purchase: simple block numbers
CREATE OR REPLACE FUNCTION public.create_purchase(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid uuid := gen_random_uuid(); seq bigint; pdate date := (p->>'purchase_date')::date; site uuid := (p->>'site_id')::uuid;
        pcode text; pno text; it jsonb; k int := 0; tw numeric := 0; made jsonb := '[]'::jsonb; bno text; bc text;
begin
  if p->>'kind' <> 'block' then return create_purchase_core(p); end if;
  if not can('stock.purchase') then raise exception 'NOT_ALLOWED: purchases'; end if;
  if site is null or site not in (select visible_site_ids()) then raise exception 'SITE_NOT_ALLOWED'; end if;
  if pdate is null then raise exception 'DATE_REQUIRED'; end if;
  seq := next_number('purchase_no');
  pcode := 'PS' || seq; pno := 'PUR/' || to_char(pdate, 'DDMMYY') || '/' || lpad(seq::text, 4, '0');
  insert into purchases(id, purchase_no, purchase_code, site_id, party_id, purchase_date, kind, price_ct, location, notes)
  values (pid, pno, pcode, site, nullif(p->>'party_id','')::uuid, pdate, 'block', jnum(p,'price_ct'), nullif(p->>'location',''), nullif(p->>'notes',''));
  for it in select value from jsonb_array_elements(coalesce(p->'blocks', p->'seeds', '[]'::jsonb)) loop
    k := k + 1;
    if jnum(it,'weight') is null or jnum(it,'weight') <= 0 then raise exception 'WEIGHT_REQUIRED (row %)', k; end if;
    select x.p_no, x.p_barcode into bno, bc from next_block_no() x;   -- simple block number B + n = its short code (owner 05-12-2026)
    perform app_event('purchased');
    insert into blocks(block_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status)
    values (bno, bc, site, coalesce(nullif(it->>'size_band_id','')::uuid, band_for_height(jnum(it,'height'))), nullif(it->>'color_id','')::uuid, nullif(it->>'stress_id','')::uuid,
            jnum(it,'weight'), jnum(it,'length'), jnum(it,'width'), jnum(it,'height'), 'available');
    perform app_event(null);
    tw := tw + jnum(it,'weight');
    made := made || jsonb_build_array(jsonb_build_object('no', bno, 'barcode', bc, 'weight', jnum(it,'weight')));
  end loop;
  if k = 0 then raise exception 'NO_BLOCKS'; end if;
  update purchases set total_pcs = k, weight_ct = tw, total_value = coalesce(jnum(p,'total_value'), case when jnum(p,'price_ct') is not null then round(tw * jnum(p,'price_ct'), 2) end) where id = pid;
  return jsonb_build_object('purchase_id', pid, 'purchase_no', pno, 'purchase_code', pcode, 'items', made);
end $function$;

-- laser: separated into pieces → seeds become blocks; Seed Remove
CREATE OR REPLACE FUNCTION public.laser_receive_separate(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); newb jsonb := '[]'::jsonb; seedoff boolean := 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  site := (select site_id from laser_jobs where id = jid);
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)); end if;
    -- first separation (owner 05-12-2026): a piece that is still a seed becomes a new block (B + n); the cell now points to the block
    if bc.seed_id is not null then
      perform seed_to_block(bc.id, jnum(r, 'height'), jnum(r, 'weight'), p_at, 'in_batch', 'laser_job', jid);
      select * into bc from batch_cells where id = bc.id;
      newb := newb || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', (select block_no from blocks where id = bc.block_id)));
    end if;
    pid := coalesce(bc.seed_id, bc.block_id);
    pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      nheld := nheld + 1;
    elsif coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno;
    end if;
    if jnum(r, 'weight') is null then allw := false; else sumw := sumw + jnum(r, 'weight'); end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'));
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at, jnum(r, 'weight'), jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number' end, current_person_id(), 'laser_job', jid);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  if allw then tw := coalesce(tw, sumw); end if;
  if tw is null or tw <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  if tw > coalesce(i.issue_weight, tw) then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tw, i.issue_weight; end if;
  if not allw then   -- the total is the laser output (per-piece weights not taken)
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (jid, i.id, 'cell_piece', 'chocolate', ch.id, ch.chocolate_no, tw);
  end if;
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', tw, ch.batch_id, c.id, site, n || ' pieces, each keeps its number', current_person_id(), 'laser_job', jid);
  update cycles set output_type = 'pieces', output_weight = tw where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  if c.is_final then   -- after the final cycle the separated pieces are finished diamonds (owner 05-12-2026): ready for final details and issue to owner
    update seeds s set status = 'finished', height = coalesce(o.height, s.height), weight = coalesce(o.weight, s.weight)
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'seed' and o.piece_id = s.id
       and s.id in (select seed_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
    update blocks k set status = 'finished', height = coalesce(o.height, k.height), weight = coalesce(o.weight, k.weight)
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'block' and o.piece_id = k.id
       and k.id in (select block_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
  end if;
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  if seedoff then   -- Seed Remove at the laser: each seed gets back its own number and is available again
    perform block_seed_remove(bc2.block_id, p_at, jid) from batch_cells bc2 where bc2.batch_id = ch.batch_id and bc2.block_id is not null
      and bc2.cell_no in (select (value->>'cell_no')::int from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)));
  end if;
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw, 'new_blocks', newb);
end $function$;
revoke all on function laser_receive_separate(jsonb, timestamptz) from public, anon, authenticated;

-- dispatch: cycle end as separate pieces → blocks; Seed Remove on a facing receive
CREATE OR REPLACE FUNCTION public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

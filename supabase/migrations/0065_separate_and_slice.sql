-- Separate + Slice in one step (owner 07-12-2026). Separate and Slice stay separate processes; when the laser ticks BOTH at issue,
-- the separate receive takes, per piece: the continuing block (ct / L / W / H, keeps its number) and the seed(s) sliced off it
-- (ct / L / W / H each, become new seeds S<n> that remember the block and batch). The separated piece = block + its seeds.
-- Also: a separate now stores each block's own weight / size when given, so a block can be cut or sliced later (replay G23:
-- "Pieces so far weigh 4.720 ct, more than the block (0 ct)").
create or replace function public.laser_receive_separate(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); newb jsonb := '[]'::jsonb; seedoff boolean := 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
        -- Separate + Slice ticked together at issue (owner 07-12-2026): each piece comes back as its block + the seed(s) sliced off, in this one step
        slc boolean := 'Slice' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}'));
        x jsonb; sn bigint; sno text; sid uuid; slw numeric; contw numeric := 0; anysl boolean := false; kids jsonb := '[]'::jsonb; white uuid; t2 uuid; held boolean;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  site := (select site_id from laser_jobs where id = jid);
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)); end if;
    held := coalesce((r->>'hold')::boolean, false);
    slw := case when held then 0 else coalesce((select sum(jnum(e.value, 'weight')) from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e), 0) end;
    if slc and not held then
      if coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED piece % (block weight after slicing)', bc.cell_no; end if;
      if exists (select 1 from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e where coalesce(jnum(e.value, 'weight'), 0) <= 0) then
        raise exception 'WEIGHT_REQUIRED piece % (every seed sliced off)', bc.cell_no; end if;
    elsif jsonb_array_length(coalesce(r->'slices', '[]'::jsonb)) > 0 and not held then raise exception 'SLICE_NOT_ISSUED (tick Slice at issue)';
    end if;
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
    if jnum(r, 'weight') is null then allw := false; else sumw := sumw + jnum(r, 'weight') + slw; end if;
    if not held then contw := contw + coalesce(jnum(r, 'weight'), 0); end if;
    -- the block keeps its number with its size after the laser (weight / L / W when given), so it can be cut or sliced later
    if not held and bc.block_id is not null and (jnum(r, 'weight') is not null or jnum(r, 'length') is not null or jnum(r, 'height') is not null) then
      update blocks set weight = coalesce(jnum(r, 'weight'), weight), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width),
             height = coalesce(jnum(r, 'height'), height), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id) where id = bc.block_id;
    end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'));
    -- every seed sliced off this piece → a NEW SEED S<n> that remembers its block and batch (same as a slice in a PKT job)
    if not held then
      for x in select value from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) loop
        sn := next_number('barcode_seed'); sno := 'S' || sn; anysl := true;
        perform app_event('sliced');
        perform set_config('app.event_note', 'Sliced from block ' || pno || coalesce(' · ' || (select batch_no from batches where id = ch.batch_id), '') || ' (separate + slice)', true);
        insert into seeds(seed_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_block_id, from_batch_id)
        values (sno, '1' || lpad(sn::text, 9, '0'), site, coalesce(nullif(x->>'size_band_id', '')::uuid, band_for_height(jnum(x, 'height'))),
                coalesce(nullif(x->>'color_id', '')::uuid, white), coalesce(nullif(x->>'stress_id', '')::uuid, t2),
                jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'), 'available', 'slice', pid, ch.batch_id)
        returning id into sid;
        perform set_config('app.event_note', '', true); perform app_event(null);
        insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height)
        values (jid, i.id, 'child_plate', 'seed', sid, sno, bc.cell_no, jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'));
        kids := kids || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'seed_no', sno, 'from', pno));
      end loop;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at,
            case when slw > 0 then jnum(r, 'weight') + slw else jnum(r, 'weight') end, jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number'
                                          || case when slw > 0 then ' · ' || slw || ' ct sliced off as new seed(s), block ' || jnum(r, 'weight') || ' ct' else '' end end,
            current_person_id(), 'laser_job', jid);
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
  -- what goes on to the next cycle: the blocks only (sliced-off seeds leave the batch for seed stock)
  update cycles set output_type = 'pieces', output_weight = case when anysl then contw else tw end where id = c.id;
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
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw, 'new_blocks', newb, 'new_seeds', kids,
                            'continuing_weight', case when anysl then contw end);
end $function$;

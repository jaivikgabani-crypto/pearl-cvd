-- 0109 (owner 11-12-2026): growth rate from start and final heights of the same pieces; separate pieces must be weighed
-- (end cycle: total of all pieces; laser separate: each piece, total = sum); held pieces no longer double-count the laser output
-- and no longer count in the next cycle's weight in.

CREATE OR REPLACE FUNCTION public.floor_cycle_end_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c cycles; st machine_state; b batches; v_end timestamptz := (p->>'end_at')::timestamptz; h jsonb;
        hours numeric; abh numeric; ag numeric; mx numeric; mn numeric; net numeric; mss numeric; went numeric; ch jsonb := p->'chocolate';
        choc_id uuid := gen_random_uuid(); cno bigint; final boolean := coalesce((p->>'is_final')::boolean, false);
        warn text[] := '{}'; pieces boolean := p->>'result' = 'pieces'; pw numeric := jnum(p,'pieces_weight');
begin
  select * into c from cycles where id = (p->>'cycle_id')::uuid for update;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status = 'completed' then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  st := floor_machine(c.machine_id);
  if st.state <> 'operational' or st.cycle_id <> c.id then raise exception 'CYCLE_NOT_RUNNING_ON_MACHINE'; end if;
  if v_end <= c.start_at then raise exception 'END_BEFORE_START'; end if;
  if v_end > p_at + interval '5 minutes' then raise exception 'END_TIME_IN_THE_FUTURE'; end if;
  if nullif(p->>'reason_id','') is null then raise exception 'END_REASON_REQUIRED'; end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'RESULT_PHOTO_REQUIRED'; end if;
  if not pieces and (ch is null or jnum(ch,'weight') is null) then raise exception 'CHOCOLATE_WEIGHT_REQUIRED'; end if;
  select * into b from batches where id = c.batch_id;

  for h in select value from jsonb_array_elements(coalesce(p->'heights','[]'::jsonb)) loop
    update cycle_cell_heights cch set final_height = jnum(h,'final'), final_weight = coalesce(jnum(h,'weight'), cch.final_weight)
      from batch_cells bc where bc.id = cch.cell_id and cch.cycle_id = c.id and bc.cell_no = (h->>'cell_no')::int;
  end loop;
  select array_agg('cell ' || bc.cell_no) into warn from cycle_cell_heights cch join batch_cells bc on bc.id = cch.cell_id
   where cch.cycle_id = c.id and cch.final_height > 0 and cch.final_height < cch.start_height;

  -- metrics (same formulas as Kodllin; see src/lib/formulas.ts)
  hours := round((extract(epoch from v_end - c.start_at) / 3600)::numeric, 2);
  -- start and final averaged over the SAME pieces (owner 11-12-2026: growth rate must be exact); a piece with no final height is left out of both
  select avg(start_height) filter (where final_height > 0), avg(final_height) filter (where final_height > 0), max(final_height) filter (where final_height > 0),
         min(final_height) filter (where final_height > 0)
    into abh, ag, mx, mn from cycle_cell_heights where cycle_id = c.id;
  if abh is null then select avg(start_height) into abh from cycle_cell_heights where cycle_id = c.id; end if;
  net := coalesce(ag, 0) - coalesce(abh, 0);
  select max(start_width) into mss from batch_cells where batch_id = b.id;
  -- pieces that came out separate last cycle go in as they are: their weight is the last cycle's piece weight, else the loading weight
  -- the last cycle's weight less what the laser took off the pieces since (was the last cycle's weight: 1.80 ct in, 1.53 ct after facing)
  went := case when c.input_type = 'batch' then batch_weight_now(b.id)
               else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end;

  if pieces then
    -- not joined (short cycle): no chocolate; each piece keeps its own number and goes on as a separate piece
    choc_id := null;
    pw := coalesce(pw, (select sum(final_weight) from cycle_cell_heights where cycle_id = c.id having count(*) = count(final_weight)));
    -- weight out is needed for weight grown and laser loss (owner 11-12-2026)
    if pw is null or pw <= 0 then raise exception 'PIECES_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  else
  cno := next_number('chocolate_no');
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height,
                         color_id, stress_id, total_pieces, status)
  values (choc_id, 'CH_' || cno, '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), c.site_id, b.id, c.id,
          jnum(ch,'weight'), jnum(ch,'weight'), jnum(ch,'length'), jnum(ch,'width'), jnum(ch,'height'),
          nullif(ch->>'color_id','')::uuid, nullif(ch->>'stress_id','')::uuid, b.total_pieces, 'available');
  end if;
  if c.input_chocolate_id is not null then update chocolates set status = 'consumed' where id = c.input_chocolate_id; end if;

  update cycles set end_at = v_end, end_entered_at = p_at, end_reason_id = (p->>'reason_id')::uuid, end_remark = nullif(p->>'remark',''),
         ended_by = current_person_id(), output_chocolate_id = choc_id, is_final = final, status = 'completed',
         output_type = case when pieces then 'pieces' else 'chocolate' end, output_weight = case when pieces then pw else jnum(ch,'weight') end,
         run_hours = hours, avg_batch_height = round(abh, 2), avg_growth = round(ag, 2), net_height = round(net, 2),
         avg_growth_rate = case when hours > 0 then round(net * 1000 / hours, 2) end,
         max_growth_rate = case when hours > 0 then round((mx - abh) * 1000 / hours, 2) end,
         min_growth_rate = case when hours > 0 then round((mn - abh) * 1000 / hours, 2) end,
         max_seed_size = round(mss, 2), mkb_pct = case when mss > 0 then round(net * 100 / mss, 2) end,
         weight_entering = went, net_weight = case when pieces then pw - coalesce(went, 0) else jnum(ch,'weight') - coalesce(went, 0) end
   where id = c.id;
  perform floor_add_photos(p->'photos', c.site_id, 'cycle', c.id, 'result');
  -- blocks that grew this cycle (chocolate or separate): their height is the final height and an old weight no longer holds
  -- (finished pieces kept their weight from two cycles before). Seeds become blocks with the final values (cycle_pieces_to_blocks).
  perform set_config('app.importing', 'on', true);
  update blocks k set height = coalesce(fh.final_height, k.height), weight = fh.final_weight
    from batch_cells xc join cycle_cell_heights fh on fh.cell_id = xc.id and fh.cycle_id = c.id
   where xc.batch_id = b.id and xc.held_at_cycle is null and k.id = xc.block_id;
  perform set_config('app.importing', 'off', true);

  if final then
    update batches set status = 'completed' where id = b.id;
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id);
    if pieces then
      -- final cycle with separate pieces: the pieces themselves are the result; back to stock with their grown height
      update seeds s set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, s.height), weight = h.final_weight
        from batch_cells bc left join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c.id
       where bc.batch_id = b.id and bc.held_at_cycle is null and s.id = bc.seed_id;
      update blocks k set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, k.height), weight = h.final_weight
        from batch_cells bc left join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c.id
       where bc.batch_id = b.id and bc.held_at_cycle is null and k.id = bc.block_id;
    else
    update seeds set status = 'consumed', grow_count = grow_count + 1 where id in (select seed_id from batch_cells where batch_id = b.id);
    update blocks set status = 'consumed', grow_count = grow_count + 1 where id in (select block_id from batch_cells where batch_id = b.id);
    end if;
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, null, null, null);
  else
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, b.id, null, null);
  end if;
  return jsonb_build_object('cycle_id', c.id, 'result', case when pieces then 'pieces' else 'chocolate' end, 'chocolate_no', case when cno is not null then 'CH_' || cno end, 'avg_growth_rate',
                            (select avg_growth_rate from cycles where id = c.id), 'warnings', to_jsonb(coalesce(warn, '{}')));
end $function$;

CREATE OR REPLACE FUNCTION public.laser_receive_separate(p jsonb, p_at timestamp with time zone)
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
    elsif not held and coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED piece % (weigh each piece)', bc.cell_no;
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
    -- a held piece need not be weighed; leaving it out must not add a second total output row on top of the per-piece rows
    if jnum(r, 'weight') is null then if not held then allw := false; end if; else sumw := sumw + jnum(r, 'weight') + slw; end if;
    if not held then contw := contw + coalesce(jnum(r, 'weight'), 0); end if;
    -- the block keeps its number with its size after the laser (weight / L / W when given), so it can be cut or sliced later
    if bc.block_id is not null and (not held or jnum(r, 'weight') is not null) and (jnum(r, 'weight') is not null or jnum(r, 'length') is not null or jnum(r, 'height') is not null) then
      update blocks set weight = jnum(r, 'weight'), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width),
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
  -- every piece weighed: the total is their sum (owner 11-12-2026), not a separately typed figure
  if allw then tw := sumw; end if;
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
  -- held pieces leave the batch, so they are not part of the next cycle's weight in (owner 11-12-2026)
  update cycles set output_type = 'pieces', output_weight = case when anysl or nheld > 0 then contw else tw end where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  if c.is_final then   -- after the final cycle the separated pieces are finished diamonds (owner 05-12-2026): ready for final details and issue to owner
    update seeds s set status = 'finished', height = coalesce(o.height, s.height), weight = o.weight
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'seed' and o.piece_id = s.id
       and s.id in (select seed_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
    update blocks k set status = 'finished', height = coalesce(o.height, k.height), weight = o.weight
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

CREATE OR REPLACE FUNCTION public.batch_result(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches; q text := trim(p_q); v_code text;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  v_code := case when upper(q) ~ '^C\d+$' then 'CH_' || substr(q, 2) else q end;
  select * into b from batches where (batch_no = q or batch_no ilike q) and site_id = any(array(select visible_site_ids())) and deleted_at is null limit 1;
  if b.id is null then   -- the batch's name: "PE01 MAY01-26", "PE01/MAY01-26" (owner 10-12-2026)
    select bt.* into b from batches bt join machines m on m.id = bt.ident_machine_id
     where upper(m.code) || ' ' || bt.ident_run = upper(regexp_replace(q, '[[:space:]/·]+', ' ', 'g'))
       and bt.site_id = any(array(select visible_site_ids())) and bt.deleted_at is null order by bt.created_at desc limit 1;
  end if;
  if b.id is null then   -- a chocolate (CH_527 / C527 / barcode) → its batch
    select bt.* into b from chocolates ch join batches bt on bt.id = ch.batch_id
    where (ch.chocolate_no = v_code or ch.barcode = q or ch.short_code = upper(q)) and ch.site_id = any(array(select visible_site_ids())) limit 1;
  end if;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'machine', (select m.code from machines m where m.id = b.machine_id), 'status', b.status,
    'seed_make', b.seed_make, 'separation', b.separation, 'treatment_time', b.treatment_time, 'recipe', (select name from recipes where id = b.recipe_id),
    'seed_size', b.seed_size, 'total_pieces', coalesce(b.total_pieces, (select count(*) from batch_cells where batch_id = b.id)),
    'moly_stacking_text', b.moly_stacking_text,
    'moly_dia', (select string_agg(distinct trim(to_char(mt.diameter, 'FM999D##'), '.'), '/') from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'moly_height', (select string_agg(trim(to_char(mt.thickness, 'FM999D##'), '.'), '+' order by bm.position) || coalesce('=' || nullif(trim(to_char(sum(mt.thickness), 'FM999D##'), '.'), ''), '')
                    from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'cells', coalesce((select jsonb_agg(jsonb_build_object('id', bc.id, 'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col) order by bc.cell_no) from batch_cells bc where bc.batch_id = b.id), '[]'::jsonb),
    'cycles', coalesce((select jsonb_agg(jsonb_build_object(
        'cycle_id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'status', c.status, 'start_at', c.start_at, 'started_by', c.started_by_name, 'microscope_by', c.microscope_by_name,
        'end_at', c.end_at, 'ended_by', c.ended_by_name, 'end_reason', (select name from closure_reasons where id = c.end_reason_id), 'remark', coalesce(c.end_remark, c.start_remark),
        -- weight going in: the seeds/blocks (main run), else the chocolate after laser facing, else the previous run's chocolate
        'initial_wt', case when c.cycle_no = 1 then (select sum(start_weight) from batch_cells where batch_id = b.id)
                      when c.input_type = 'batch' then coalesce(c.weight_entering, (select sum(start_weight) from batch_cells where batch_id = b.id))
                      else coalesce((select e.weight from piece_events e where e.piece_id = c.input_chocolate_id and e.event_type = 'faced' and e.weight > 0 and e.at <= c.start_at order by e.at desc limit 1),
                                    (select ch.weight from cycles pc join chocolates ch on ch.id = pc.output_chocolate_id where pc.batch_id = b.id and pc.cycle_no = c.cycle_no - 1),
                                    (select weight from chocolates where id = c.input_chocolate_id)) end,
        'final_wt', coalesce((select weight from chocolates where id = c.output_chocolate_id), c.output_weight), 'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id),
        'avg_initial_hg', (select round(coalesce(avg(start_height) filter (where final_height > 0), avg(start_height)), 2) from cycle_cell_heights where cycle_id = c.id and start_height is not null),  -- same pieces as the final average
        'avg_final_hg', (select round(avg(final_height), 2) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'avg_growth_hg', c.net_height, 'run_hours', c.run_hours, 'growth_rate', c.avg_growth_rate, 'max_rate', c.max_growth_rate, 'min_rate', c.min_growth_rate, 'mkb', c.mkb_pct,
        'run_pcs', (select count(*) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'post_leak_rate', c.post_leak_rate,
        -- imported Kodllin cycles keep Kodllin's stored rate; flag it when it differs from the heights (owner 11-12-2026)
        'rate_from_heights', (select round((avg(final_height) filter (where final_height > 0) - avg(start_height) filter (where final_height > 0)) * 1000 / nullif(c.run_hours, 0), 2)
                              from cycle_cell_heights where cycle_id = c.id),
        'kodllin', c.kodllin_id is not null,
        'hold_pcs', (select count(*) from batch_cells where batch_id = b.id and held_at_cycle = c.cycle_no),
        'add_pcs', (select count(*) from batch_cells where batch_id = b.id and added_at_cycle = c.cycle_no and c.cycle_no > 1),
        'heights', coalesce((select jsonb_object_agg(h.cell_id, jsonb_build_array(h.start_height, h.final_height)) from cycle_cell_heights h where h.cycle_id = c.id), '{}'::jsonb)
      ) order by c.cycle_no) from cycles c where c.batch_id = b.id and c.deleted_at is null), '[]'::jsonb));
end $function$;

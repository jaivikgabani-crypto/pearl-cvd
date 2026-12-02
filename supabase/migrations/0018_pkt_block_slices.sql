-- Owner (02-12-2026): a block at Laser Cutting/PKT is either
--   • SEED REMOVAL — the mother seed the block grew on is cut off; it comes back with the SAME seed number it had when it was loaded
--     and is available again for another run (unchanged rule), or
--   • SLICED — into 2 blocks or into several slices. The block keeps its number (with the seed, if still attached);
--     every other slice is a NEW child block <block_no>/n (next free n), linked to the parent.
-- New payload for slicing: mode 'slice', main = the piece that keeps the number, slices = [ {weight, length, width, height, photo_id}, … ] (1 or more).
-- The old 'plate' payload (main + other) is still accepted = slice with one child.
create or replace function laser_receive_pkt_block(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; bl blocks; v_mode text := p->>'mode'; m jsonb := p->'main'; o jsonb := p->'other';
        sl jsonb; x jsonb; tot numeric; cno text; cid uuid; white uuid; t2 uuid; sd seeds; res jsonb; kids jsonb := '[]'::jsonb;
begin
  if (select operation from laser_jobs where id = jid) <> 'pkt' then raise exception 'NOT_A_PKT_JOB'; end if;
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'block' then raise exception 'INPUT_IS_NOT_A_BLOCK'; end if;
  select * into bl from blocks where id = i.piece_id for update;
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  if v_mode = 'plate' then v_mode := 'slice'; sl := jsonb_build_array(o);
  elsif v_mode = 'slice' then sl := coalesce(p->'slices', case when o is not null then jsonb_build_array(o) end, '[]'::jsonb);
  elsif v_mode = 'seed_removal' then sl := '[]'::jsonb;
  else raise exception 'MODE_MUST_BE_SEED_REMOVAL_OR_SLICE'; end if;

  if jnum(m,'weight') is null then raise exception 'WEIGHT_REQUIRED (block %)', bl.block_no; end if;
  if v_mode = 'seed_removal' and jnum(o,'weight') is null then raise exception 'BOTH_WEIGHTS_REQUIRED'; end if;
  if v_mode = 'slice' then
    if jsonb_array_length(sl) < 1 then raise exception 'AT_LEAST_ONE_SLICE_REQUIRED'; end if;
    if exists (select 1 from jsonb_array_elements(sl) e where jnum(e.value,'weight') is null or jnum(e.value,'weight') <= 0) then raise exception 'WEIGHT_REQUIRED (every slice)'; end if;
  end if;
  tot := jnum(m,'weight') + case when v_mode = 'seed_removal' then jnum(o,'weight') else (select sum(jnum(e.value,'weight')) from jsonb_array_elements(sl) e) end;
  if tot > i.issue_weight then raise exception 'OUTPUT_WEIGHT_MORE_THAN_INPUT (% > %)', tot, i.issue_weight; end if;
  if v_mode = 'seed_removal' and (bl.seed_id is null or bl.seed_separated or bl.parent_block_id is not null) then
    raise exception 'NO_SEED_ATTACHED_TO_THIS_BLOCK (use slicing)'; end if;

  -- the block keeps its number with its new size
  perform app_event(case v_mode when 'seed_removal' then 'seed_removed' else 'sliced' end);
  update blocks set weight = jnum(m,'weight'), length = coalesce(jnum(m,'length'), length), width = coalesce(jnum(m,'width'), width),
         height = coalesce(jnum(m,'height'), height), size_band_id = coalesce(nullif(m->>'size_band_id','')::uuid, band_for_height(jnum(m,'height')), size_band_id),
         color_id = coalesce(nullif(m->>'color_id','')::uuid, color_id, white), stress_id = coalesce(nullif(m->>'stress_id','')::uuid, stress_id, t2),
         seed_separated = seed_separated or v_mode = 'seed_removal', status = 'available'
   where id = bl.id;
  insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
  values (jid, i.id, 'same_piece', 'block', bl.id, bl.block_no, jnum(m,'weight'), jnum(m,'length'), jnum(m,'width'), jnum(m,'height'), nullif(m->>'photo_id','')::uuid);

  if v_mode = 'seed_removal' then
    -- the mother seed is separated: same seed number as when it was loaded, available for the next run
    select * into sd from seeds where id = bl.seed_id for update;
    perform app_event('seed_recovered');
    update seeds set weight = jnum(o,'weight'), length = coalesce(jnum(o,'length'), length), width = coalesce(jnum(o,'width'), width),
           height = coalesce(jnum(o,'height'), height), size_band_id = coalesce(nullif(o->>'size_band_id','')::uuid, band_for_height(jnum(o,'height')), size_band_id),
           color_id = coalesce(nullif(o->>'color_id','')::uuid, white), stress_id = coalesce(nullif(o->>'stress_id','')::uuid, t2), status = 'available'
     where id = sd.id;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'recovered_seed', 'seed', sd.id, sd.seed_no, jnum(o,'weight'), jnum(o,'length'), jnum(o,'width'), jnum(o,'height'), nullif(o->>'photo_id','')::uuid);
    res := jsonb_build_object('block_no', bl.block_no, 'seed_no', sd.seed_no);
  else
    -- every other slice → NEW child block <block_no>/n, in the order entered
    for x in select value from jsonb_array_elements(sl) loop
      cno := next_child_no(bl.block_no);
      perform app_event('plate_created');
      insert into blocks(block_no, barcode, site_id, parent_block_id, chocolate_id, size_band_id, color_id, stress_id, weight, length, width, height, status)
      values (cno, '3' || lpad(next_number('barcode_block')::text, 9, '0'), bl.site_id, bl.id, bl.chocolate_id,
              coalesce(nullif(x->>'size_band_id','')::uuid, band_for_height(jnum(x,'height'))), coalesce(nullif(x->>'color_id','')::uuid, white),
              coalesce(nullif(x->>'stress_id','')::uuid, t2), jnum(x,'weight'), jnum(x,'length'), jnum(x,'width'), jnum(x,'height'), 'available')
      returning id into cid;
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
      values (jid, i.id, 'child_plate', 'block', cid, cno, jnum(x,'weight'), jnum(x,'length'), jnum(x,'width'), jnum(x,'height'), nullif(x->>'photo_id','')::uuid);
      kids := kids || to_jsonb(cno);
    end loop;
    res := jsonb_build_object('block_no', bl.block_no, 'child_no', kids->>0, 'children', kids);
  end if;
  perform app_event(null);
  update laser_job_inputs set status = 'received', received_at = p_at, mode = v_mode where id = i.id;
  perform floor_add_photos(p->'photos', bl.site_id, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return res || jsonb_build_object('job_id', jid, 'loss', i.issue_weight - tot);
end $$;

revoke all on function laser_receive_pkt_block(jsonb, timestamptz) from public, anon, authenticated;

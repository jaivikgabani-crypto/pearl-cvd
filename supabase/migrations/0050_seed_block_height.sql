-- Pearl CVD · a seed that becomes a block without a laser height (held at the laser) takes its last grown height, not its start height (05-12-2026).
-- Backward compatible: function body only.
CREATE OR REPLACE FUNCTION public.seed_to_block(p_cell uuid, p_h numeric, p_w numeric, p_at timestamp with time zone, p_status text, p_ref_table text, p_ref uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bc batch_cells; s seeds; b batches; nb record; kid uuid := gen_random_uuid(); h numeric;
begin
  select * into bc from batch_cells where id = p_cell for update;
  if bc.id is null then raise exception 'UNKNOWN_CELL'; end if;
  if bc.seed_id is null then return bc.block_id; end if;
  select * into s from seeds where id = bc.seed_id for update;
  select * into b from batches where id = bc.batch_id;
  select * into nb from next_block_no();
  -- height: from the laser; else the cell's last grown height (a piece held at the laser); else the seed's own
  h := coalesce(p_h, (select ch.final_height from cycle_cell_heights ch join cycles c on c.id = ch.cycle_id
                       where ch.cell_id = bc.id and c.status = 'completed' and ch.final_height is not null order by c.cycle_no desc limit 1), s.height);
  perform set_config('app.event_note', 'From seed ' || s.seed_no || ' · ' || coalesce(b.batch_no, 'batch') || ' cell ' || bc.cell_no, true);
  perform app_event('created');
  insert into blocks(id, block_no, barcode, site_id, seed_id, color_id, stress_id, weight, length, width, height, size_band_id, grow_count, seed_separated, status)
  values (kid, nb.p_no, nb.p_barcode, coalesce(b.site_id, s.site_id), s.id, s.color_id, s.stress_id, p_w, s.length, s.width, h,
          band_for_height(h), (select count(*) from cycles where batch_id = bc.batch_id and status = 'completed'), false, p_status);
  update batch_cells set piece_type = 'block', block_id = kid, seed_id = null where id = bc.id;
  perform set_config('app.event_note', 'Grown into block ' || nb.p_no || ' · ' || coalesce(b.batch_no, 'batch') || ' cell ' || bc.cell_no, true);
  perform app_event('grown_into_block');
  update seeds set status = 'consumed' where id = s.id;
  perform app_event(null); perform set_config('app.event_note', '', true);
  return kid;
end $function$;

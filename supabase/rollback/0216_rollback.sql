-- Undo 0216: the three patched functions as they were after 0215, and the new helpers dropped. No data was changed by 0216.
CREATE OR REPLACE FUNCTION public.hold_box()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED: hold box (admin and owner only)'; end if;
  return coalesce((select jsonb_agg(x order by x->>'held_at' desc) from (
    select jsonb_build_object('cell_id', bc.id, 'batch_id', b.id, 'batch_no', b.batch_no, 'cell_no', bc.cell_no, 'piece_type', bc.piece_type,
      'piece_id', coalesce(bc.seed_id, bc.block_id), 'piece_no', coalesce(s.seed_no, k.block_no), 'code', coalesce(s.short_code, k.short_code),
      'reason', bc.hold_reason, 'decision', bc.hold_decision, 'held_at_cycle', bc.held_at_cycle,
      'held_at', coalesce((select max(e.at) from piece_events e where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = b.id and e.event_type = 'held'),
                          (select start_at from cycles where batch_id = b.id and cycle_no = bc.held_at_cycle limit 1), bc.updated_at),
      'height', cell_latest_height(bc.id), 'weight', coalesce(k.weight, bc.start_weight), 'length', coalesce(k.length, s.length), 'width', coalesce(k.width, s.width),
      -- back into its batch only while the batch waits between cycles
      'batch_waiting', b.status in ('loaded','growing') and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')) x
    from batch_cells bc join batches b on b.id = bc.batch_id
    left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id
    where bc.held_at_cycle is not null and bc.released_at is null and b.deleted_at is null and b.site_id = any(array(select visible_site_ids()))) z), '[]'::jsonb);
end $function$

;
CREATE OR REPLACE FUNCTION public.hold_release(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bc batch_cells; b batches; dest text := coalesce(p->>'to', 'stock'); h numeric; pid uuid; pno text; ptype text; note text;
begin
  select * into bc from batch_cells where id = (p->>'cell_id')::uuid;
  if bc.released_at is not null then return jsonb_build_object('cell_id', bc.id, 'already', bc.released_to); end if;   -- sent twice
  bc := hold_cell(p);
  select * into b from batches where id = bc.batch_id;
  pid := coalesce(bc.seed_id, bc.block_id); ptype := bc.piece_type;
  pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
  h := cell_latest_height(bc.id);   -- latest recorded height (cycle end / laser / polish); a typed height is ignored (owner 16-12-2026)
  if dest = 'stock' then
    if ptype = 'seed' then update seeds set status = 'available', height = coalesce(h, height), grow_count = grow_count + case when exists (select 1 from cycle_cell_heights where cell_id = bc.id and final_height is not null) then 1 else 0 end where id = pid;
    else update blocks set status = 'available', height = coalesce(h, height), size_band_id = coalesce(band_for_height(h), size_band_id) where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'stock' where id = bc.id;
    note := 'From the hold box back to stock (was in ' || coalesce(b.batch_no, 'batch') || ', cell ' || bc.cell_no || ')';
  elsif dest = 'scrap' then
    if coalesce(nullif(p->>'reason', ''), '') = '' then raise exception 'SCRAP_REASON_REQUIRED'; end if;
    if ptype = 'seed' then update seeds set status = 'scrapped', scrap_reason = p->>'reason' where id = pid;
    else update blocks set status = 'scrapped', scrap_reason = p->>'reason' where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'scrap' where id = bc.id;
    note := 'Scrapped from the hold box: ' || (p->>'reason');
  elsif dest = 'batch' then
    if b.status not in ('loaded','growing') or exists (select 1 from cycles where batch_id = b.id and status = 'running') then raise exception 'BATCH_NOT_WAITING (only between cycles)'; end if;
    if jsonb_typeof(p->'cells') = 'array' then   -- new rows for all pieces, this one included (it waits on a place outside the holder until they are set)
      update batch_cells set held_at_cycle = null, hold_reason = null, "row" = "row" + 1000 where id = bc.id;
      perform batch_layout_set(b.id, p, 'Piece back from the hold box', true);
    else
      if (b.layout is not null and bc.x_mm is null) or exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and row = bc.row and col = bc.col) then
        raise exception 'PLACE_GONE (the place of piece % is not free any more: set the pieces in each row again)', bc.cell_no; end if;
      update batch_cells set held_at_cycle = null, hold_reason = null where id = bc.id;
    end if;
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = b.id and held_at_cycle is null) where id = b.id;
    perform batch_layout_renumber(b.id, 'Piece back from the hold box'); select * into bc from batch_cells where id = bc.id;
    note := 'From the hold box back into ' || coalesce(b.batch_no, 'its batch') || ', cell ' || bc.cell_no;
  else raise exception 'BAD_DESTINATION'; end if;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
  values (ptype, pid, pno, case dest when 'scrap' then 'scrapped' when 'batch' then 'unheld' else 'released' end, p_at, h, b.id, b.site_id, note, current_person_id(), 'batch_cells', bc.id);
  return jsonb_build_object('cell_id', bc.id, 'to', dest, 'height', h);
end $function$

;
CREATE OR REPLACE FUNCTION public.polish_job_json(p_job uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'batch_no', b.batch_no, 'layout_version', b.layout_version, 'after_cycle', j.after_cycle, 'sides', j.sides, 'side', coalesce(j.side, case when j.sides = 2 then 'both' else 'growth' end),
    'weight_in', case when j.status = 'issued' then polish_weight_in(j.id) else (select weight_in from polish_sends where job_id = j.id and deleted_at is null) end,
    'weight_out', (select weight from polish_sends where job_id = j.id and deleted_at is null), 'sides_text', polish_sides_text(j.id), 'status', j.status, 'part_of', (select job_no from polish_jobs where id = j.part_of), 'rework', case when j.rework_reason is not null then jsonb_build_object('no', (select job_no from polish_jobs where id = j.rework_of), 'why', j.rework_reason) end, 'issued_at', j.issued_at, 'received_at', j.received_at, 'notes', j.notes,
    'to', (select name from people where id = j.issued_to), 'by', (select name from people where id = j.issued_by),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'type', pp.piece_type, 'piece_id', pp.piece_id, 'no', pp.piece_no,
        'code', coalesce((select short_code from seeds where id = pp.piece_id), (select short_code from blocks where id = pp.piece_id)),
        'sides', coalesce(pp.sides, j.sides), 'side', coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end), 'before', pp.height_before, 'pre', pp.pre_polish_h,
        'weight', case when j.status <> 'issued' then null when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end, 'after', pp.height_after, 'held', pp.held, 'reason', pp.hold_reason) order by pp.cell_no)
      from polish_job_pieces pp where pp.job_id = j.id), '[]'::jsonb),
    'names', case when j.batch_id is not null then names_of(jsonb_build_array(batch_name_json(j.batch_id)))
                  else names_of((select jsonb_agg(piece_name_json(pp.piece_type, pp.piece_id)) from polish_job_pieces pp where pp.job_id = j.id)) end)
  || polish_wave_json(j.id) /* 0203 */
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job
$function$

;
drop function if exists public.piece_facts(text, uuid), public.batch_facts(uuid), public.polish_last(uuid), public.polish_packet_waves(uuid), public.hold_origin(uuid, uuid);
delete from public._migrations where name = '0216_hold_workbench_polish_waves.sql';
notify pgrst, 'reload schema';

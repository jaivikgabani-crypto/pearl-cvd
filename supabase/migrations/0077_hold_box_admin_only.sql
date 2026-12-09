-- Pearl CVD (owner 09-12-2026): only the admin and the owner (an admin with the owner screen) see the hold box.
-- Pieces are still put on hold at the laser / polish / cycle start as before; only the list is limited.
create or replace function hold_box()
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
      'reason', bc.hold_reason, 'held_at_cycle', bc.held_at_cycle,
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
revoke all on function hold_box() from public, anon;
grant execute on function hold_box() to authenticated;

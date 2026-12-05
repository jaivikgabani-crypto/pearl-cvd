-- Pearl CVD · batch pieces list: a block grown on a seed shows that seed (owner 05-12-2026). Backward compatible (one more field).
CREATE OR REPLACE FUNCTION public.batch_detail(p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from batches where id = p_batch_id and site_id in (select visible_site_ids()) and deleted_at is null;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_id', b.id, 'batch_no', b.batch_no, 'status', b.status, 'machine', (select code from machines where id = b.machine_id),
    'seed_size', b.seed_size, 'seed_make', b.seed_make, 'recipe', (select name from recipes where id = b.recipe_id),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object(
        'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'type', bc.piece_type, 'no', coalesce(s.seed_no, bl.block_no),
        'from_seed', (select coalesce(ss.short_code, ss.seed_no) from seeds ss where ss.id = bl.seed_id),
        'color', co.code, 'weight', bc.start_weight, 'start_height', bc.start_height,
        'height', coalesce((select h.final_height from cycle_cell_heights h join cycles c on c.id = h.cycle_id
                             where h.cell_id = bc.id and h.final_height is not null and c.deleted_at is null order by c.cycle_no desc limit 1), bc.start_height),
        'held', bc.held_at_cycle is not null) order by bc.cell_no)
      from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
      left join colors co on co.id = coalesce(s.color_id, bl.color_id)
      where bc.batch_id = b.id), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path, 'kind', ph.kind, 'cycle_no', c.cycle_no, 'taken_at', ph.taken_at) order by ph.taken_at desc)
      from photos ph join cycles c on c.id = ph.entity_id
      where ph.entity_type = 'cycle' and c.batch_id = b.id and c.deleted_at is null), '[]'::jsonb));
end $function$;

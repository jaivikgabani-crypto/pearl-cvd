-- 0127 (owner 16-12-2026): /batch showed no plotting (layout) photo for a new batch (e.g. P1112, 0 cycles): batch_detail read only
-- cycle photos, and the layout photo taken at "Make a batch" belongs to the batch. Now: batch photos (cycle_no null) + cycle photos,
-- one row per stored file (the cycle row wins once cycle 1 copies the plotting photo), newest first. Deleted photos are left out.
create or replace function public.batch_detail(p_batch_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare b batches;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from batches where id = p_batch_id and site_id = any(array(select visible_site_ids())) and deleted_at is null;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_id', b.id, 'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'status', b.status, 'machine', (select code from machines where id = b.machine_id),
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
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'path', x.storage_path, 'kind', x.kind, 'cycle_no', x.cycle_no, 'taken_at', x.taken_at) order by x.taken_at desc)
      from (select distinct on (a.storage_path) a.* from (
              select ph.id, ph.storage_path, ph.kind, c.cycle_no, ph.taken_at, 0 as pref
                from photos ph join cycles c on c.id = ph.entity_id
               where ph.entity_type = 'cycle' and c.batch_id = b.id and c.deleted_at is null and ph.deleted_at is null
              union all
              select ph.id, ph.storage_path, ph.kind, null::int, ph.taken_at, 1
                from photos ph where ph.entity_type = 'batch' and ph.entity_id = b.id and ph.deleted_at is null) a
            order by a.storage_path, a.pref, a.cycle_no) x), '[]'::jsonb));
end $function$;

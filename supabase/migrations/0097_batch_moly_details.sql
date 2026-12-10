-- Owner 10-12-2026: the reading screen shows each moly of the running batch by its kind and size (flat / groove, diameter ×
-- thickness, groove no.), not by its number. floor_batch_json as on production (0093) plus 'molies' (top first). Read only.
CREATE OR REPLACE FUNCTION public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text,
     'molies', (select jsonb_agg(jsonb_build_object('position', bm.position, 'moly_no', mo.moly_no, 'kind', mt.kind, 'diameter', mt.diameter, 'thickness', mt.thickness,
                  'button', mt.button_details, 'code', mt.code) order by bm.position desc)
                from batch_molies bm join molies mo on mo.id = bm.moly_id left join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id), 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'piece_id', coalesce(bc.seed_id, bc.block_id), 'barcode', coalesce(sd.barcode, bl.barcode), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'route', batch_route(b.id), 'now_heights', batch_now_heights(b.id),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'run_no', coalesce(lc.run_no, lc.kodllin_job_no), 'is_final', lc.is_final, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('id', id, 'chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
$function$;

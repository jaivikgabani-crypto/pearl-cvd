-- 0102 (10-12-2026, prod logs: floor_snapshot ~1.1 s after 0101, its most frequent call): floor_snapshot calls floor_batch_json for every
-- machine batch and waiting batch (~145 calls), and that calls batch_route and batch_now_heights. As LANGUAGE sql (security definer, so not
-- inlined) each call is planned from scratch every time (~5 ms of planning per batch). The same queries as plpgsql keep their plans.
-- Bodies unchanged (copied from the live definitions, same on staging and prod); only the language. Prod copy: 119 batches 710 -> 251 ms,
-- output identical for all 437 batches.

CREATE OR REPLACE FUNCTION public.batch_route(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select case when lc.id is null then null else jsonb_build_object(
    'after_cycle', lc.cycle_no,
    'at', case when exists (select 1 from polish_jobs where batch_id = p_batch and status = 'issued') then 'polish'
               when (select status from chocolates where id = lc.output_chocolate_id) = 'at_laser' then 'laser'
               when exists (select 1 from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.batch_id = p_batch and j.issued_at >= lc.end_at and i.status = 'pending') then 'laser'
               else 'lab' end,
    'polish_job', (select jsonb_build_object('id', pj.id, 'job_no', pj.job_no, 'sides', pj.sides, 'issued_at', pj.issued_at, 'to', (select name from people where id = pj.issued_to),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'piece_no', pp.piece_no, 'before', pp.height_before, 'sides', coalesce(pp.sides, pj.sides)) order by pp.cell_no)
                               from polish_job_pieces pp where pp.job_id = pj.id))
                   from polish_jobs pj where pj.batch_id = p_batch and pj.status = 'issued' order by pj.issued_at desc limit 1),
    'steps', coalesce((select jsonb_agg(s order by s->>'out_at') from (
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser'), 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', i.received_at, 'mode', i.mode) s
          from laser_job_inputs i join laser_jobs j on j.id = i.job_id
         where i.piece_id = lc.output_chocolate_id and j.issued_at >= lc.end_at and i.status <> 'cancelled'
        union all
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser') || ' · ' || count(*) || ' pcs', 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', case when bool_and(i.status = 'received') then max(i.received_at) end, 'mode', 'pieces')
          from laser_jobs j join laser_job_inputs i on i.job_id = j.id
         where j.batch_id = p_batch and j.issued_at >= lc.end_at and i.status <> 'cancelled'
         group by j.id, j.processes, j.job_no, j.issued_at
        union all
        select jsonb_build_object('dept', 'polish', 'what', polish_sides_text(pj.id), 'job_no', pj.job_no,
                 'out_at', pj.issued_at, 'back_at', pj.received_at)
          from polish_jobs pj where pj.batch_id = p_batch and pj.after_cycle = lc.cycle_no and pj.status <> 'cancelled') z), '[]'::jsonb)) end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.batch_now_heights(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select jsonb_object_agg(x.cell_no::text, x.h) from (
    select bc.cell_no, coalesce(
      (select pp.height_after from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id
        where pp.cell_id = bc.id and pj.status = 'received' and pj.after_cycle = lc.cycle_no and pp.height_after is not null order by pj.received_at desc limit 1),
      (select o.height from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id join laser_jobs j on j.id = i.job_id
        where j.batch_id = p_batch and o.role = 'same_piece' and o.piece_id = bc.block_id and j.issued_at >= lc.end_at and o.height is not null order by o.created_at desc limit 1),
      (select o.height from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id
        where o.role = 'cell_piece' and i.piece_id = lc.output_chocolate_id and o.cell_no = bc.cell_no and o.height is not null order by o.created_at desc limit 1),
      (select e.height from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at and e.height > 0
        order by e.at desc limit 1),
      (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = lc.id and ch.cell_id = bc.id)) h
    from batch_cells bc
    cross join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc
    where bc.batch_id = p_batch and bc.held_at_cycle is null) x where x.h is not null
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id),
     'recipe_id', b.recipe_id,
     'recipe_changes', (select jsonb_agg(jsonb_build_object('at', rc.at, 'from', (select name from recipes where id = rc.from_recipe_id), 'to', (select name from recipes where id = rc.to_recipe_id),
                          'by', (select name from people where id = rc.person_id), 'note', rc.note) order by rc.at)
                        from recipe_changes rc where rc.batch_id = b.id and rc.deleted_at is null
                          and rc.cycle_id = (select id from cycles where batch_id = b.id and status = 'running' and deleted_at is null order by cycle_no desc limit 1)), 'moly_stacking_text', b.moly_stacking_text,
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
  );
end
$function$;

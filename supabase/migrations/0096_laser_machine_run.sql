-- Owner 10-12-2026: on the Laser screen every chocolate, waiting or at the laser, shows the machine and the run name of the
-- cycle it came from (with its batch no.). laser_snapshot as on production (0087) plus 'machine' and 'run' on each input and
-- the run name as the 15th item of each waiting chocolate. Read only.
CREATE OR REPLACE FUNCTION public.laser_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'server_time', now(),
    'pending', coalesce((select jsonb_agg(jsonb_build_object(
        'id', j.id, 'job_no', j.job_no, 'operation', j.operation, 'processes', to_jsonb(j.processes), 'status', j.status, 'issued_at', j.issued_at,
        'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)),
        'outside', j.issued_to_party is not null, 'challan_no', j.challan_no, 'input_weight', j.input_weight,
        'inputs', (select jsonb_agg(jsonb_build_object('id', i.id, 'piece_type', i.piece_type, 'piece_id', i.piece_id, 'piece_no', i.piece_no, 'status', i.status,
                     'code', coalesce((select short_code from blocks where id = i.piece_id), (select short_code from chocolates where id = i.piece_id)),
                     'weight', i.issue_weight, 'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height,
                     'has_seed', (select bl.seed_id is not null and not bl.seed_separated and bl.parent_block_id is null from blocks bl where bl.id = i.piece_id),
                     'seed', (select jsonb_build_object('seed_no', s.seed_no, 'weight', s.weight, 'length', s.length, 'width', s.width, 'height', s.height)
                              from blocks bl join seeds s on s.id = bl.seed_id where bl.id = i.piece_id and not bl.seed_separated and bl.parent_block_id is null),
                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),
                     'machine', (select m.code from chocolates ch join cycles c on c.id = ch.origin_cycle_id join machines m on m.id = c.machine_id where ch.id = i.piece_id),
                     'run', (select coalesce(c.run_no, c.kodllin_job_no) from chocolates ch join cycles c on c.id = ch.origin_cycle_id where ch.id = i.piece_id),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'piece_type', bc.piece_type,
                                  'piece_no', coalesce(bk.block_no, sd.seed_no), 'width', bc.start_width) order by bc.cell_no)
                               from chocolates ch join batch_cells bc on bc.batch_id = ch.batch_id
                               left join blocks bk on bk.id = bc.block_id left join seeds sd on sd.id = bc.seed_id where ch.id = i.piece_id
                                 and (bc.held_at_cycle is null or bc.held_at_cycle > coalesce((select c.cycle_no from cycles c where c.id = ch.origin_cycle_id), 0)))
                   ) order by i.piece_no) from laser_job_inputs i where i.job_id = j.id)
      ) order by j.issued_at)
      from laser_jobs j where j.status in ('issued','partly_received') and j.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'operators', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from people p
                  where p.active and p.deleted_at is null and p.role in ('laser','supervisor','admin','operator')
                    and (p.home_site_id = (current_device()).site_id or p.role = 'admin')), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from parties where kind = 'laser_party' and active), '[]'::jsonb),
    'chocolates', coalesce((select jsonb_agg(jsonb_build_array(ch.id, ch.chocolate_no, ch.barcode, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height,
                    coalesce((select is_final from cycles where id = ch.origin_cycle_id), false), (select batch_no from batches where id = ch.batch_id), ch.short_code,
                    (select end_at from cycles where id = ch.origin_cycle_id), (select m.code from cycles c join machines m on m.id = c.machine_id where c.id = ch.origin_cycle_id),
                    (select b.box_no from storage_boxes b where b.id = ch.box_id),
                    chocolate_laser_pending(ch.id),
                    (select coalesce(c.run_no, c.kodllin_job_no) from cycles c where c.id = ch.origin_cycle_id)))
                  from chocolates ch where ch.status = 'available' and ch.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name) from stock_locations l
                  where l.site_id = (current_device()).site_id), '[]'::jsonb),
    'alert_hours', coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'length', length, 'width', width, 'min', thickness_min, 'max', thickness_max) order by label)
                  from size_bands where active), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb))
$function$;

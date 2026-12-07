-- After a laser facing / rework of the chocolate (owner 07-12-2026, replay PE02 C7 / C5, PE28 CY-3): every piece starts the next cycle at the
-- FACED height ("same height facing"), not at the last cycle's final heights. Before this the start screen pre-filled the old finals,
-- so net height and growth rate were wrong (PE02 C7: 0.91 instead of 8.38 µm/h). Order: polish after the cycle → laser per-piece height
-- (separate / block) → faced chocolate height → last final height.
create or replace function batch_now_heights(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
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
$$;

-- 0151 (23-12-2026): floor_snapshot spent about half its time in batch_now_heights(): four look-ups for every piece, and the continuation
-- read twice per piece. Same rules and same answer, worked out once per batch. No data changes. Safe to run twice.
create index if not exists laser_jobs_batch on public.laser_jobs(batch_id) where batch_id is not null;
create index if not exists laser_job_outputs_input on public.laser_job_outputs(input_id);

create or replace function public.batch_now_heights(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k batch_continuations; lc cycles; faced numeric;
begin
  k := batch_continuation(p_batch);
  if k.id is not null then
    return (select jsonb_object_agg(bc.cell_no::text, jnum(k.heights, bc.cell_no::text)) from batch_cells bc
             where bc.batch_id = p_batch and bc.held_at_cycle is null and jnum(k.heights, bc.cell_no::text) > 0);
  end if;
  select * into lc from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1;
  if lc.id is null then return null; end if;
  select e.height into faced from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at and e.height > 0
   order by e.at desc limit 1;
  -- newest first: after polish, after laser separation (the piece itself, then the chocolate's piece), faced chocolate, final height of the cycle
  return (
    select jsonb_object_agg(x.cell_no::text, x.h) from (
      select bc.cell_no, coalesce(pol.h, same.h, cut.h, faced, ch.final_height) h
        from batch_cells bc
        left join (select distinct on (pp.cell_id) pp.cell_id, pp.height_after h
                     from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id join batch_cells b2 on b2.id = pp.cell_id
                    where b2.batch_id = p_batch and pj.status = 'received' and (pj.after_cycle = lc.cycle_no or pj.issued_at >= lc.end_at) and pp.height_after is not null
                    order by pp.cell_id, pj.received_at desc) pol on pol.cell_id = bc.id
        left join (select distinct on (o.piece_id) o.piece_id, o.height h
                     from laser_jobs j join laser_job_inputs i on i.job_id = j.id join laser_job_outputs o on o.input_id = i.id
                    where j.batch_id = p_batch and o.role = 'same_piece' and j.issued_at >= lc.end_at and o.height is not null
                    order by o.piece_id, o.created_at desc) same on same.piece_id = bc.block_id
        left join (select distinct on (o.cell_no) o.cell_no, o.height h
                     from laser_job_inputs i join laser_job_outputs o on o.input_id = i.id
                    where i.piece_id = lc.output_chocolate_id and o.role = 'cell_piece' and o.height is not null
                    order by o.cell_no, o.created_at desc) cut on cut.cell_no = bc.cell_no
        left join cycle_cell_heights ch on ch.cycle_id = lc.id and ch.cell_id = bc.id
       where bc.batch_id = p_batch and bc.held_at_cycle is null) x where x.h is not null);
end $$;

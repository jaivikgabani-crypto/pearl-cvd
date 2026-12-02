-- Owner 02-12-2026 (photo of the "Result Data" sheet + final-height drawing): the result of a batch, laid out like the paper —
-- one column per run (Main run, Re growth 1, 2 …), worked out from what the app already stores (also for Kodllin history).
create or replace function batch_result(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b batches; q text := trim(p_q); v_code text;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  v_code := case when upper(q) ~ '^C\d+$' then 'CH_' || substr(q, 2) else q end;
  select * into b from batches where (batch_no = q or batch_no ilike q) and site_id in (select visible_site_ids()) and deleted_at is null limit 1;
  if b.id is null then   -- a chocolate (CH_527 / C527 / barcode) → its batch
    select bt.* into b from chocolates ch join batches bt on bt.id = ch.batch_id
    where (ch.chocolate_no = v_code or ch.barcode = q or ch.short_code = upper(q)) and ch.site_id in (select visible_site_ids()) limit 1;
  end if;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_no', b.batch_no, 'machine', (select m.code from machines m where m.id = b.machine_id), 'status', b.status,
    'seed_make', b.seed_make, 'separation', b.separation, 'treatment_time', b.treatment_time, 'recipe', (select name from recipes where id = b.recipe_id),
    'seed_size', b.seed_size, 'total_pieces', coalesce(b.total_pieces, (select count(*) from batch_cells where batch_id = b.id)),
    'moly_stacking_text', b.moly_stacking_text,
    'moly_dia', (select string_agg(distinct trim(to_char(mt.diameter, 'FM999D##'), '.'), '/') from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'moly_height', (select string_agg(trim(to_char(mt.thickness, 'FM999D##'), '.'), '+' order by bm.position) || coalesce('=' || nullif(trim(to_char(sum(mt.thickness), 'FM999D##'), '.'), ''), '')
                    from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'cells', coalesce((select jsonb_agg(jsonb_build_object('id', bc.id, 'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col) order by bc.cell_no) from batch_cells bc where bc.batch_id = b.id), '[]'::jsonb),
    'cycles', coalesce((select jsonb_agg(jsonb_build_object(
        'cycle_id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'status', c.status, 'start_at', c.start_at, 'started_by', c.started_by_name, 'microscope_by', c.microscope_by_name,
        'end_at', c.end_at, 'ended_by', c.ended_by_name, 'end_reason', (select name from closure_reasons where id = c.end_reason_id), 'remark', coalesce(c.end_remark, c.start_remark),
        -- weight going in: the seeds/blocks (main run), else the chocolate after laser facing, else the previous run's chocolate
        'initial_wt', case when c.cycle_no = 1 or c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = b.id)
                      else coalesce((select e.weight from piece_events e where e.piece_id = c.input_chocolate_id and e.event_type = 'faced' and e.weight > 0 and e.at <= c.start_at order by e.at desc limit 1),
                                    (select ch.weight from cycles pc join chocolates ch on ch.id = pc.output_chocolate_id where pc.batch_id = b.id and pc.cycle_no = c.cycle_no - 1),
                                    (select weight from chocolates where id = c.input_chocolate_id)) end,
        'final_wt', (select weight from chocolates where id = c.output_chocolate_id), 'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id),
        'avg_initial_hg', (select round(avg(start_height), 2) from cycle_cell_heights where cycle_id = c.id and start_height is not null),
        'avg_final_hg', (select round(avg(final_height), 2) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'avg_growth_hg', c.net_height, 'run_hours', c.run_hours, 'growth_rate', c.avg_growth_rate, 'max_rate', c.max_growth_rate, 'min_rate', c.min_growth_rate, 'mkb', c.mkb_pct,
        'run_pcs', (select count(*) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'post_leak_rate', c.post_leak_rate,
        'hold_pcs', (select count(*) from batch_cells where batch_id = b.id and held_at_cycle = c.cycle_no),
        'add_pcs', (select count(*) from batch_cells where batch_id = b.id and added_at_cycle = c.cycle_no and c.cycle_no > 1),
        'heights', coalesce((select jsonb_object_agg(h.cell_id, jsonb_build_array(h.start_height, h.final_height)) from cycle_cell_heights h where h.cycle_id = c.id), '{}'::jsonb)
      ) order by c.cycle_no) from cycles c where c.batch_id = b.id and c.deleted_at is null), '[]'::jsonb));
end $$;
revoke all on function batch_result(text) from public, anon;
grant execute on function batch_result(text) to authenticated;

-- Owner 02-12-2026: "no option to see growing batches and batch history inside machines".
-- Batch history of one machine, newest first (also Kodllin history); each batch opens its Result sheet.
create or replace function machine_history(p_code text, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('machines.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((select jsonb_agg(x order by x->>'loaded_at' desc nulls last) from (
    select jsonb_build_object('batch_no', b.batch_no, 'status', b.status, 'loaded_at', coalesce(b.loaded_at, (select min(start_at) from cycles where batch_id = b.id)),
      'pcs', coalesce(b.total_pieces, (select count(*) from batch_cells where batch_id = b.id)),
      'cycles', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
      'running', exists (select 1 from cycles where batch_id = b.id and status = 'running'),
      'first_start', (select min(start_at) from cycles where batch_id = b.id), 'last_end', (select max(end_at) from cycles where batch_id = b.id),
      'run_no', (select coalesce(run_no, kodllin_job_no) from cycles where batch_id = b.id order by cycle_no limit 1),
      'hours', (select round(sum(run_hours), 1) from cycles where batch_id = b.id),
      'avg_rate', (select round(avg(avg_growth_rate), 2) from cycles where batch_id = b.id and avg_growth_rate is not null),
      'last', (select jsonb_build_object('cycle_no', c.cycle_no, 'reason', (select name from closure_reasons where id = c.end_reason_id), 'is_final', c.is_final,
                 'chocolate', (select chocolate_no from chocolates where id = c.output_chocolate_id), 'weight', (select weight from chocolates where id = c.output_chocolate_id))
               from cycles c where c.batch_id = b.id and c.status = 'completed' order by c.cycle_no desc limit 1)) x
    from batches b join machines m on m.id = b.machine_id
    where m.code = p_code and b.site_id in (select visible_site_ids()) and b.deleted_at is null and b.status <> 'cancelled'
    order by coalesce(b.loaded_at, b.created_at) desc limit greatest(1, least(p_limit, 500))) t), '[]'::jsonb);
end $$;
revoke all on function machine_history(text, int) from public, anon;
grant execute on function machine_history(text, int) to authenticated;

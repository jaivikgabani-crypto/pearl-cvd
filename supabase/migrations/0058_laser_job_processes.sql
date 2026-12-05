-- Pearl CVD · laser receive (owner 05-12-2026): "if pcs are separated why are they not received as blocks?" The job's ticked
-- processes (Separate, Side DLC, …) now come with each pending job in laser_snapshot, so Receive opens the per-piece (block)
-- entry straight away when Separate was ticked. Adds one key; backward compatible.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.laser_snapshot()'::regprocedure);
  if d not like '%''processes'', to_jsonb(j.processes)%' then
    d := replace(d, '''id'', j.id, ''job_no'', j.job_no, ''operation'', j.operation,', '''id'', j.id, ''job_no'', j.job_no, ''operation'', j.operation, ''processes'', to_jsonb(j.processes),');
    if d not like '%''processes'', to_jsonb(j.processes)%' then raise exception 'laser_snapshot: pending job anchor not found'; end if;
    execute d;
  end if;
end $$;

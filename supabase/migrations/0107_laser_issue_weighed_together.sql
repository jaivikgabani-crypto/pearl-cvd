-- Laser jobs for the loose pieces of a separate-pieces cycle (weighed only together at end cycle) recorded 0 ct issued,
-- so the job and the loss report had no input weight (test pass 11-12-2026, issue #29). The job now records the pieces' share
-- of that cycle's weight, and the job totals use it for the lines with no weight of their own. Lines keep issue_weight null:
-- each piece's own weight is unknown, so there is no per-piece "cannot grow" check.

CREATE OR REPLACE FUNCTION public.laser_issue(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bid uuid := nullif(p->>'batch_id', '')::uuid; it jsonb; r jsonb; fin uuid[] := '{}'; ow numeric; nall int; nnull int;
        replay boolean := exists (select 1 from laser_jobs where id = (p->>'job_id')::uuid);
begin
  if bid is not null then
    if not exists (select 1 from batches where id = bid and deleted_at is null) then raise exception 'UNKNOWN_BATCH'; end if;
    perform 1 from batches where id = bid for update;
    if exists (select 1 from cycles where batch_id = bid and status = 'running') then raise exception 'BATCH_IS_GROWING (end the cycle first)'; end if;
    if exists (select 1 from polish_jobs where batch_id = bid and status = 'issued') then raise exception 'BATCH_AT_POLISH (receive it from polish first)'; end if;
    perform set_config('app.importing', 'on', true);
    for it in select value from jsonb_array_elements(coalesce(p->'pieces', '[]'::jsonb)) loop
      if it->>'piece_type' <> 'block' or not exists (select 1 from batch_cells where batch_id = bid and block_id = (it->>'piece_id')::uuid and held_at_cycle is null) then
        perform set_config('app.importing', 'off', true); raise exception 'NOT_A_PIECE_OF_THIS_BATCH %', it->>'piece_no'; end if;
      update blocks set status = 'available' where id = (it->>'piece_id')::uuid and status = 'in_batch';
    end loop;
    perform set_config('app.importing', 'off', true);
  elsif not exists (select 1 from laser_jobs where id = (p->>'job_id')::uuid) then
    -- finished blocks: let the issue take them (they are marked on the job lines below)
    select coalesce(array_agg(b.id), '{}') into fin from blocks b
     where b.status = 'finished' and b.id in (select (x->>'piece_id')::uuid from jsonb_array_elements(coalesce(p->'pieces', '[]'::jsonb)) x where x->>'piece_type' = 'block');
    if cardinality(fin) > 0 then
      perform set_config('app.importing', 'on', true);
      update blocks set status = 'available' where id = any(fin);
      perform set_config('app.importing', 'off', true);
    end if;
  end if;
  r := laser_issue_core(p, p_at);
  -- loose pieces of a separate-pieces cycle have no weight of their own (weighed together at end cycle): the job's issued weight
  -- is their share of that cycle's weight, so the loss report has an input (owner 11-12-2026). Each line keeps issue_weight null.
  if bid is not null and not replay then
    select lc.output_weight into ow from cycles lc
     where lc.batch_id = bid and lc.status = 'completed' and lc.output_type = 'pieces' order by lc.cycle_no desc limit 1;
    select count(*) into nall from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = bid and bc.held_at_cycle is null and k.weight is null;
    select count(*) into nnull from laser_job_inputs where job_id = (p->>'job_id')::uuid and piece_type = 'block' and issue_weight is null;
    if ow > 0 and nall > 0 and nnull > 0 then
      update laser_jobs set input_weight = coalesce(input_weight, 0) + round(ow * least(nnull, nall) / nall, 4) where id = (p->>'job_id')::uuid;
    end if;
  end if;
  update laser_jobs set processes = coalesce(array(select jsonb_array_elements_text(p->'processes')), processes),
         taken_by = coalesce(nullif(p->>'taken_by', '')::uuid, taken_by), batch_id = coalesce(bid, batch_id)
   where id = (p->>'job_id')::uuid and (p ? 'processes' or p ? 'taken_by' or bid is not null);
  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished = true where job_id = (p->>'job_id')::uuid and piece_type = 'block' and piece_id = any(fin);
  end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.laser_job_totals(p_job uuid, p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j laser_jobs; pend int; inw numeric; outw numeric; n int; nrec int; nall int; known numeric;
begin
  select * into j from laser_jobs where id = p_job;
  select count(*) filter (where status = 'pending'), sum(issue_weight) filter (where status = 'received'), count(*) filter (where status = 'received')
    into pend, inw, n from laser_job_inputs where job_id = p_job;
  -- lines with no issued weight (separate pieces weighed together): each takes an equal share of the rest of the job's issued weight
  select count(*) filter (where issue_weight is null and status = 'received'), count(*) filter (where issue_weight is null), coalesce(sum(issue_weight), 0)
    into nrec, nall, known from laser_job_inputs where job_id = p_job;
  if nrec > 0 and coalesce(j.input_weight, 0) > known then inw := coalesce(inw, 0) + round((j.input_weight - known) * nrec / nall, 4); end if;
  select sum(weight) into outw from laser_job_outputs where job_id = p_job;
  update laser_jobs set output_weight = outw, loss_weight = inw - coalesce(outw, 0),
         loss_pct = case when inw > 0 then round((inw - coalesce(outw, 0)) * 100 / inw, 2) end,
         status = case when pend = 0 then 'received' else 'partly_received' end,
         received_at = case when pend = 0 then p_at else received_at end,
         gate_in_at = case when pend = 0 and issued_to_party is not null then coalesce(gate_in_at, p_at) else gate_in_at end,
         charge = case when issued_to_party is not null and rate is not null then
                    case rate_basis when 'per_piece' then round(rate * n, 2) else round(rate * coalesce(inw, 0), 2) end end
   where id = p_job;
end $function$;

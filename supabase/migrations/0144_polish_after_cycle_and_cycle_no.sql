-- Backlog cycle numbers (owner 21-12-2026). P1084 (PE23 MAY02-26) has one cycle row, cycle_no corrected to 5 (cycles 1-4 in backlog).
-- 1. Its polish job PJ/0008 still had after_cycle = 1 from before that correction, so batch_now_heights() and batch_route() skipped the
--    polish heights (fell back to 1.00 mm / "from last cycle"). Re-point any such orphan to the last completed cycle that ended before it was issued.
-- 2. batch_now_heights / batch_route: a polish job counts for the last cycle when after_cycle matches OR it was issued after that cycle ended.
-- 3. floor_cycle_start_core: the next cycle no. is greatest(max(cycle_no), count(*)) + 1 of the completed cycles (was max + 1).
-- Re-runnable: guarded update + create or replace.

update polish_jobs pj
   set after_cycle = (select max(c.cycle_no) from cycles c where c.batch_id = pj.batch_id and c.status = 'completed' and c.end_at <= pj.issued_at)
 where pj.batch_id is not null and pj.status <> 'cancelled'
   and not exists (select 1 from cycles c where c.batch_id = pj.batch_id and c.status = 'completed' and c.cycle_no = pj.after_cycle)
   and exists (select 1 from cycles c where c.batch_id = pj.batch_id and c.status = 'completed' and c.end_at <= pj.issued_at);

CREATE OR REPLACE FUNCTION public.batch_now_heights(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (batch_continuation(p_batch)).id is not null then
    return (select jsonb_object_agg(bc.cell_no::text, jnum((batch_continuation(p_batch)).heights, bc.cell_no::text)) from batch_cells bc
             where bc.batch_id = p_batch and bc.held_at_cycle is null and jnum((batch_continuation(p_batch)).heights, bc.cell_no::text) > 0);
  end if;
  return (
select jsonb_object_agg(x.cell_no::text, x.h) from (
    select bc.cell_no, coalesce(
      (select pp.height_after from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id
        where pp.cell_id = bc.id and pj.status = 'received' and (pj.after_cycle = lc.cycle_no or pj.issued_at >= lc.end_at) and pp.height_after is not null order by pj.received_at desc limit 1),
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
          from polish_jobs pj where pj.batch_id = p_batch and (pj.after_cycle = lc.cycle_no or pj.issued_at >= lc.end_at) and pj.status <> 'cancelled') z), '[]'::jsonb)) end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.floor_cycle_start_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare st machine_state; m machines; b batches; cid uuid := (p->>'cycle_id')::uuid; cno int; prev cycles;
        itype text; ichoc uuid; faced_h numeric; v_start timestamptz := (p->>'start_at')::timestamptz; late text := nullif(p->>'late_start_reason',''); now_h jsonb;
begin
  if exists (select 1 from cycles where id = cid) then return (select jsonb_build_object('cycle_id', id, 'cycle_no', cycle_no) from cycles where id = cid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  select * into b from batches where id = coalesce(nullif(p->>'batch_id','')::uuid, st.batch_id) and deleted_at is null for update;
  if b.id is null then raise exception 'PICK_A_BATCH'; end if;
  if b.site_id <> m.site_id then raise exception 'BATCH_ON_OTHER_SITE'; end if;
  if b.status not in ('loaded','growing') then raise exception 'BATCH_NOT_WAITING (is %)', b.status; end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running') then
    raise exception 'BATCH_ALREADY_RUNNING (on %)', (select mm.code from cycles cc join machines mm on mm.id = cc.machine_id where cc.batch_id = b.id and cc.status = 'running' limit 1);
  end if;
  if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued') then raise exception 'BATCH_AT_POLISH (receive it from polish first)'; end if;
  if st.state not in ('loaded','available') then raise exception 'START_NEEDS_A_CLEANED_MACHINE (machine is %)', st.state; end if;
  if st.state = 'loaded' and st.batch_id is distinct from b.id then raise exception 'MACHINE_HAS_ANOTHER_BATCH_LOADED'; end if;
  -- the 8-step cleaning checklist must be completed since the last cycle ended
  if st.checklist_run_id is null or not exists (select 1 from checklist_runs where id = st.checklist_run_id and status = 'completed') then
    raise exception 'CLEANING_CHECKLIST_NOT_COMPLETED';
  end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'PLOTTING_PHOTO_REQUIRED'; end if;
  if v_start > p_at + interval '5 minutes' then raise exception 'START_TIME_IN_THE_FUTURE'; end if;
  if p_at - v_start > interval '15 minutes' and late is null then late := 'Entered late'; end if;

  select * into prev from cycles where batch_id = b.id and status = 'completed' order by cycle_no desc limit 1;
  -- backlog batches can have fewer rows than their cycle no. (P1084: one row, cycle 5 → next is 6) (owner 21-12-2026)
  select greatest(coalesce(max(cycle_no), 0), count(*)) + 1 into cno from cycles where batch_id = b.id and status = 'completed';
  if prev.id is null then itype := 'batch';
  else
    if prev.is_final then raise exception 'BATCH_ALREADY_FINAL'; end if;
    if v_start < prev.end_at then raise exception 'START_BEFORE_LAST_CYCLE_ENDED (cycle % ended %)', prev.cycle_no, prev.end_at; end if;
    if prev.output_type = 'pieces' or prev.output_chocolate_id is null then
      itype := 'batch';   -- last cycle gave separate pieces (not joined): the same pieces go back in
    else
    itype := 'chocolate'; ichoc := prev.output_chocolate_id;
    if (select status from chocolates where id = ichoc) <> 'available' then
      raise exception 'CHOCOLATE_NOT_AVAILABLE (is %; receive it from the laser first)', (select status from chocolates where id = ichoc);
    end if;
    faced_h := (select ch.height from chocolates ch where ch.id = ichoc
                 and exists (select 1 from piece_events e where e.piece_id = ichoc and e.event_type = 'faced' and e.at >= prev.end_at));
    update chocolates set status = 'in_machine' where id = ichoc;
    end if;
  end if;

  -- first start: the batch takes this machine's code (P00337 → PE20/P00337) and keeps it when it moves
  update batches set machine_id = m.id, status = 'growing' where id = b.id;
  -- a batch that waited on another machine (old flow) is no longer that machine's batch
  update machine_state set batch_id = null where batch_id = b.id and machine_id <> m.id and state in ('prep_needed','cleaning','available');

  now_h := coalesce(batch_now_heights(b.id), '{}'::jsonb);   -- before this cycle exists
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id,
                     start_at, start_entered_at, late_start_reason, start_remark, started_by)
  values (cid, b.id, m.id, m.site_id, cno, nullif(p->>'run_no',''), itype, ichoc, v_start, p_at, late, nullif(p->>'remark',''), current_person_id());

  -- start heights from the database only (owner 16-12-2026; p->'start_heights' is ignored): faced chocolate height,
  -- else the height after laser separation / polish, else the previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce(faced_h,
                  (now_h->>bc.cell_no::text)::numeric,
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late, 'batch_no', (select batch_no from batches where id = b.id));
end $function$;

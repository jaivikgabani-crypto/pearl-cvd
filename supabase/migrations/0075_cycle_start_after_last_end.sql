-- Start time check (owner 08-12-2026, Doc66 test finding): a cycle could be started at a time BEFORE the batch's last cycle ended
-- (PE19 C2 of Doc66 went onto the older batch on PE19, dated July, while that batch's cycle 4 ended in November). Refused now:
-- START_BEFORE_LAST_CYCLE_ENDED. Only adds this check; the rest is unchanged.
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
  cno := coalesce(prev.cycle_no, 0) + 1;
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

  -- start heights: given per cell (e.g. after facing), else previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce((select jnum(h, 'start') from jsonb_array_elements(coalesce(p->'start_heights','[]'::jsonb)) h where (h->>'cell_no')::int = bc.cell_no limit 1),
                  faced_h,
                  (now_h->>bc.cell_no::text)::numeric,   -- after laser separation / polish
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late, 'batch_no', (select batch_no from batches where id = b.id));
end $function$;
revoke all on function floor_cycle_start_core(jsonb, timestamptz) from public, anon, authenticated;

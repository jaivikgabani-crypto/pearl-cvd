-- Owner (03-12-2026): batches are managed in their own area and can move between machines.
--   • A batch is made (pieces, layout, moly) in the Batches area, without a machine: temporary number P00337.
--   • At Start cycle on a cleaned machine, the operator picks the batch. On its first start it becomes <machine>/P00337 and keeps that number.
--   • A machine runs one batch at a time. When a cycle ends the chocolate leaves the machine (e.g. to the laser), the machine is freed
--     for cleaning, and the batch waits for its next cycle on any machine.
-- Backward compatible: phones still on the old app (batch loaded on the machine, regrowth on the same machine) keep working.

alter table batches alter column machine_id drop not null;   -- null = made in Batches, not started yet

-- ───────── make / load a batch: machine_id is now optional ─────────
create or replace function floor_batch_load_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; bid uuid := (p->>'batch_id')::uuid; c jsonb; n int; i int := 0;
        ss int := (p->>'seed_size')::int; hs int := (p->>'holder_size')::int; g int; cx numeric; cy numeric;
        sd seeds; bl blocks; tw numeric := 0; bno text; mid uuid; v_site uuid; on_machine boolean := nullif(p->>'machine_id', '') is not null;
begin
  if exists (select 1 from batches where id = bid) then
    return (select jsonb_build_object('batch_id', id, 'batch_no', batch_no) from batches where id = bid);
  end if;
  if on_machine then   -- old app: loaded straight onto a cleaned machine
    st := floor_machine((p->>'machine_id')::uuid);
    select * into m from machines where id = st.machine_id; v_site := m.site_id;
    if st.state <> 'available' then raise exception 'LOAD_NEEDS_AVAILABLE (machine is %; finish the cleaning checklist first)', st.state; end if;
    if st.batch_id is not null and exists (select 1 from batches where id = st.batch_id and status in ('loaded','growing')) then
      raise exception 'MACHINE_ALREADY_HAS_A_BATCH';
    end if;
  else
    v_site := (current_device()).site_id;
    if v_site is null or v_site not in (select visible_site_ids()) then raise exception 'NO_SITE_FOR_THIS_DEVICE'; end if;
  end if;
  if ss is null or hs is null or ss < 1 or hs > 200 or ss >= hs then raise exception 'SEED_SIZE_MUST_BE_LESS_THAN_HOLDER_SIZE (1-200)'; end if;
  n := jsonb_array_length(coalesce(p->'cells', '[]'::jsonb));
  if n = 0 then raise exception 'BATCH_HAS_NO_PIECES'; end if;
  g := hs / ss;

  bno := case when on_machine then m.code || '/' else '' end || 'P' || lpad(next_number('batch_no')::text, 5, '0');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, deposition_area_pct, layout_diagonal_mm,
                      no_of_moly, moly_stacking_text, seed_size, holder_size, notes, loaded_at)
  values (bid, bno, m.id, v_site, nullif(p->>'recipe_id','')::uuid, 'batch', jnum(p,'deposition_area_pct'), jnum(p,'layout_diagonal_mm'),
          jsonb_array_length(coalesce(p->'moly_ids','[]'::jsonb)), nullif(p->>'moly_stacking_text',''), ss, hs, nullif(p->>'notes',''), p_at);

  for c in select value from jsonb_array_elements(p->'cells') order by (value->>'cell_no')::int loop
    i := i + 1;
    if (c->>'cell_no')::int <> i then raise exception 'CELLS_MUST_BE_NUMBERED_1_TO_N_WITHOUT_GAPS (expected %)', i; end if;
    if (c->>'row')::int not between 1 and g or (c->>'col')::int not between 1 and g then raise exception 'CELL_OUTSIDE_GRID (cell %)', i; end if;
    cx := ((c->>'col')::int - 0.5) * ss - hs / 2.0; cy := ((c->>'row')::int - 0.5) * ss - hs / 2.0;
    if sqrt(cx * cx + cy * cy) > hs / 2.0 then raise exception 'CELL_OUTSIDE_HOLDER_CIRCLE (cell %)', i; end if;
    if c->>'piece_type' = 'seed' then
      select * into sd from seeds where id = (c->>'piece_id')::uuid for update;
      if sd.id is null then raise exception 'UNKNOWN_SEED (cell %)', i; end if;
      if sd.site_id <> v_site then raise exception 'SEED_ON_OTHER_SITE %', sd.seed_no; end if;
      if sd.status <> 'available' then raise exception 'SEED_NOT_AVAILABLE % (is %)', sd.seed_no, sd.status; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height);
      update seeds set status = 'in_batch' where id = sd.id;
      tw := tw + coalesce(sd.weight, 0);
    else
      select * into bl from blocks where id = (c->>'piece_id')::uuid for update;
      if bl.id is null then raise exception 'UNKNOWN_BLOCK (cell %)', i; end if;
      if bl.site_id <> v_site then raise exception 'BLOCK_ON_OTHER_SITE %', bl.block_no; end if;
      if bl.status <> 'available' then raise exception 'BLOCK_NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height);
      update blocks set status = 'in_batch' where id = bl.id;
      tw := tw + coalesce(bl.weight, 0);
    end if;
  end loop;

  i := 0;
  for mid in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'moly_ids','[]'::jsonb)) loop
    i := i + 1;
    if not exists (select 1 from molies where id = mid and site_id = v_site and status = 'available') then raise exception 'MOLY_NOT_AVAILABLE'; end if;
    insert into batch_molies(batch_id, moly_id, position) values (bid, mid, i);
    update molies set status = 'in_use' where id = mid;
  end loop;

  update batches set total_pieces = n, total_weight = tw where id = bid;
  if on_machine then perform floor_set_state(m.id, 'loaded', p_at, bid, null, st.checklist_run_id); end if;
  return jsonb_build_object('batch_id', bid, 'batch_no', bno);
end $$;

-- ───────── start: any waiting batch of the site, on a cleaned machine ─────────
create or replace function floor_cycle_start_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; b batches; cid uuid := (p->>'cycle_id')::uuid; cno int; prev cycles;
        itype text; ichoc uuid; faced_h numeric; v_start timestamptz := (p->>'start_at')::timestamptz; late text := nullif(p->>'late_start_reason','');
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
    itype := 'chocolate'; ichoc := prev.output_chocolate_id;
    if (select status from chocolates where id = ichoc) <> 'available' then
      raise exception 'CHOCOLATE_NOT_AVAILABLE (is %; receive it from the laser first)', (select status from chocolates where id = ichoc);
    end if;
    faced_h := (select ch.height from chocolates ch where ch.id = ichoc
                 and exists (select 1 from piece_events e where e.piece_id = ichoc and e.event_type = 'faced' and e.at >= prev.end_at));
    update chocolates set status = 'in_machine' where id = ichoc;
  end if;

  -- first start: the batch takes this machine's code (P00337 → PE20/P00337) and keeps it when it moves
  update batches set batch_no = case when position('/' in coalesce(batch_no, '')) = 0 then m.code || '/' || batch_no else batch_no end,
                     machine_id = m.id, status = 'growing' where id = b.id;
  -- a batch that waited on another machine (old flow) is no longer that machine's batch
  update machine_state set batch_id = null where batch_id = b.id and machine_id <> m.id and state in ('prep_needed','cleaning','available');

  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id,
                     start_at, start_entered_at, late_start_reason, start_remark, started_by)
  values (cid, b.id, m.id, m.site_id, cno, nullif(p->>'run_no',''), itype, ichoc, v_start, p_at, late, nullif(p->>'remark',''), current_person_id());

  -- start heights: given per cell (e.g. after facing), else previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce((select jnum(h, 'start') from jsonb_array_elements(coalesce(p->'start_heights','[]'::jsonb)) h where (h->>'cell_no')::int = bc.cell_no limit 1),
                  faced_h,
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late, 'batch_no', (select batch_no from batches where id = b.id));
end $$;

-- ───────── end: the new app frees the machine (the batch waits in Batches) ─────────
create or replace function floor_cycle_end(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_cycle_end_core(p, p_at); cid uuid := (p->>'cycle_id')::uuid;
begin
  if jnum(p, 'post_leak_rate') is not null then update cycles set post_leak_rate = jnum(p, 'post_leak_rate') where id = cid; end if;
  if coalesce((p->>'free_machine')::boolean, false) then
    update machine_state set batch_id = null where machine_id = (select machine_id from cycles where id = cid) and state = 'prep_needed';
  end if;
  return r;
end $$;

-- ───────── board: one batch as JSON (used for machines and for the Batches area) ─────────
create or replace function floor_batch_json(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
$$;
revoke all on function floor_batch_json(uuid) from public, anon, authenticated;

create or replace function floor_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', floor_batch_json(s.batch_id),
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', c.run_no, 'start_at', c.start_at, 'input_type', c.input_type,
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', case when c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = c.batch_id)
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end)
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', (select count(*) from cycles c where c.machine_id = m.id
                              and date_trunc('month', c.start_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata')),
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id in (select visible_site_ids())), '[]'::jsonb),
    -- batches not growing right now: new ones (never started) and ones waiting for their next cycle
    'batches', coalesce((select jsonb_agg(floor_batch_json(b.id) || jsonb_build_object('held_by', (select mm.code from machine_state ms join machines mm on mm.id = ms.machine_id where ms.batch_id = b.id limit 1))
                  order by b.loaded_at desc)
                from batches b where b.status in ('loaded','growing') and b.deleted_at is null and b.site_id in (select visible_site_ids())
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')), '[]'::jsonb),
    'recipes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from recipes where deleted_at is null), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code,
                  'uses', (select count(*) from cycles c where c.end_reason_id = r.id and c.end_at > now() - interval '60 days')) order by r.name)
                from closure_reasons r where r.active), '[]'::jsonb),
    'checklist_steps', coalesce((select jsonb_agg(jsonb_build_object('step_no', cs.step_no, 'title', cs.title) order by cs.step_no)
                from checklist_steps cs join checklist_templates t on t.id = cs.template_id
                where t.name = 'Machine Cleaning' and t.active and (t.site_id = (current_device()).site_id or t.site_id is null)), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb),
    'molies', coalesce((select jsonb_agg(jsonb_build_object('id', mo.id, 'moly_no', mo.moly_no, 'kind', t.kind, 'diameter', t.diameter,
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.status = 'available' and mo.site_id in (select visible_site_ids())), '[]'::jsonb)
  )
$$;

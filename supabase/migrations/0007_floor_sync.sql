-- Pearl CVD · Phase 2 · floor actions applied through sync_push (online or replayed from the offline outbox)
-- Every action re-checks the factory rules on the server. A rejected action becomes a 'conflict' (never dropped).

-- During sync, the acting person comes from the queued item's person session, not from the request header.
create or replace function current_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(current_setting('app.sync_person_id', true), '')::uuid,
    (select s.person_id
       from person_sessions s join people p on p.id = s.person_id
      where s.id = current_person_session_id()
        and s.device_id = (current_device()).id
        and s.ended_at is null and now() < s.expires_at
        and p.active and p.deleted_at is null))
$$;

-- ───────────────────────── helpers ─────────────────────────
create or replace function floor_set_state(p_machine uuid, p_to machine_state_t, p_at timestamptz,
  p_batch uuid default null, p_cycle uuid default null, p_checklist uuid default null, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare cur machine_state;
begin
  select * into cur from machine_state where machine_id = p_machine for update;
  update machine_state set state = p_to, batch_id = p_batch, cycle_id = p_cycle, checklist_run_id = p_checklist,
         down_reason = case when p_to = 'down' then p_reason end, since = p_at, updated_at = now()
   where machine_id = p_machine;
  insert into machine_state_log(machine_id, from_state, to_state, at, batch_id, cycle_id, reason, person_id, device_id)
  values (p_machine, cur.state, p_to, p_at, p_batch, p_cycle, p_reason, current_person_id(), (current_device()).id);
end $$;

-- Machine must belong to the calling device's site (or the admin's visible sites). Locks the state row.
create or replace function floor_machine(p_machine uuid) returns machine_state
language plpgsql security definer set search_path = public as $$
declare st machine_state;
begin
  if not exists (select 1 from machines m where m.id = p_machine and m.site_id in (select visible_site_ids())) then
    raise exception 'MACHINE_NOT_ON_THIS_SITE';
  end if;
  select * into st from machine_state where machine_id = p_machine for update;
  return st;
end $$;

create or replace function jnum(j jsonb, k text) returns numeric language sql immutable as $$
  select nullif(j->>k, '')::numeric $$;

-- ───────────────────────── checklist ─────────────────────────
create or replace function floor_checklist_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; tpl uuid; rid uuid := (p->>'run_id')::uuid;
begin
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  if st.state = 'cleaning' and st.checklist_run_id = rid then return jsonb_build_object('run_id', rid); end if;
  if st.state <> 'prep_needed' then raise exception 'CHECKLIST_NEEDS_PREP_NEEDED (machine is %)', st.state; end if;
  select id into tpl from checklist_templates where name = 'Machine Cleaning' and active and (site_id = m.site_id or site_id is null)
   order by site_id nulls last limit 1;
  if tpl is null then raise exception 'NO_CHECKLIST_TEMPLATE'; end if;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at) values (rid, m.id, m.site_id, tpl, p_at);
  perform floor_set_state(m.id, 'cleaning', p_at, st.batch_id, null, rid);
  return jsonb_build_object('run_id', rid);
end $$;

create or replace function floor_checklist_step(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r checklist_runs; stp checklist_steps; done_by uuid := (p->>'done_by')::uuid; total int; done int; st machine_state;
begin
  select * into r from checklist_runs where id = (p->>'run_id')::uuid for update;
  if r.id is null then raise exception 'CHECKLIST_RUN_NOT_FOUND'; end if;
  st := floor_machine(r.machine_id);
  if r.status <> 'in_progress' then raise exception 'CHECKLIST_NOT_IN_PROGRESS'; end if;
  select * into stp from checklist_steps where template_id = r.template_id and step_no = (p->>'step_no')::int;
  if stp.id is null then raise exception 'UNKNOWN_STEP'; end if;
  if not exists (select 1 from people where id = done_by and active) then raise exception 'UNKNOWN_PERSON'; end if;
  insert into checklist_run_steps(run_id, step_id, step_no, done_at, done_by, remark, pin_verified)
  values (r.id, stp.id, stp.step_no, p_at, done_by, nullif(p->>'remark', ''), coalesce((p->>'pin_verified')::boolean, true))
  on conflict (run_id, step_no) do nothing;
  select count(*) into total from checklist_steps where template_id = r.template_id;
  select count(*) into done from checklist_run_steps where run_id = r.id;
  if done >= total then
    update checklist_runs set status = 'completed', completed_at = p_at where id = r.id;
    perform floor_set_state(r.machine_id, 'available', p_at, st.batch_id, null, r.id);
  end if;
  return jsonb_build_object('done', done, 'total', total);
end $$;

-- ───────────────────────── load batch ─────────────────────────
create or replace function floor_batch_load(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; bid uuid := (p->>'batch_id')::uuid; c jsonb; n int; i int := 0;
        ss int := (p->>'seed_size')::int; hs int := (p->>'holder_size')::int; g int; cx numeric; cy numeric;
        sd seeds; bl blocks; tw numeric := 0; bno text; mid uuid;
begin
  if exists (select 1 from batches where id = bid) then
    return (select jsonb_build_object('batch_id', id, 'batch_no', batch_no) from batches where id = bid);
  end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  if st.state <> 'available' then raise exception 'LOAD_NEEDS_AVAILABLE (machine is %; finish the cleaning checklist first)', st.state; end if;
  if st.batch_id is not null and exists (select 1 from batches where id = st.batch_id and status in ('loaded','growing')) then
    raise exception 'MACHINE_ALREADY_HAS_A_BATCH';
  end if;
  if ss is null or hs is null or ss < 1 or hs > 200 or ss >= hs then raise exception 'SEED_SIZE_MUST_BE_LESS_THAN_HOLDER_SIZE (1-200)'; end if;
  n := jsonb_array_length(coalesce(p->'cells', '[]'::jsonb));
  if n = 0 then raise exception 'BATCH_HAS_NO_PIECES'; end if;
  g := hs / ss;

  bno := m.code || '/P' || lpad(next_number('batch_no')::text, 5, '0');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, deposition_area_pct, layout_diagonal_mm,
                      no_of_moly, moly_stacking_text, seed_size, holder_size, notes, loaded_at)
  values (bid, bno, m.id, m.site_id, nullif(p->>'recipe_id','')::uuid, 'batch', jnum(p,'deposition_area_pct'), jnum(p,'layout_diagonal_mm'),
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
      if sd.site_id <> m.site_id then raise exception 'SEED_ON_OTHER_SITE %', sd.seed_no; end if;
      if sd.status <> 'available' then raise exception 'SEED_NOT_AVAILABLE % (is %)', sd.seed_no, sd.status; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height);
      update seeds set status = 'in_batch' where id = sd.id;
      tw := tw + coalesce(sd.weight, 0);
    else
      select * into bl from blocks where id = (c->>'piece_id')::uuid for update;
      if bl.id is null then raise exception 'UNKNOWN_BLOCK (cell %)', i; end if;
      if bl.site_id <> m.site_id then raise exception 'BLOCK_ON_OTHER_SITE %', bl.block_no; end if;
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
    if not exists (select 1 from molies where id = mid and site_id = m.site_id and status = 'available') then
      raise exception 'MOLY_NOT_AVAILABLE';
    end if;
    insert into batch_molies(batch_id, moly_id, position) values (bid, mid, i);
    update molies set status = 'in_use' where id = mid;
  end loop;

  update batches set total_pieces = n, total_weight = tw where id = bid;
  perform floor_set_state(m.id, 'loaded', p_at, bid, null, st.checklist_run_id);
  return jsonb_build_object('batch_id', bid, 'batch_no', bno);
end $$;

-- ───────────────────────── photos helper ─────────────────────────
create or replace function floor_add_photos(p_photos jsonb, p_site uuid, p_entity_type text, p_entity uuid, p_kind text) returns int
language plpgsql security definer set search_path = public as $$
declare ph jsonb; n int := 0;
begin
  for ph in select value from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    insert into photos(id, site_id, storage_path, entity_type, entity_id, kind, taken_at)
    values ((ph->>'id')::uuid, p_site, ph->>'path', p_entity_type, p_entity, coalesce(ph->>'kind', p_kind), coalesce((ph->>'taken_at')::timestamptz, now()))
    on conflict (id) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ───────────────────────── start cycle ─────────────────────────
create or replace function floor_cycle_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; b batches; cid uuid := (p->>'cycle_id')::uuid; cno int; prev cycles;
        itype text; ichoc uuid; v_start timestamptz := (p->>'start_at')::timestamptz; late text := nullif(p->>'late_start_reason','');
begin
  if exists (select 1 from cycles where id = cid) then return (select jsonb_build_object('cycle_id', id, 'cycle_no', cycle_no) from cycles where id = cid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  select * into b from batches where id = coalesce(nullif(p->>'batch_id','')::uuid, st.batch_id);
  if b.id is null or b.machine_id <> m.id or b.status not in ('loaded','growing') then raise exception 'NO_ACTIVE_BATCH_ON_MACHINE'; end if;
  if st.state not in ('loaded','available') then raise exception 'START_NEEDS_LOADED_OR_AVAILABLE (machine is %)', st.state; end if;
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
    update chocolates set status = 'in_machine' where id = ichoc;
  end if;

  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id,
                     start_at, start_entered_at, late_start_reason, start_remark, started_by)
  values (cid, b.id, m.id, m.site_id, cno, nullif(p->>'run_no',''), itype, ichoc, v_start, p_at, late, nullif(p->>'remark',''), current_person_id());

  -- start heights: given per cell (e.g. after facing), else previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce((select jnum(h, 'start') from jsonb_array_elements(coalesce(p->'start_heights','[]'::jsonb)) h where (h->>'cell_no')::int = bc.cell_no limit 1),
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  update batches set status = 'growing' where id = b.id;
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late);
end $$;

-- ───────────────────────── readings ─────────────────────────
create or replace function floor_reading_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; rid uuid := (p->>'reading_id')::uuid;
begin
  if exists (select 1 from readings where id = rid) then return jsonb_build_object('reading_id', rid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, moly_h, moly_temp, m_torr, total_pcs, size, power, ref_power,
                       chamber, plenum, h2, ch4, o2, n2, ar, temp, remark, source)
  values (rid, m.id, m.site_id, case when st.state = 'operational' then st.cycle_id end,
          coalesce(nullif(p->>'record_type',''), 'hourly'), coalesce((p->>'taken_at')::timestamptz, p_at),
          jnum(p,'moly_h'), jnum(p,'moly_temp'), jnum(p,'m_torr'), jnum(p,'total_pcs')::int, jnum(p,'size'), jnum(p,'power'), jnum(p,'ref_power'),
          jnum(p,'chamber'), jnum(p,'plenum'), jnum(p,'h2'), jnum(p,'ch4'), jnum(p,'o2'), jnum(p,'n2'), jnum(p,'ar'), jnum(p,'temp'),
          nullif(p->>'remark',''), 'manual');
  return jsonb_build_object('reading_id', rid);
end $$;

-- ───────────────────────── end cycle ─────────────────────────
create or replace function floor_cycle_end(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles; st machine_state; b batches; v_end timestamptz := (p->>'end_at')::timestamptz; h jsonb;
        hours numeric; abh numeric; ag numeric; mx numeric; mn numeric; net numeric; mss numeric; went numeric; ch jsonb := p->'chocolate';
        choc_id uuid := gen_random_uuid(); cno bigint; final boolean := coalesce((p->>'is_final')::boolean, false);
        warn text[] := '{}';
begin
  select * into c from cycles where id = (p->>'cycle_id')::uuid for update;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status = 'completed' then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  st := floor_machine(c.machine_id);
  if st.state <> 'operational' or st.cycle_id <> c.id then raise exception 'CYCLE_NOT_RUNNING_ON_MACHINE'; end if;
  if v_end <= c.start_at then raise exception 'END_BEFORE_START'; end if;
  if v_end > p_at + interval '5 minutes' then raise exception 'END_TIME_IN_THE_FUTURE'; end if;
  if nullif(p->>'reason_id','') is null then raise exception 'END_REASON_REQUIRED'; end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'RESULT_PHOTO_REQUIRED'; end if;
  if ch is null or jnum(ch,'weight') is null then raise exception 'CHOCOLATE_WEIGHT_REQUIRED'; end if;
  select * into b from batches where id = c.batch_id;

  for h in select value from jsonb_array_elements(coalesce(p->'heights','[]'::jsonb)) loop
    update cycle_cell_heights cch set final_height = jnum(h,'final')
      from batch_cells bc where bc.id = cch.cell_id and cch.cycle_id = c.id and bc.cell_no = (h->>'cell_no')::int;
  end loop;
  select array_agg('cell ' || bc.cell_no) into warn from cycle_cell_heights cch join batch_cells bc on bc.id = cch.cell_id
   where cch.cycle_id = c.id and cch.final_height > 0 and cch.final_height < cch.start_height;

  -- metrics (same formulas as Kodllin; see src/lib/formulas.ts)
  hours := round((extract(epoch from v_end - c.start_at) / 3600)::numeric, 2);
  select avg(start_height), avg(final_height) filter (where final_height > 0), max(final_height) filter (where final_height > 0),
         min(final_height) filter (where final_height > 0)
    into abh, ag, mx, mn from cycle_cell_heights where cycle_id = c.id;
  net := coalesce(ag, 0) - coalesce(abh, 0);
  select max(start_width) into mss from batch_cells where batch_id = b.id;
  went := case when c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = b.id)
               else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end;

  cno := next_number('chocolate_no');
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height,
                         color_id, stress_id, total_pieces, status)
  values (choc_id, 'CH_' || cno, '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), c.site_id, b.id, c.id,
          jnum(ch,'weight'), jnum(ch,'weight'), jnum(ch,'length'), jnum(ch,'width'), jnum(ch,'height'),
          nullif(ch->>'color_id','')::uuid, nullif(ch->>'stress_id','')::uuid, b.total_pieces, 'available');
  if c.input_chocolate_id is not null then update chocolates set status = 'consumed' where id = c.input_chocolate_id; end if;

  update cycles set end_at = v_end, end_entered_at = p_at, end_reason_id = (p->>'reason_id')::uuid, end_remark = nullif(p->>'remark',''),
         ended_by = current_person_id(), output_chocolate_id = choc_id, is_final = final, status = 'completed',
         run_hours = hours, avg_batch_height = round(abh, 2), avg_growth = round(ag, 2), net_height = round(net, 2),
         avg_growth_rate = case when hours > 0 then round(net * 1000 / hours, 2) end,
         max_growth_rate = case when hours > 0 then round((mx - abh) * 1000 / hours, 2) end,
         min_growth_rate = case when hours > 0 then round((mn - abh) * 1000 / hours, 2) end,
         max_seed_size = round(mss, 2), mkb_pct = case when mss > 0 then round(net * 100 / mss, 2) end,
         weight_entering = went, net_weight = jnum(ch,'weight') - coalesce(went, 0)
   where id = c.id;
  perform floor_add_photos(p->'photos', c.site_id, 'cycle', c.id, 'result');

  if final then
    update batches set status = 'completed' where id = b.id;
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id);
    update seeds set status = 'consumed', grow_count = grow_count + 1 where id in (select seed_id from batch_cells where batch_id = b.id);
    update blocks set status = 'consumed', grow_count = grow_count + 1 where id in (select block_id from batch_cells where batch_id = b.id);
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, null, null, null);
  else
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, b.id, null, null);
  end if;
  return jsonb_build_object('cycle_id', c.id, 'chocolate_no', 'CH_' || cno, 'avg_growth_rate',
                            (select avg_growth_rate from cycles where id = c.id), 'warnings', to_jsonb(coalesce(warn, '{}')));
end $$;

-- ───────────────────────── machine down / up ─────────────────────────
create or replace function floor_machine_down(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state;
begin
  st := floor_machine((p->>'machine_id')::uuid);
  if st.state = 'operational' then raise exception 'END_THE_RUNNING_CYCLE_FIRST'; end if;
  if nullif(p->>'reason','') is null then raise exception 'DOWN_REASON_REQUIRED'; end if;
  perform floor_set_state(st.machine_id, 'down', p_at, st.batch_id, null, null, p->>'reason');
  return '{}'::jsonb;
end $$;

create or replace function floor_machine_up(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state;
begin
  st := floor_machine((p->>'machine_id')::uuid);
  if st.state <> 'down' then raise exception 'MACHINE_IS_NOT_DOWN'; end if;
  perform floor_set_state(st.machine_id, 'prep_needed', p_at, st.batch_id, null, null, 'back up');
  return '{}'::jsonb;
end $$;

-- ───────────────────────── sync_push v2 ─────────────────────────
create or replace function sync_push(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; it jsonb; prev sync_inbox; out jsonb := '[]'::jsonb; res jsonb; st text; err text; pid uuid; at timestamptz;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prev from sync_inbox where client_id = (it->>'client_id')::uuid;
    if prev.client_id is not null then
      out := out || jsonb_build_array(jsonb_build_object('client_id', prev.client_id, 'status', prev.status, 'result', prev.result, 'error', prev.error, 'replay', true));
      continue;
    end if;
    st := 'applied'; err := null; res := null;
    at := coalesce((it->>'device_time')::timestamptz, now());
    begin
      if it->>'kind' = 'person_session.open_offline' then
        if not exists (select 1 from people p where p.id = (it->'payload'->>'person_id')::uuid and p.active
                       and (p.home_site_id = d.site_id or p.role = 'admin'
                            or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))) then
          raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE';
        end if;
        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)
        values ((it->'payload'->>'session_id')::uuid, (it->'payload'->>'person_id')::uuid, d.id, at, at + interval '12 hours', true)
        on conflict (id) do nothing;
        res := jsonb_build_object('session_id', it->'payload'->>'session_id');
      elsif it->>'kind' = 'ping' then
        res := jsonb_build_object('pong', now());
      else
        -- every floor action needs the person who did it (a session of THIS device, valid at the time it happened)
        select s.person_id into pid from person_sessions s join people p on p.id = s.person_id
         where s.id = nullif(it->>'person_session_id','')::uuid and s.device_id = d.id and p.active
           and at between s.started_at - interval '5 minutes' and s.expires_at + interval '1 hour';
        if pid is null then raise exception 'NO_VALID_PERSON_SESSION'; end if;
        perform set_config('app.sync_person_id', pid::text, true);
        res := case it->>'kind'
          when 'checklist.start' then floor_checklist_start(it->'payload', at)
          when 'checklist.step'  then floor_checklist_step(it->'payload', at)
          when 'batch.load'      then floor_batch_load(it->'payload', at)
          when 'cycle.start'     then floor_cycle_start(it->'payload', at)
          when 'reading.add'     then floor_reading_add(it->'payload', at)
          when 'cycle.end'       then floor_cycle_end(it->'payload', at)
          when 'machine.down'    then floor_machine_down(it->'payload', at)
          when 'machine.up'      then floor_machine_up(it->'payload', at)
          else null end;
        if res is null then raise exception 'UNKNOWN_KIND %', it->>'kind'; end if;
        perform set_config('app.sync_person_id', '', true);
      end if;
    exception when others then
      st := 'conflict'; err := sqlerrm;
      perform set_config('app.sync_person_id', '', true);
    end;
    insert into sync_inbox(client_id, device_id, person_session_id, kind, payload, device_time, status, error, result)
    values ((it->>'client_id')::uuid, d.id, nullif(it->>'person_session_id','')::uuid, it->>'kind',
            coalesce(it->'payload','{}'::jsonb), at, st, err, res);
    out := out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', st, 'result', res, 'error', err));
  end loop;
  return out;
end $$;

-- ───────────────────────── floor snapshot for phones (cached offline) ─────────────────────────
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
        'batch', (select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'seed_size', b.seed_size, 'holder_size', b.holder_size,
                     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
                     'total_pieces', b.total_pieces, 'total_weight', b.total_weight,
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                                 'start_height', bc.start_height) order by bc.cell_no)
                               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
                               where bc.batch_id = b.id),
                     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
                     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at,
                                       'chocolate', (select jsonb_build_object('chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                                     'width', width, 'height', height) from chocolates where id = lc.output_chocolate_id),
                                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
                  from batches b where b.id = s.batch_id),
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

-- Available pieces for loading (cached on the phone for offline search).
create or replace function floor_pieces() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height))
                       from seeds s where s.status = 'available' and s.site_id in (select visible_site_ids())), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                        from blocks b where b.status = 'available' and b.site_id in (select visible_site_ids())), '[]'::jsonb))
$$;

revoke all on function floor_snapshot(), floor_pieces() from public, anon;
grant execute on function floor_snapshot(), floor_pieces() to authenticated;
-- internal helpers are only callable through sync_push
revoke all on function floor_set_state(uuid, machine_state_t, timestamptz, uuid, uuid, uuid, text), floor_machine(uuid),
  floor_checklist_start(jsonb, timestamptz), floor_checklist_step(jsonb, timestamptz), floor_batch_load(jsonb, timestamptz),
  floor_cycle_start(jsonb, timestamptz), floor_reading_add(jsonb, timestamptz), floor_cycle_end(jsonb, timestamptz),
  floor_machine_down(jsonb, timestamptz), floor_machine_up(jsonb, timestamptz), floor_add_photos(jsonb, uuid, text, uuid, text)
  from public, anon, authenticated;

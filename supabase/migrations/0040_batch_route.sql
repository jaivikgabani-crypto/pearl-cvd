-- Pearl CVD · after a cycle: laser SEPARATE (pieces keep their numbers) → POLISH (1 or 2 sides, height before/after) → lab → next cycle (owner 03/05-12-2026)
-- · laser.receive_separate: a batch chocolate comes back from the laser as its separate pieces; each keeps its seed/block number; heights per piece,
--   weight per piece if weighed (else the total). The last cycle's output becomes 'pieces', so the next cycle starts from the pieces.
-- · polish.issue / polish.receive: the batch (or some pieces) goes to polish; the height after polish is the next cycle's start height.
-- · floor_batch_json gives route (at laser / polish / lab + steps) and now_heights (latest height per piece).
-- Backward compatible: new tables / kinds only; laser_job_outputs.weight becomes nullable (old rows all have a weight).

alter table laser_job_outputs alter column weight drop not null;
alter table laser_job_outputs drop constraint if exists laser_job_outputs_role_check;
alter table laser_job_outputs add constraint laser_job_outputs_role_check
  check (role in ('same_piece','new_block','existing_block','recovered_seed','child_plate','scrap','cell_piece'));

create table if not exists polish_jobs (
  id uuid primary key,
  batch_id uuid not null references batches(id),
  site_id uuid not null references sites(id),
  after_cycle int not null,
  sides int not null default 1 check (sides in (1, 2)),
  status text not null default 'issued' check (status in ('issued','received','cancelled')),
  issued_at timestamptz not null, received_at timestamptz,
  issued_to uuid references people(id), issued_by uuid references people(id), received_by uuid references people(id),
  notes text
);
select app_std_table('polish_jobs');
create index if not exists polish_jobs_batch on polish_jobs (batch_id, status);
create table if not exists polish_job_pieces (
  job_id uuid not null references polish_jobs(id) on delete cascade,
  cell_id uuid not null references batch_cells(id),
  cell_no int not null, piece_type text, piece_id uuid, piece_no text,
  height_before numeric(8,3), height_after numeric(8,3),
  held boolean not null default false, hold_reason text,
  primary key (job_id, cell_id)
);
alter table polish_jobs enable row level security;
alter table polish_job_pieces enable row level security;
drop policy if exists polish_jobs_read on polish_jobs;
create policy polish_jobs_read on polish_jobs for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists polish_job_pieces_read on polish_job_pieces;
create policy polish_job_pieces_read on polish_job_pieces for select to authenticated using (job_id in (select id from polish_jobs));

insert into permissions(code, label, grp, sort_order) values ('polish.work', 'Send to / receive from polish', 'Polish', 26) on conflict (code) do nothing;
insert into role_permissions(role, code) select r::app_role, 'polish.work' from unnest(array['admin','supervisor','operator','laser','polish']) r on conflict do nothing;

-- latest height of each piece still in the batch, after the last completed cycle: polish after > laser separation > final height
create or replace function batch_now_heights(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_object_agg(x.cell_no::text, x.h) from (
    select bc.cell_no, coalesce(
      (select pp.height_after from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id
        where pp.cell_id = bc.id and pj.status = 'received' and pj.after_cycle = lc.cycle_no and pp.height_after is not null order by pj.received_at desc limit 1),
      (select o.height from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id
        where o.role = 'cell_piece' and i.piece_id = lc.output_chocolate_id and o.cell_no = bc.cell_no and o.height is not null order by o.created_at desc limit 1),
      (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = lc.id and ch.cell_id = bc.id)) h
    from batch_cells bc
    cross join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc
    where bc.batch_id = p_batch and bc.held_at_cycle is null) x where x.h is not null
$$;

-- where a waiting batch is now (laser / polish / lab) and what was done to it since its last cycle
create or replace function batch_route(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when lc.id is null then null else jsonb_build_object(
    'after_cycle', lc.cycle_no,
    'at', case when exists (select 1 from polish_jobs where batch_id = p_batch and status = 'issued') then 'polish'
               when (select status from chocolates where id = lc.output_chocolate_id) = 'at_laser' then 'laser' else 'lab' end,
    'polish_job', (select jsonb_build_object('id', pj.id, 'sides', pj.sides, 'issued_at', pj.issued_at, 'to', (select name from people where id = pj.issued_to),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'piece_no', pp.piece_no, 'before', pp.height_before) order by pp.cell_no)
                               from polish_job_pieces pp where pp.job_id = pj.id))
                   from polish_jobs pj where pj.batch_id = p_batch and pj.status = 'issued' order by pj.issued_at desc limit 1),
    'steps', coalesce((select jsonb_agg(s order by s->>'out_at') from (
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser'), 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', i.received_at, 'mode', i.mode) s
          from laser_job_inputs i join laser_jobs j on j.id = i.job_id
         where i.piece_id = lc.output_chocolate_id and j.issued_at >= lc.end_at and i.status <> 'cancelled'
        union all
        select jsonb_build_object('dept', 'polish', 'what', pj.sides || ' side' || case when pj.sides > 1 then 's' else '' end,
                 'out_at', pj.issued_at, 'back_at', pj.received_at)
          from polish_jobs pj where pj.batch_id = p_batch and pj.after_cycle = lc.cycle_no and pj.status <> 'cancelled') z), '[]'::jsonb)) end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
$$;
revoke all on function batch_now_heights(uuid), batch_route(uuid) from public, anon, authenticated;

-- ───────── laser: chocolate → its separate pieces, each keeps its number ─────────
create or replace function laser_receive_separate(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  if c.is_final then raise exception 'FINAL_CHOCOLATE: use Cutting / PKT to make blocks'; end if;
  site := (select site_id from laser_jobs where id = jid);
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    pid := coalesce(bc.seed_id, bc.block_id);
    pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      nheld := nheld + 1;
    elsif coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno;
    end if;
    if jnum(r, 'weight') is null then allw := false; else sumw := sumw + jnum(r, 'weight'); end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'));
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at, jnum(r, 'weight'), jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number' end, current_person_id(), 'laser_job', jid);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  if allw then tw := coalesce(tw, sumw); end if;
  if tw is null or tw <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  if tw > coalesce(i.issue_weight, tw) then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tw, i.issue_weight; end if;
  if not allw then   -- the total is the laser output (per-piece weights not taken)
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (jid, i.id, 'cell_piece', 'chocolate', ch.id, ch.chocolate_no, tw);
  end if;
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', tw, ch.batch_id, c.id, site, n || ' pieces, each keeps its number', current_person_id(), 'laser_job', jid);
  update cycles set output_type = 'pieces', output_weight = tw where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw);
end $$;

-- ───────── polish ─────────
create or replace function polish_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; b batches; lc cycles; nowh jsonb; bc batch_cells; n int := 0; pick int[];
begin
  if exists (select 1 from polish_jobs where id = jid) then return jsonb_build_object('job_id', jid); end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_BATCH'; end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running') then raise exception 'BATCH_IS_GROWING'; end if;
  select * into lc from cycles where batch_id = b.id and status = 'completed' order by cycle_no desc limit 1;
  if lc.id is null then raise exception 'NO_CYCLE_YET'; end if;
  if lc.output_type <> 'pieces' then raise exception 'SEPARATE_FIRST (the chocolate must come back from the laser as separate pieces)'; end if;
  if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued') then raise exception 'ALREADY_AT_POLISH'; end if;
  nowh := coalesce(batch_now_heights(b.id), '{}'::jsonb);
  pick := array(select jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb))::int);
  insert into polish_jobs(id, batch_id, site_id, after_cycle, sides, issued_at, issued_to, issued_by, notes)
  values (jid, b.id, b.site_id, lc.cycle_no, coalesce((p->>'sides')::int, 1), p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', ''));
  for bc in select * from batch_cells where batch_id = b.id and held_at_cycle is null and (cardinality(pick) = 0 or cell_no = any(pick)) order by cell_no loop
    insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before)
    values (jid, bc.id, bc.cell_no, bc.piece_type, coalesce(bc.seed_id, bc.block_id),
            coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)), (nowh->>bc.cell_no::text)::numeric);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  return jsonb_build_object('job_id', jid, 'pieces', n);
end $$;

create or replace function polish_receive(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j polish_jobs; pp polish_job_pieces; r jsonb; nheld int := 0; n int := 0;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status = 'received' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  for pp in select * from polish_job_pieces where job_id = j.id order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update polish_job_pieces set held = true, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at polish'), height_after = jnum(r, 'after')
       where job_id = j.id and cell_id = pp.cell_id;
      update batch_cells set held_at_cycle = j.after_cycle + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at polish') where id = pp.cell_id;
      nheld := nheld + 1;
    else
      if coalesce(jnum(r, 'after'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
      update polish_job_pieces set height_after = jnum(r, 'after') where job_id = j.id and cell_id = pp.cell_id;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (pp.piece_type, pp.piece_id, pp.piece_no, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'polished' end, p_at, jnum(r, 'after'), j.batch_id, j.site_id,
            case when coalesce((r->>'hold')::boolean, false) then 'Held at polish: ' || coalesce(nullif(r->>'reason', ''), '-')
                 else 'Polished ' || j.sides || ' side' || case when j.sides > 1 then 's' else '' end || ': ' || coalesce(pp.height_before::text, '?') || ' → ' || jnum(r, 'after') || ' mm' end,
            current_person_id(), 'polish_job', j.id);
    n := n + 1;
  end loop;
  update polish_jobs set status = 'received', received_at = p_at, received_by = current_person_id() where id = j.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = j.batch_id and held_at_cycle is null) where id = j.batch_id;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'polish');
  return jsonb_build_object('job_id', j.id, 'pieces', n - nheld, 'held', nheld);
end $$;
revoke all on function laser_receive_separate(jsonb, timestamptz), polish_issue(jsonb, timestamptz), polish_receive(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' end $$;

create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  return sync_apply_floor(p_kind, p, p_at);
end $$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

create or replace function floor_cycle_start_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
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
  update batches set batch_no = case when position('/' in coalesce(batch_no, '')) = 0 then m.code || '/' || batch_no else batch_no end,
                     machine_id = m.id, status = 'growing' where id = b.id;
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
end $$;
revoke all on function floor_cycle_start_core(jsonb, timestamptz) from public, anon, authenticated;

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
     'route', batch_route(b.id), 'now_heights', batch_now_heights(b.id),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('id', id, 'chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
$$;
revoke all on function floor_batch_json(uuid) from public, anon, authenticated;

create or replace function floor_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  -- hide old imported batches never closed: show new ones, and ones whose last cycle ended in the last 30 days with the chocolate not used up
                  and (b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  -- a chocolate cut into blocks (used up) ends the batch; a chocolate SEPARATED into its pieces (output = pieces) does not
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))), '[]'::jsonb),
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
$function$;


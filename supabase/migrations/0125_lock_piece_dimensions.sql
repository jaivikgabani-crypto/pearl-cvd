-- 0125 (owner 16-12-2026): inventory integrity. A piece's length / width / height / weight are set only by
--   1. purchase / old stock (creation), 2. cycle.end (growth), 3. laser.receive* (separate, facing, packets, laser_correct),
--   4. polish.receive. Nowhere else.
-- This migration takes the other writers away:
--   • batch.load (reverses 0110): the cells copy L / W / H / ct from the seeds / blocks row; values sent by the phone are ignored
--     and the stock row is never written (status only). A legacy piece with a blank size is no longer refused.
--   • cycle.start: start heights come from the database (facing, laser / polish height now, last final height, loading height);
--     typed start heights (and typed heights of pieces added at a re-growth) are ignored.
--   • final.details: grading only (colour, stress, grade, note); weight and size stay as cycle.end / the laser left them.
--   • hold.release to stock: the piece goes back with its latest recorded height, never a typed one.
-- Bodies are the live definitions with only those lines changed.

create or replace function public.floor_batch_load_core(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
    if v_site is null or v_site <> all(array(select visible_site_ids())) then raise exception 'NO_SITE_FOR_THIS_DEVICE'; end if;
  end if;
  if ss is null or hs is null or ss < 1 or hs > 200 or ss >= hs then raise exception 'SEED_SIZE_MUST_BE_LESS_THAN_HOLDER_SIZE (1-200)'; end if;
  n := jsonb_array_length(coalesce(p->'cells', '[]'::jsonb));
  if n = 0 then raise exception 'BATCH_HAS_NO_PIECES'; end if;
  g := hs / ss;

  bno := 'P' || next_number('batch_no');   -- simple batch number (owner 05-12-2026): no machine prefix, a batch moves between machines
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
      -- size and ct as in stock (owner 16-12-2026: only purchase, cycle end, laser and polish change them); start_* from the phone is ignored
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
end $function$;

create or replace function public.floor_cycle_start_core(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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

create or replace function public.floor_cycle_start_main(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r jsonb := floor_cycle_start_core(p, p_at); cid uuid := (p->>'cycle_id')::uuid; c cycles; who uuid := nullif(p->>'microscope_by', '')::uuid;
        x jsonb; sd seeds; bl blocks; nextno int; nid uuid; h numeric;
        bt batches; prev_id uuid; old_no text; new_no text; from_c int;
begin
  select * into c from cycles where id = cid;
  -- pieces of this batch still at the laser (owner 06-12-2026): receive them first
  if exists (select 1 from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.batch_id = c.batch_id and i.status = 'pending') then
    raise exception 'BATCH_PIECES_AT_LASER (receive them from the laser first)'; end if;
  if who is not null then update cycles set microscope_by = who, microscope_by_name = (select name from people where id = who) where id = cid; end if;
  if jsonb_array_length(coalesce(p->'hold', '[]'::jsonb)) + jsonb_array_length(coalesce(p->'add', '[]'::jsonb)) > 0 and c.cycle_no < 2 then
    raise exception 'HOLD_ADD_ONLY_FOR_REGROWTH'; end if;
  -- hold: out of this run and the next ones
  for x in select value from jsonb_array_elements(coalesce(p->'hold', '[]'::jsonb)) loop
    update batch_cells set held_at_cycle = c.cycle_no, hold_reason = nullif(x->>'reason', '')
     where batch_id = c.batch_id and cell_no = (x->>'cell_no')::int and held_at_cycle is null;
  end loop;
  delete from cycle_cell_heights h2 using batch_cells bc where h2.cycle_id = cid and bc.id = h2.cell_id and bc.held_at_cycle is not null;
  -- add: a free available seed/block into a free spot, next cell number
  for x in select value from jsonb_array_elements(coalesce(p->'add', '[]'::jsonb)) loop
    if exists (select 1 from batch_cells where batch_id = c.batch_id and held_at_cycle is null and row = (x->>'row')::int and col = (x->>'col')::int) then
      raise exception 'SPOT_TAKEN (row %, col %)', x->>'row', x->>'col'; end if;
    select coalesce(max(cell_no), 0) + 1 into nextno from batch_cells where batch_id = c.batch_id;
    if x->>'piece_type' = 'seed' then
      select * into sd from seeds where id = (x->>'piece_id')::uuid for update;
      if sd.id is null or sd.status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE %', coalesce(sd.seed_no, x->>'piece_id'); end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, c.cycle_no) returning id into nid;
      perform app_event('loaded'); update seeds set status = 'in_batch' where id = sd.id; perform app_event(null);
      h := sd.height;
    else
      select * into bl from blocks where id = (x->>'piece_id')::uuid for update;
      if bl.id is null or bl.status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE %', coalesce(bl.block_no, x->>'piece_id'); end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, c.cycle_no) returning id into nid;
      perform app_event('loaded'); update blocks set status = 'in_batch' where id = bl.id; perform app_event(null);
      h := bl.height;
    end if;
    insert into cycle_cell_heights(cycle_id, cell_id, start_height) values (cid, nid, h);   -- stock height; a typed 'start' is ignored (owner 16-12-2026)
  end loop;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;
  -- new batch number when the pieces change (owner 06-12-2026): a piece added or taken out since the last cycle → next P number;
  -- the old number stays in former_nos with the cycles it covered. Only a re-arrangement of the same pieces keeps the number.
  if c.cycle_no >= 2 then
    select * into bt from batches where id = c.batch_id for update;
    select id into prev_id from cycles where batch_id = c.batch_id and status = 'completed' and cycle_no < c.cycle_no and deleted_at is null order by cycle_no desc limit 1;
    if prev_id is not null and exists (select 1 from cycle_cell_heights where cycle_id = prev_id)
       and not exists (select 1 from jsonb_array_elements(coalesce(bt.former_nos, '[]'::jsonb)) f where (f->>'at_cycle')::int = c.cycle_no)
       and (exists (select cell_id from cycle_cell_heights where cycle_id = prev_id except select cell_id from cycle_cell_heights where cycle_id = cid)
         or exists (select cell_id from cycle_cell_heights where cycle_id = cid except select cell_id from cycle_cell_heights where cycle_id = prev_id)) then
      old_no := bt.batch_no; new_no := 'P' || next_number('batch_no');
      from_c := coalesce((select max((f->>'at_cycle')::int) from jsonb_array_elements(coalesce(bt.former_nos, '[]'::jsonb)) f), 1);
      update batches set batch_no = new_no,
        former_nos = coalesce(former_nos, '[]'::jsonb) || jsonb_build_object('no', old_no, 'from_cycle', from_c, 'to_cycle', c.cycle_no - 1, 'at_cycle', c.cycle_no, 'at', p_at)
       where id = c.batch_id;
      r := r || jsonb_build_object('new_batch_no', new_no, 'old_batch_no', old_no);
    end if;
  end if;
  return r;
end $function$;

create or replace function public.final_details(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare b batches; r jsonb; bc batch_cells; st text; n int := 0; pw numeric; ph numeric; pl numeric; pwd numeric;
begin
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_BATCH'; end if;
  for r in select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
    select * into bc from batch_cells where batch_id = b.id and cell_no = (r->>'cell_no')::int and held_at_cycle is null;
    if bc.id is null then raise exception 'UNKNOWN_PIECE cell %', r->>'cell_no'; end if;
    st := coalesce((select status from seeds where id = bc.seed_id), (select status from blocks where id = bc.block_id));
    if st <> 'finished' then raise exception 'PIECE_NOT_FINISHED cell % (%)', bc.cell_no, st; end if;
    -- grading only (owner 16-12-2026): weight / L / W / H sent by the phone are ignored; they stay as cycle.end / the laser left them
    if bc.seed_id is not null then
      update seeds set color_id = coalesce(nullif(r->>'color_id', '')::uuid, color_id), stress_id = coalesce(nullif(r->>'stress_id', '')::uuid, stress_id),
             grade = nullif(trim(r->>'grade'), ''), final_note = nullif(trim(r->>'note'), ''), final_at = p_at where id = bc.seed_id
      returning weight, height, length, width into pw, ph, pl, pwd;
    else
      update blocks set color_id = coalesce(nullif(r->>'color_id', '')::uuid, color_id), stress_id = coalesce(nullif(r->>'stress_id', '')::uuid, stress_id),
             grade = nullif(trim(r->>'grade'), ''), final_note = nullif(trim(r->>'note'), ''), final_at = p_at where id = bc.block_id
      returning weight, height, length, width into pw, ph, pl, pwd;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, site_id, note, person_id)
    values (bc.piece_type, coalesce(bc.seed_id, bc.block_id), coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)),
            'final_details', p_at, pw, ph, b.id, b.site_id,
            concat_ws(' · ', nullif(concat_ws(' × ', pl, pwd, ph), ''), nullif(trim(r->>'grade'), ''), nullif(trim(r->>'note'), '')), current_person_id());
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  return jsonb_build_object('batch_id', b.id, 'pieces', n);
end $function$;

create or replace function public.hold_release(p jsonb, p_at timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare bc batch_cells; b batches; dest text := coalesce(p->>'to', 'stock'); h numeric; pid uuid; pno text; ptype text; note text;
begin
  select * into bc from batch_cells where id = (p->>'cell_id')::uuid;
  if bc.released_at is not null then return jsonb_build_object('cell_id', bc.id, 'already', bc.released_to); end if;   -- sent twice
  bc := hold_cell(p);
  select * into b from batches where id = bc.batch_id;
  pid := coalesce(bc.seed_id, bc.block_id); ptype := bc.piece_type;
  pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
  h := cell_latest_height(bc.id);   -- latest recorded height (cycle end / laser / polish); a typed height is ignored (owner 16-12-2026)
  if dest = 'stock' then
    if ptype = 'seed' then update seeds set status = 'available', height = coalesce(h, height), grow_count = grow_count + case when exists (select 1 from cycle_cell_heights where cell_id = bc.id and final_height is not null) then 1 else 0 end where id = pid;
    else update blocks set status = 'available', height = coalesce(h, height), size_band_id = coalesce(band_for_height(h), size_band_id) where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'stock' where id = bc.id;
    note := 'From the hold box back to stock (was in ' || coalesce(b.batch_no, 'batch') || ', cell ' || bc.cell_no || ')';
  elsif dest = 'scrap' then
    if coalesce(nullif(p->>'reason', ''), '') = '' then raise exception 'SCRAP_REASON_REQUIRED'; end if;
    if ptype = 'seed' then update seeds set status = 'scrapped', scrap_reason = p->>'reason' where id = pid;
    else update blocks set status = 'scrapped', scrap_reason = p->>'reason' where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'scrap' where id = bc.id;
    note := 'Scrapped from the hold box: ' || (p->>'reason');
  elsif dest = 'batch' then
    if b.status not in ('loaded','growing') or exists (select 1 from cycles where batch_id = b.id and status = 'running') then raise exception 'BATCH_NOT_WAITING (only between cycles)'; end if;
    if exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and row = bc.row and col = bc.col) then raise exception 'SPOT_TAKEN (cell % is used by another piece)', bc.cell_no; end if;
    update batch_cells set held_at_cycle = null, hold_reason = null where id = bc.id;
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = b.id and held_at_cycle is null) where id = b.id;
    note := 'From the hold box back into ' || coalesce(b.batch_no, 'its batch') || ', cell ' || bc.cell_no;
  else raise exception 'BAD_DESTINATION'; end if;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
  values (ptype, pid, pno, case dest when 'scrap' then 'scrapped' when 'batch' then 'unheld' else 'released' end, p_at, h, b.id, b.site_id, note, current_person_id(), 'batch_cells', bc.id);
  return jsonb_build_object('cell_id', bc.id, 'to', dest, 'height', h);
end $function$;

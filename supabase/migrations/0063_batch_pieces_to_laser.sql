-- Pearl CVD · loose blocks after a short cycle can go to the laser and come back to their batch (owner 06-12-2026). Backward compatible.
-- laser_jobs.batch_id marks a job that took pieces of a waiting batch; they stay the batch's pieces (status in_batch while in the lab),
-- the batch shows "At laser" until they are back, and the heights after the laser become the next start heights.
alter table laser_jobs add column if not exists batch_id uuid references batches(id);

-- received or cancelled pieces of a batch job go back into their batch (quietly: the laser history is already written)
create or replace function laser_back_to_batch(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if (select batch_id from laser_jobs where id = p_job) is null then return; end if;
  perform set_config('app.importing', 'on', true);
  update blocks bl set status = 'in_batch' from laser_job_inputs i
   where i.job_id = p_job and i.piece_type = 'block' and i.piece_id = bl.id and i.status in ('received', 'cancelled') and bl.status = 'available';
  perform set_config('app.importing', 'off', true);
end $$;
revoke all on function laser_back_to_batch(uuid) from public, anon, authenticated;

create or replace function laser_issue(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare bid uuid := nullif(p->>'batch_id', '')::uuid; it jsonb; r jsonb;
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
  end if;
  r := laser_issue_core(p, p_at);
  update laser_jobs set processes = coalesce(array(select jsonb_array_elements_text(p->'processes')), processes),
         taken_by = coalesce(nullif(p->>'taken_by', '')::uuid, taken_by), batch_id = coalesce(bid, batch_id)
   where id = (p->>'job_id')::uuid and (p ? 'processes' or p ? 'taken_by' or bid is not null);
  return r;
end $$;
revoke all on function laser_issue(jsonb, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.laser_receive_facing(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb := laser_receive_facing_core(p, p_at);
begin
  perform laser_mark_return(p, array(select (x->>'input_id')::uuid from jsonb_array_elements(p->'rows') x));
  perform laser_back_to_batch((p->>'job_id')::uuid);
  return r;
end $function$
;
revoke all on function laser_receive_facing(jsonb, timestamptz) from public, anon, authenticated;

create or replace function laser_cancel(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; n int := 0;
begin
  if not can('laser.supervise') then raise exception 'ONLY_SUPERVISOR_CAN_CANCEL'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  perform app_event('laser_cancelled');
  for i in select * from laser_job_inputs where job_id = jid and status = 'pending' for update loop
    if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
    else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
    update laser_job_inputs set status = 'cancelled' where id = i.id; n := n + 1;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NOTHING_PENDING_TO_CANCEL'; end if;
  update laser_jobs set status = case when exists (select 1 from laser_job_inputs where job_id = jid and status = 'received') then 'received' else 'cancelled' end,
         cancel_reason = p->>'reason' where id = jid;
  perform laser_back_to_batch(jid);
  return jsonb_build_object('cancelled', n);
end $$;

CREATE OR REPLACE FUNCTION public.batch_route(p_batch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
          from polish_jobs pj where pj.batch_id = p_batch and pj.after_cycle = lc.cycle_no and pj.status <> 'cancelled') z), '[]'::jsonb)) end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
$function$
;

CREATE OR REPLACE FUNCTION public.batch_now_heights(p_batch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_object_agg(x.cell_no::text, x.h) from (
    select bc.cell_no, coalesce(
      (select pp.height_after from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id
        where pp.cell_id = bc.id and pj.status = 'received' and pj.after_cycle = lc.cycle_no and pp.height_after is not null order by pj.received_at desc limit 1),
      (select o.height from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id join laser_jobs j on j.id = i.job_id
        where j.batch_id = p_batch and o.role = 'same_piece' and o.piece_id = bc.block_id and j.issued_at >= lc.end_at and o.height is not null order by o.created_at desc limit 1),
      (select o.height from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id
        where o.role = 'cell_piece' and i.piece_id = lc.output_chocolate_id and o.cell_no = bc.cell_no and o.height is not null order by o.created_at desc limit 1),
      (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = lc.id and ch.cell_id = bc.id)) h
    from batch_cells bc
    cross join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc
    where bc.batch_id = p_batch and bc.held_at_cycle is null) x where x.h is not null
$function$
;

CREATE OR REPLACE FUNCTION public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'piece_id', coalesce(bc.seed_id, bc.block_id), 'barcode', coalesce(sd.barcode, bl.barcode), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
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
$function$
;
revoke all on function floor_batch_json(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    insert into cycle_cell_heights(cycle_id, cell_id, start_height) values (cid, nid, coalesce(jnum(x, 'start'), h));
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
revoke all on function floor_cycle_start(jsonb, timestamptz) from public, anon, authenticated;

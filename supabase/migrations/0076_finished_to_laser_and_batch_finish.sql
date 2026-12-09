-- Pearl CVD (owner 09-12-2026, Doc74 replay): after the batch has ended, its finished blocks may be cut at the laser
-- (9 blocks → 9 new seeds + sub-blocks) instead of going to the owner; and a batch whose last cycle ended without the
-- "Final" tick can be marked finished afterwards.

-- 1. Finished pieces (in the factory, not issued to an owner) may go to the laser.
--    A Slice turns them into stock (the block keeps its number, new seeds / sub-blocks are made); any other process
--    (facing, side DLC…) or a cancel brings them back as finished pieces.
alter table laser_job_inputs add column if not exists was_finished boolean not null default false;

create or replace function laser_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bid uuid := nullif(p->>'batch_id', '')::uuid; it jsonb; r jsonb; fin uuid[] := '{}';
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
  update laser_jobs set processes = coalesce(array(select jsonb_array_elements_text(p->'processes')), processes),
         taken_by = coalesce(nullif(p->>'taken_by', '')::uuid, taken_by), batch_id = coalesce(bid, batch_id)
   where id = (p->>'job_id')::uuid and (p ? 'processes' or p ? 'taken_by' or bid is not null);
  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished = true where job_id = (p->>'job_id')::uuid and piece_type = 'block' and piece_id = any(fin);
  end if;
  return r;
end $$;
revoke all on function laser_issue(jsonb, timestamptz) from public, anon, authenticated;

-- back from the laser: batch pieces go back to their batch (0063); finished pieces not sliced (or cancelled) are finished again
create or replace function laser_back_to_batch(p_job uuid) returns void
language plpgsql security definer set search_path = public as $$
declare sliced boolean := 'Slice' = any(coalesce((select processes from laser_jobs where id = p_job), '{}'));
begin
  perform set_config('app.importing', 'on', true);
  update blocks bl set status = 'finished' from laser_job_inputs i
   where i.job_id = p_job and i.piece_type = 'block' and i.piece_id = bl.id and i.was_finished and bl.status = 'available'
     and (i.status = 'cancelled' or (i.status = 'received' and not sliced));
  if (select batch_id from laser_jobs where id = p_job) is not null then
    update blocks bl set status = 'in_batch' from laser_job_inputs i
     where i.job_id = p_job and i.piece_type = 'block' and i.piece_id = bl.id and i.status in ('received', 'cancelled') and bl.status = 'available';
  end if;
  perform set_config('app.importing', 'off', true);
end $$;
revoke all on function laser_back_to_batch(uuid) from public, anon, authenticated;

-- the laser issue list: finished blocks too (separate list, so loading a batch still offers only stock)
create or replace function floor_pieces() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height, seed_origin_text(s.id)))
                       from seeds s where s.status = 'available' and s.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                        from blocks b where b.status = 'available' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'finished', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                          from blocks b where b.status = 'finished' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb))
$$;

-- 2. Mark a batch finished after its last cycle (the "Final" tick was forgotten at the cycle end).
create or replace function batch_finish(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bid uuid := (p->>'batch_id')::uuid; b batches; lc cycles;
begin
  select * into b from batches where id = bid and deleted_at is null for update;
  if b.id is null then raise exception 'UNKNOWN_BATCH'; end if;
  if b.status = 'completed' then return jsonb_build_object('batch_id', b.id, 'already', true); end if;
  if exists (select 1 from cycles where batch_id = bid and status = 'running') then raise exception 'BATCH_IS_GROWING (end the cycle first)'; end if;
  select * into lc from cycles where batch_id = bid and status = 'completed' order by cycle_no desc limit 1;
  if lc.id is null then raise exception 'NO_CYCLE_YET (a batch is finished after its last cycle)'; end if;
  if lc.end_at > p_at then raise exception 'BEFORE_LAST_CYCLE_ENDED (cycle % ended %)', lc.cycle_no, lc.end_at; end if;
  if exists (select 1 from polish_jobs where batch_id = bid and status = 'issued') then raise exception 'BATCH_AT_POLISH (receive it from polish first)'; end if;
  if exists (select 1 from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.batch_id = bid and i.status = 'pending')
     or (select status from chocolates where id = lc.output_chocolate_id) = 'at_laser' then raise exception 'BATCH_AT_LASER (receive it from the laser first)'; end if;
  update cycles set is_final = true where id = lc.id;   -- its chocolate (if not yet separated) is now a final chocolate
  update batches set status = 'completed' where id = bid;
  update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = bid);
  update machine_state set batch_id = null where batch_id = bid and state <> 'operational';
  -- pieces already separated: they are the result → finished pieces (final details, then owner or the laser)
  update seeds set status = 'finished' where status in ('in_batch', 'available') and id in (select seed_id from batch_cells where batch_id = bid and held_at_cycle is null and released_at is null);
  update blocks set status = 'finished' where status in ('in_batch', 'available') and id in (select block_id from batch_cells where batch_id = bid and held_at_cycle is null and released_at is null);
  return jsonb_build_object('batch_id', bid, 'cycle_no', lc.cycle_no, 'note', coalesce(p->>'reason', 'marked finished after the last cycle'));
end $$;
revoke all on function batch_finish(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $$;

-- the new action
create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$

;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

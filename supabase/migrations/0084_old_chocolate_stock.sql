-- Owner 09-12-2026: old chocolate stock piled in the laser box (cycles ended, not final, waiting for the laser before the
-- next layout and load) that was never entered in the app (not saved in Kodllin either). Each old chocolate goes in as it
-- would have come out of a cycle, so the laser can face / separate it and the batch goes on as usual:
--   a batch (new P number; the old name kept in former_nos and notes), one numbered piece (block B…) per piece in the
--   chocolate, a completed cycle on its machine ended on the sheet date, and the chocolate (available, at its location).
-- Action stock.old_chocolate (right stock.purchase): the Stock screen "Add old chocolate", and the one-time load of the sheet.

create or replace function old_chocolate_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cid uuid := (p->>'chocolate_id')::uuid; m machines; bid uuid := gen_random_uuid(); cyid uuid := gen_random_uuid();
  n int := coalesce(nullif(p->>'pieces', '')::int, 0); w numeric := nullif(p->>'weight', '')::numeric; h numeric := nullif(p->>'height', '')::numeric;
  fin boolean := coalesce((p->>'is_final')::boolean, false); ended timestamptz; bno text; cno text; old text := nullif(trim(p->>'old_batch'), '');
  ss int := nullif(p->>'seed_size', '')::int; blk record; kid uuid; i int;
begin
  if exists (select 1 from chocolates where id = cid) then
    return (select jsonb_build_object('chocolate_id', ch.id, 'chocolate_no', ch.chocolate_no, 'batch_no', b.batch_no, 'already', true) from chocolates ch join batches b on b.id = ch.batch_id where ch.id = cid);
  end if;
  select * into m from machines where deleted_at is null and (id = nullif(p->>'machine_id', '')::uuid or code = upper(trim(p->>'machine_code')))
    and (site_id = any(array(select visible_site_ids())) or session_user in ('postgres', 'supabase_admin')) limit 1;   -- admin SQL: the one-time load
  if m.id is null then raise exception 'UNKNOWN_MACHINE %', coalesce(p->>'machine_code', p->>'machine_id'); end if;
  if n < 1 or n > 400 then raise exception 'PIECES_REQUIRED (how many pieces in the chocolate)'; end if;
  if w is null or w <= 0 then raise exception 'WEIGHT_REQUIRED (chocolate weight in ct)'; end if;
  ended := coalesce((nullif(p->>'ended_on', '')::date + time '12:00') at time zone 'Asia/Kolkata', p_at);
  if ended > now() + interval '1 day' then raise exception 'DATE_IN_FUTURE %', p->>'ended_on'; end if;
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, notes, total_pieces, total_weight, loaded_at, status, former_nos, device_id)
  values (bid, bno, null, m.site_id, 'batch', ss, null,
          concat_ws(' · ', 'Old stock' || coalesce(' ' || old, ''), nullif(trim(p->>'note'), '')), n, 0, ended,
          case when fin then 'completed' else 'growing' end, case when old is not null then jsonb_build_array(old) else '[]'::jsonb end, (current_device()).id);
  for i in 1..n loop
    blk := next_block_no(); kid := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, location_id, device_id)
    values (kid, blk.p_no, blk.p_barcode, m.site_id, 1, false, case when fin then 'consumed' else 'in_batch' end, h, nullif(p->>'location_id', '')::uuid, (current_device()).id);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height)
    values (bid, i, (i - 1) / 10 + 1, (i - 1) % 10 + 1, 'block', kid, null);
  end loop;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, end_remark,
                     is_final, status, output_type, output_weight, avg_batch_height, device_id)
  values (cyid, bid, m.id, m.site_id, 1, old, 'batch', ended, p_at, ended, p_at, 'Old stock entered later (no growth data)',
          fin, 'completed', 'chocolate', w, h, (current_device()).id);
  cno := 'CH_' || next_number('chocolate_no');
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, color_id, total_pieces, status, location_id, device_id)
  values (cid, cno, '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), m.site_id, bid, cyid, w, w, h,
          (select id from colors where code = upper(nullif(trim(p->>'color'), ''))), n, 'available', nullif(p->>'location_id', '')::uuid, (current_device()).id);
  update cycles set output_chocolate_id = cid where id = cyid;
  return jsonb_build_object('chocolate_id', cid, 'chocolate_no', cno, 'batch_no', bno);
end $$;
revoke all on function old_chocolate_add(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $$;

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
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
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
end $function$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;


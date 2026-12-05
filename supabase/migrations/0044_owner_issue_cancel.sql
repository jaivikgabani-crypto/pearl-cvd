-- Pearl CVD · cancel a wrong issue to owner (owner 05-12-2026 follow-up). The slip stays (marked CANCELLED, with the reason);
-- its pieces go back to "finished" (ready to issue again). Backward compatible: new columns / functions / kinds only.
alter table owner_issues add column if not exists cancelled_at timestamptz, add column if not exists cancelled_by uuid references people(id),
  add column if not exists cancel_reason text;

-- action owner.cancel { issue_id, reason }
create or replace function owner_issue_cancel(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare oi owner_issues; op owner_issue_pieces; n int := 0;
begin
  select * into oi from owner_issues where id = (p->>'issue_id')::uuid for update;
  if oi.id is null or oi.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_ISSUE'; end if;
  if oi.status = 'cancelled' then return jsonb_build_object('issue_id', oi.id, 'already', true); end if;
  if nullif(trim(p->>'reason'), '') is null then raise exception 'CANCEL_REASON_REQUIRED'; end if;
  for op in select * from owner_issue_pieces where issue_id = oi.id loop
    if op.piece_type = 'seed' then update seeds set status = 'finished' where id = op.piece_id and status = 'issued';
    else update blocks set status = 'finished' where id = op.piece_id and status = 'issued'; end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (op.piece_type, op.piece_id, op.piece_no, 'issue_cancelled', p_at, 'issued', 'finished', op.batch_id, oi.site_id,
            oi.issue_no || ' cancelled: ' || trim(p->>'reason'), current_person_id(), 'owner_issue', oi.id);
    n := n + 1;
  end loop;
  update owner_issues set status = 'cancelled', cancelled_at = p_at, cancelled_by = current_person_id(), cancel_reason = trim(p->>'reason') where id = oi.id;
  return jsonb_build_object('issue_id', oi.id, 'issue_no', oi.issue_no, 'pieces', n);
end $$;
revoke all on function owner_issue_cancel(jsonb, timestamptz) from public, anon, authenticated;

create or replace function owner_issue_slip(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare oi owner_issues;
begin
  if not (can('stock.view') or can('machines.view')) then raise exception 'NOT_ALLOWED: issue slip'; end if;
  select * into oi from owner_issues where id = p_id and site_id in (select visible_site_ids());
  if oi.id is null then return null; end if;
  return jsonb_build_object('id', oi.id, 'issue_no', oi.issue_no, 'issued_at', oi.issued_at, 'status', oi.status, 'received_by', oi.received_by, 'notes', oi.notes,
    'pieces_count', oi.total_pieces, 'weight', oi.total_weight,
    'cancelled_at', oi.cancelled_at, 'cancel_reason', oi.cancel_reason, 'cancelled_by', (select name from people where id = oi.cancelled_by),
    'owner', (select jsonb_build_object('name', name, 'mobile', mobile, 'address', address, 'gstin', gstin) from parties where id = oi.party_id),
    'issued_by', (select name from people where id = oi.issued_by),
    'site', (select jsonb_build_object('name', st.name, 'company', co.legal_name, 'address', co.address, 'gstin', co.gstin) from sites st left join companies co on co.id = st.company_id where st.id = oi.site_id),
    'pieces', coalesce((select jsonb_agg(to_jsonb(op) - 'issue_id' - 'created_at' order by op.batch_no, op.cell_no) from owner_issue_pieces op where op.issue_id = oi.id), '[]'::jsonb));
end $$;
revoke all on function owner_issue_slip(uuid) from public, anon;
grant execute on function owner_issue_slip(uuid) to authenticated;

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
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work'
    when 'hold.release' then 'hold.manage'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $$;

create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  return r;
end $$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

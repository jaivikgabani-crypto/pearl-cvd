-- Owner 11-12-2026: "whenever any chocolate block or anything is issued for any process ... the other receiving side should enter his PIN
-- and confirm that he has received ... the laser guy in his phone in the app should show the request to receive that thing ... for all the
-- transfers and the transactions". Owner choices: block the next step until confirmed; receiver confirms or rejects (reject = issue undone,
-- stock back with the issuer); returns need both PINs; the owner confirms owner issues on his own phone.
-- 1. handovers: one row per issue to a person (laser job, polish job, department transfer, owner issue), made by triggers on those tables,
--    so the issue functions stay as they are. Pending until the receiver confirms with his PIN on his phone (handover.confirm) or rejects
--    (handover.reject). Issued to yourself = confirmed at once. Jobs issued before this change have no handover and are not held up.
-- 2. Blocks while pending: laser receive, polish receive, and any further move of pieces in an unconfirmed transfer.
-- 3. Reject: laser job → pieces back to stock / batch (like a cancel); polish job → polish_cancel; owner issue → owner_issue_cancel;
--    transfer → pieces back to the department they came from.
-- 4. Owner issue / transfer name the receiver in the payload (to_person); polish receive records who returned it (returned_by).

create table if not exists handovers (
  id uuid primary key,                       -- same id as the job / transfer / issue it belongs to
  site_id uuid not null references sites(id),
  kind text not null check (kind in ('laser', 'polish', 'transfer', 'owner')),
  ref_no text, from_person uuid references people(id), to_person uuid not null references people(id),
  sent_at timestamptz not null, status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'cancelled')),
  done_at timestamptz, done_by uuid references people(id), reason text);
select app_std_table('handovers');
create index if not exists handovers_pending on handovers(to_person) where status = 'pending';
alter table handovers enable row level security;
drop policy if exists handovers_read on handovers;
create policy handovers_read on handovers for select to authenticated using (site_id in (select visible_site_ids()));
grant select on handovers to authenticated;

alter table owner_issues add column if not exists to_person uuid references people(id);
alter table polish_jobs add column if not exists returned_by uuid references people(id);
alter table dept_transfer_lines add column if not exists from_location_id uuid references stock_locations(id);

create or replace function handover_open(p_id uuid, p_site uuid, p_kind text, p_no text, p_to uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := current_person_id();
begin
  if p_to is null or exists (select 1 from handovers where id = p_id) then return; end if;
  insert into handovers(id, site_id, kind, ref_no, from_person, to_person, sent_at, status, done_at, done_by, device_id)
  values (p_id, p_site, p_kind, p_no, me, p_to, coalesce(p_at, now()),
          case when p_to = me then 'confirmed' else 'pending' end, case when p_to = me then p_at end, case when p_to = me then me end, (current_device()).id);
end $$;

create or replace function handover_on_laser_job() returns trigger language plpgsql security definer set search_path = public as $$
begin perform handover_open(new.id, new.site_id, 'laser', new.job_no, new.issued_to_person, new.issued_at); return new; end $$;
drop trigger if exists handover_open on laser_jobs;
create trigger handover_open after insert on laser_jobs for each row execute function handover_on_laser_job();

create or replace function handover_on_polish_job() returns trigger language plpgsql security definer set search_path = public as $$
begin perform handover_open(new.id, new.site_id, 'polish', new.job_no, new.issued_to, new.issued_at); return new; end $$;
drop trigger if exists handover_open on polish_jobs;
create trigger handover_open after insert on polish_jobs for each row execute function handover_on_polish_job();

create or replace function handover_on_transfer() returns trigger language plpgsql security definer set search_path = public as $$
begin perform handover_open(new.id, new.site_id, 'transfer', new.transfer_no, new.to_person, new.at); return new; end $$;
drop trigger if exists handover_open on dept_transfers;
create trigger handover_open after insert on dept_transfers for each row execute function handover_on_transfer();

create or replace function handover_on_owner_issue() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.to_person is null then new.to_person := nullif(current_setting('app.handover_to', true), '')::uuid; end if;
  return new;
end $$;
drop trigger if exists handover_to on owner_issues;
create trigger handover_to before insert on owner_issues for each row execute function handover_on_owner_issue();
create or replace function handover_on_owner_issue_after() returns trigger language plpgsql security definer set search_path = public as $$
begin perform handover_open(new.id, new.site_id, 'owner', new.issue_no, new.to_person, new.issued_at); return new; end $$;
drop trigger if exists handover_open on owner_issues;
create trigger handover_open after insert on owner_issues for each row execute function handover_on_owner_issue_after();

-- a cancelled issue closes its handover
create or replace function handover_on_cancel() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update handovers set status = 'cancelled', done_at = now(), done_by = current_person_id() where id = new.id and status = 'pending';
  end if;
  return new;
end $$;
drop trigger if exists handover_cancel on laser_jobs;
create trigger handover_cancel after update of status on laser_jobs for each row execute function handover_on_cancel();
drop trigger if exists handover_cancel on polish_jobs;
create trigger handover_cancel after update of status on polish_jobs for each row execute function handover_on_cancel();
drop trigger if exists handover_cancel on owner_issues;
create trigger handover_cancel after update of status on owner_issues for each row execute function handover_on_cancel();

create or replace function handover_wait_text(h handovers) returns text language sql stable security definer set search_path = public as $$
  select 'NOT_CONFIRMED (' || coalesce((select name from people where id = h.to_person), 'the receiver') || ' has not confirmed receiving '
         || coalesce(h.ref_no, 'it') || ' yet)'
$$;

-- blocked until confirmed: receiving back from the laser / polish
create or replace function handover_guard_laser_input() returns trigger language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  if new.status = 'received' and old.status = 'pending' then
    select * into h from handovers where id = new.job_id and status = 'pending';
    if h.id is not null then raise exception '%', handover_wait_text(h); end if;
  end if;
  return new;
end $$;
drop trigger if exists handover_guard on laser_job_inputs;
create trigger handover_guard before update of status on laser_job_inputs for each row execute function handover_guard_laser_input();

create or replace function handover_guard_polish_job() returns trigger language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  if new.status = 'received' and old.status = 'issued' then
    select * into h from handovers where id = new.id and status = 'pending';
    if h.id is not null then raise exception '%', handover_wait_text(h); end if;
    if new.returned_by is null then new.returned_by := nullif(current_setting('app.returned_by', true), '')::uuid; end if;
  end if;
  return new;
end $$;
drop trigger if exists handover_guard on polish_jobs;
create trigger handover_guard before update of status on polish_jobs for each row execute function handover_guard_polish_job();

-- pieces of an unconfirmed transfer cannot move on (laser, polish, owner, another transfer, a batch)
create or replace function handover_guard_piece(p_piece uuid, p_skip uuid) returns void language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  select h2.* into h from handovers h2 join dept_transfer_lines l on l.transfer_id = h2.id
   where h2.status = 'pending' and h2.kind = 'transfer' and l.piece_id = p_piece and h2.id is distinct from p_skip limit 1;
  if h.id is not null then raise exception '%', handover_wait_text(h); end if;
end $$;
create or replace function handover_guard_piece_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'dept_transfer_lines' then
    perform handover_guard_piece(new.piece_id, new.transfer_id);
    new.from_location_id := nullif(current_setting('app.prevloc_' || replace(new.piece_id::text, '-', ''), true), '')::uuid;
  elsif tg_table_name = 'batch_cells' then perform handover_guard_piece(coalesce(new.seed_id, new.block_id), null);
  else perform handover_guard_piece(new.piece_id, null); end if;
  return new;
end $$;
drop trigger if exists handover_guard_ins on laser_job_inputs;
create trigger handover_guard_ins before insert on laser_job_inputs for each row execute function handover_guard_piece_row();
drop trigger if exists handover_guard on polish_job_pieces;
create trigger handover_guard before insert on polish_job_pieces for each row execute function handover_guard_piece_row();
drop trigger if exists handover_guard on owner_issue_pieces;
create trigger handover_guard before insert on owner_issue_pieces for each row execute function handover_guard_piece_row();
drop trigger if exists handover_guard on dept_transfer_lines;
create trigger handover_guard before insert on dept_transfer_lines for each row execute function handover_guard_piece_row();
drop trigger if exists handover_guard on batch_cells;
create trigger handover_guard before insert on batch_cells for each row execute function handover_guard_piece_row();

-- remember where a piece was before a transfer moved it (so a rejected transfer can put it back)
create or replace function handover_prev_location() returns trigger language plpgsql as $$
begin
  if old.location_id is distinct from new.location_id and current_setting('app.event_type', true) = 'transferred' then
    perform set_config('app.prevloc_' || replace(new.id::text, '-', ''), coalesce(old.location_id::text, ''), true);
  end if;
  return new;
end $$;
drop trigger if exists handover_prev_location on seeds;
create trigger handover_prev_location before update of location_id on seeds for each row execute function handover_prev_location();
drop trigger if exists handover_prev_location on blocks;
create trigger handover_prev_location before update of location_id on blocks for each row execute function handover_prev_location();
drop trigger if exists handover_prev_location on chocolates;
create trigger handover_prev_location before update of location_id on chocolates for each row execute function handover_prev_location();

-- the receiver confirms: { id }
create or replace function handover_confirm(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h handovers; me uuid := current_person_id();
begin
  select * into h from handovers where id = (p->>'id')::uuid for update;
  if h.id is null or h.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_HANDOVER'; end if;
  if h.status = 'confirmed' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending' then raise exception 'HANDOVER_IS_% (nothing to confirm)', upper(h.status); end if;
  if h.to_person is distinct from me then
    raise exception 'ONLY_RECEIVER_CAN_CONFIRM (% must confirm on their phone)', (select name from people where id = h.to_person); end if;
  update handovers set status = 'confirmed', done_at = p_at, done_by = me where id = h.id;
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no);
end $$;

-- the receiver rejects: { id, reason } → the issue is undone, the stock is back with the issuer
create or replace function handover_reject(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h handovers; me uuid := current_person_id(); why text := nullif(trim(coalesce(p->>'reason', '')), ''); v_note text; i laser_job_inputs; l dept_transfer_lines;
begin
  select * into h from handovers where id = (p->>'id')::uuid for update;
  if h.id is null or h.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_HANDOVER'; end if;
  if h.status = 'rejected' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending' then raise exception 'HANDOVER_IS_% (nothing to reject)', upper(h.status); end if;
  if h.to_person is distinct from me then
    raise exception 'ONLY_RECEIVER_CAN_REJECT (% must do it on their phone)', (select name from people where id = h.to_person); end if;
  if why is null then raise exception 'REASON_REQUIRED (why not received)'; end if;
  v_note := 'Not received by ' || (select name from people where id = me) || ': ' || why;
  update handovers set status = 'rejected', done_at = p_at, done_by = me, reason = why where id = h.id;
  if h.kind = 'laser' then   -- same as a laser cancel (0063), without the supervisor right
    perform app_event('laser_cancelled');
    for i in select * from laser_job_inputs where job_id = h.id and status = 'pending' for update loop
      if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
      else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
      update laser_job_inputs set status = 'cancelled' where id = i.id;
    end loop;
    perform app_event(null);
    update laser_jobs set status = 'cancelled', cancel_reason = v_note where id = h.id;
    perform laser_back_to_batch(h.id);
  elsif h.kind = 'polish' then perform polish_cancel(jsonb_build_object('job_id', h.id, 'reason', v_note), p_at);
  elsif h.kind = 'owner' then perform owner_issue_cancel(jsonb_build_object('issue_id', h.id, 'reason', v_note), p_at);
  elsif h.kind = 'transfer' then
    perform app_event('transferred'); perform set_config('app.event_note', v_note, true);
    for l in select * from dept_transfer_lines where transfer_id = h.id loop
      if l.piece_type = 'seed' then update seeds set location_id = l.from_location_id where id = l.piece_id;
      elsif l.piece_type = 'block' then update blocks set location_id = l.from_location_id where id = l.piece_id;
      else update chocolates set location_id = l.from_location_id where id = l.piece_id; end if;
      insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, site_id, note, person_id, device_id, ref_table, ref_id)
      values (l.piece_type, l.piece_id, l.piece_no, 'transferred', p_at, l.weight, h.site_id, v_note, me, (current_device()).id, 'dept_transfers', h.id);
    end loop;
    perform app_event(null); perform set_config('app.event_note', '', true);
  end if;
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'rejected', true);
end $$;
revoke all on function handover_confirm(jsonb, timestamptz), handover_reject(jsonb, timestamptz), handover_open(uuid, uuid, text, text, uuid, timestamptz),
  handover_guard_piece(uuid, uuid) from public, anon, authenticated;

-- sync: the two new actions (any signed-in person; the function checks it is the receiver) + who the owner issue goes to / who returned polish
create or replace function sync_apply(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare need text := sync_required_permission(p_kind);
begin
  if need is not null and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  return sync_apply_core(p_kind, p, p_at);
end $$;
revoke all on function sync_apply(text, jsonb, timestamptz) from public, anon, authenticated;

-- the receiver's list + everything still waiting on this site (issuers see "waiting for Raj")
-- what the receiver checks before confirming (owner 11-12-2026): number, code, carats, size, machine + run of the batch it grew in
create or replace function handover_piece(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cyc uuid; bat uuid; r jsonb;
begin
  if p_type = 'chocolate' then select origin_cycle_id, batch_id into cyc, bat from chocolates where id = p_id;
  elsif p_type = 'block' then
    select ch.origin_cycle_id, ch.batch_id into cyc, bat from blocks bl join chocolates ch on ch.id = bl.chocolate_id where bl.id = p_id;
    if bat is null then select bc.batch_id into bat from batch_cells bc join batches b on b.id = bc.batch_id where bc.block_id = p_id order by b.loaded_at desc nulls last limit 1; end if;
  elsif p_type = 'seed' then
    select from_batch_id into bat from seeds where id = p_id;
    if bat is null then select bc.batch_id into bat from batch_cells bc join batches b on b.id = bc.batch_id where bc.seed_id = p_id order by b.loaded_at desc nulls last limit 1; end if;
  end if;
  if cyc is null and bat is not null then select id into cyc from cycles where batch_id = bat order by cycle_no desc limit 1; end if;
  select jsonb_build_object(
      'machine', coalesce((select m.code from cycles c join machines m on m.id = c.machine_id where c.id = cyc),
                          (select m.code from batches b join machines m on m.id = coalesce(b.ident_machine_id, b.machine_id) where b.id = bat)),
      'run', coalesce(case when cyc is not null then cycle_batch_name(cyc) end, (select ident_run from batches where id = bat)),
      'batch_no', (select batch_no from batches where id = bat)) || x
    into r
    from (select jsonb_build_object('code', short_code, 'weight', coalesce(current_weight, weight), 'length', length, 'width', width, 'height', height, 'inside', total_pieces) x
            from chocolates where p_type = 'chocolate' and id = p_id
          union all select jsonb_build_object('code', short_code, 'weight', weight, 'length', length, 'width', width, 'height', height) from blocks where p_type = 'block' and id = p_id
          union all select jsonb_build_object('code', short_code, 'weight', weight, 'length', length, 'width', width, 'height', height) from seeds where p_type = 'seed' and id = p_id) t;
  return coalesce(r, '{}'::jsonb);
end $$;
revoke all on function handover_piece(text, uuid) from public, anon;

drop function if exists my_handovers();
drop function if exists my_handovers(uuid);
create or replace function my_handovers(p_person uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_person, current_person_id());
begin
  return jsonb_build_object('me', me,
    'pending', coalesce((select jsonb_agg(x.j || jsonb_build_object('count', jsonb_array_length(coalesce(x.j->'pieces', '[]'::jsonb)),
          'total_ct', (select round(sum((e->>'weight')::numeric), 3) from jsonb_array_elements(coalesce(x.j->'pieces', '[]'::jsonb)) e))
        order by (x.j->>'mine')::boolean desc, x.j->>'sent_at')
      from (select jsonb_build_object('id', h.id, 'kind', h.kind, 'ref_no', h.ref_no, 'sent_at', h.sent_at,
        'from', (select name from people where id = h.from_person), 'to', (select name from people where id = h.to_person), 'to_id', h.to_person,
        'mine', h.to_person = me,
        'what', case h.kind
          when 'laser' then (select coalesce(array_to_string(j.processes, ', '), j.operation) from laser_jobs j where j.id = h.id)
          when 'polish' then polish_sides_text(h.id)
          when 'transfer' then 'To ' || (select l.name from dept_transfers t join stock_locations l on l.id = t.to_location_id where t.id = h.id)
          when 'owner' then (select 'For ' || pa.name from owner_issues oi join parties pa on pa.id = oi.party_id where oi.id = h.id) end,
        'pieces', case h.kind
          when 'laser' then (select jsonb_agg(handover_piece(i.piece_type, i.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', i.piece_no, 'type', i.piece_type,
                               'weight', i.issue_weight, 'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height)) order by i.piece_no)
                             from laser_job_inputs i where i.job_id = h.id and i.status <> 'cancelled')
          when 'polish' then (select jsonb_agg(handover_piece(pp.piece_type, pp.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', pp.piece_no, 'type', pp.piece_type,
                               'cell_no', pp.cell_no, 'height', pp.height_before)) order by pp.cell_no nulls last, pp.piece_no)
                             from polish_job_pieces pp where pp.job_id = h.id)
          when 'transfer' then (select jsonb_agg(handover_piece(l.piece_type, l.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', l.piece_no, 'type', l.piece_type,
                               'weight', l.weight)) order by l.piece_no)
                             from dept_transfer_lines l where l.transfer_id = h.id)
          when 'owner' then (select jsonb_agg(handover_piece(op.piece_type, op.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', op.piece_no, 'type', op.piece_type,
                               'code', op.code, 'weight', op.weight, 'length', op.length, 'width', op.width, 'height', op.height, 'batch_no', op.batch_no)) order by op.piece_no)
                             from owner_issue_pieces op where op.issue_id = h.id) end) j
      from handovers h where h.status = 'pending' and h.deleted_at is null and h.site_id in (select visible_site_ids())) x), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role) order by p.name) from people p
        where p.active and p.deleted_at is null and (p.home_site_id = (current_device()).site_id or p.role = 'admin'
          or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = (current_device()).site_id))), '[]'::jsonb));
end $$;
revoke all on function my_handovers(uuid) from public;
grant execute on function my_handovers(uuid) to authenticated;

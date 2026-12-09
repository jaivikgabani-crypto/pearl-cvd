-- Owner 09-12-2026: "add machine to maintenance with a reason (vacuum issue or any other), track maintenance hours,
-- when it came back ready to start; for the maintenance person track which part changed with serial number, part given
-- outside for repair, anything changed in the machinery; a challan for a machine part given outside for repair".
-- 1. machine_maintenance: one row per time a machine goes down (start, reason, back, hours). "Mark down" / "Back up"
--    (machine.down / machine.up) now open / close it too, so old phones still in the field stay consistent.
-- 2. machine_parts_log: part replaced (old / new serial) and any other change made to the machine.
-- 3. repair_jobs + repair_job_lines: machine parts sent outside for repair, with a returnable challan RP/####,
--    scanned to receive them back.
-- 4. New right machine.maintenance (parts, repairs); start / end stay on floor.machine_status.

insert into permissions(code, label, grp, sort_order) values ('machine.maintenance', 'Machine maintenance: parts, repairs', 'Machines', 18)
on conflict (code) do nothing;
insert into role_permissions(role, code)
select r::app_role, 'machine.maintenance' from unnest(array['supervisor', 'operator']) r
 where not exists (select 1 from role_permissions where role = r::app_role and code = 'machine.maintenance');

create table if not exists machine_maintenance (
  id uuid primary key, mt_no text unique not null, site_id uuid not null references sites(id), machine_id uuid not null references machines(id),
  reason_code text not null default 'other', reason text, from_state text,
  started_at timestamptz not null, started_by uuid references people(id),
  ended_at timestamptz, ended_by uuid references people(id), end_note text);
select app_std_table('machine_maintenance');
create index if not exists machine_maintenance_machine on machine_maintenance(machine_id, started_at desc);
create unique index if not exists machine_maintenance_one_open on machine_maintenance(machine_id) where ended_at is null and deleted_at is null;

create table if not exists machine_parts_log (
  id uuid primary key, site_id uuid not null references sites(id), machine_id uuid references machines(id),
  maintenance_id uuid references machine_maintenance(id), kind text not null check (kind in ('replaced', 'change')),
  part_name text not null, old_serial text, new_serial text, note text, at timestamptz not null, person_id uuid references people(id));
select app_std_table('machine_parts_log');
create index if not exists machine_parts_log_machine on machine_parts_log(machine_id, at desc);

create table if not exists repair_jobs (
  id uuid primary key, repair_no text unique not null, site_id uuid not null references sites(id),
  machine_id uuid references machines(id), maintenance_id uuid references machine_maintenance(id),
  party_id uuid references parties(id), party_name text, sent_at timestamptz not null, sent_by uuid references people(id),
  taken_by text, vehicle_no text, expected_back date, notes text,
  status text not null default 'out' check (status in ('out', 'back')),
  back_at timestamptz, back_by uuid references people(id), back_note text, cost numeric);
select app_std_table('repair_jobs');
create table if not exists repair_job_lines (
  id uuid primary key default gen_random_uuid(), repair_id uuid not null references repair_jobs(id) on delete cascade,
  part_name text not null, serial text, qty int not null default 1 check (qty > 0), problem text, back_serial text, back_ok boolean);

alter table machine_maintenance enable row level security;
alter table machine_parts_log enable row level security;
alter table repair_jobs enable row level security;
alter table repair_job_lines enable row level security;
drop policy if exists machine_maintenance_read on machine_maintenance;
create policy machine_maintenance_read on machine_maintenance for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists machine_parts_log_read on machine_parts_log;
create policy machine_parts_log_read on machine_parts_log for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists repair_jobs_read on repair_jobs;
create policy repair_jobs_read on repair_jobs for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists repair_job_lines_read on repair_job_lines;
create policy repair_job_lines_read on repair_job_lines for select to authenticated
  using (exists (select 1 from repair_jobs r where r.id = repair_id and r.site_id in (select visible_site_ids())));
grant select on machine_maintenance, machine_parts_log, repair_jobs, repair_job_lines to authenticated;

create or replace function maintenance_reason_label(p_code text) returns text language sql immutable as $$
  select case p_code when 'vacuum' then 'Vacuum issue / leak' when 'power' then 'Power / electrical' when 'microwave' then 'Microwave / magnetron'
    when 'cooling' then 'Chiller / cooling water' when 'gas' then 'Gas line / MFC' when 'plasma' then 'Plasma unstable'
    when 'plc' then 'PLC / software' when 'service' then 'Planned service' else 'Other' end $$;

-- put a machine in maintenance: { maintenance_id, machine_id, reason_code, reason }
create or replace function maintenance_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare mid uuid := coalesce(nullif(p->>'maintenance_id', '')::uuid, gen_random_uuid()); st machine_state; m machines; code text := coalesce(nullif(p->>'reason_code', ''), 'other');
  note text := nullif(trim(p->>'reason'), ''); label text; no text;
begin
  if exists (select 1 from machine_maintenance where id = mid) then return (select jsonb_build_object('maintenance_id', id, 'mt_no', mt_no) from machine_maintenance where id = mid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  if st.state = 'operational' then raise exception 'END_THE_RUNNING_CYCLE_FIRST'; end if;
  if code = 'other' and note is null then raise exception 'DOWN_REASON_REQUIRED'; end if;
  if exists (select 1 from machine_maintenance where machine_id = st.machine_id and ended_at is null and deleted_at is null) then
    raise exception 'ALREADY_IN_MAINTENANCE (% is already in maintenance)', m.code; end if;
  label := case when code = 'other' then note else maintenance_reason_label(code) || coalesce(' · ' || note, '') end;
  no := 'MT/' || lpad(next_number('maintenance')::text, 4, '0');
  insert into machine_maintenance(id, mt_no, site_id, machine_id, reason_code, reason, from_state, started_at, started_by, device_id)
  values (mid, no, m.site_id, st.machine_id, code, note, st.state::text, p_at, current_person_id(), (current_device()).id);
  if st.state <> 'down' then perform floor_set_state(st.machine_id, 'down', p_at, st.batch_id, null, null, label);
  else update machine_state set down_reason = label where machine_id = st.machine_id; end if;
  return jsonb_build_object('maintenance_id', mid, 'mt_no', no);
end $$;
revoke all on function maintenance_start(jsonb, timestamptz) from public, anon, authenticated;

-- back from maintenance, ready for the prep checklist: { machine_id, maintenance_id?, note }
create or replace function maintenance_end(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; mm machine_maintenance;
begin
  if nullif(p->>'maintenance_id', '') is not null then select * into mm from machine_maintenance where id = (p->>'maintenance_id')::uuid for update; end if;
  st := floor_machine(coalesce(mm.machine_id, (p->>'machine_id')::uuid));
  if mm.id is null then select * into mm from machine_maintenance where machine_id = st.machine_id and ended_at is null and deleted_at is null for update; end if;
  if mm.id is not null and mm.ended_at is not null then return jsonb_build_object('mt_no', mm.mt_no, 'already', true); end if;
  if mm.id is null and st.state <> 'down' then raise exception 'MACHINE_IS_NOT_DOWN'; end if;
  if mm.id is not null then
    update machine_maintenance set ended_at = greatest(p_at, mm.started_at), ended_by = current_person_id(), end_note = nullif(trim(p->>'note'), '') where id = mm.id;
  end if;
  if st.state = 'down' then perform floor_set_state(st.machine_id, 'prep_needed', p_at, st.batch_id, null, null, 'back from maintenance'); end if;
  return jsonb_build_object('mt_no', mm.mt_no, 'hours', case when mm.id is not null then round(extract(epoch from greatest(p_at, mm.started_at) - mm.started_at) / 3600.0, 2) end);
end $$;
revoke all on function maintenance_end(jsonb, timestamptz) from public, anon, authenticated;

-- old phones: "Mark down" / "Back up" go through the same records
create or replace function floor_machine_down(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if nullif(p->>'reason','') is null then raise exception 'DOWN_REASON_REQUIRED'; end if;
  return maintenance_start(jsonb_build_object('machine_id', p->>'machine_id', 'reason_code', 'other', 'reason', p->>'reason'), p_at);
end $$;
create or replace function floor_machine_up(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return maintenance_end(jsonb_build_object('machine_id', p->>'machine_id'), p_at);
end $$;

-- a part replaced or any other change on a machine: { id, machine_id, maintenance_id?, kind: replaced|change, part_name, old_serial, new_serial, note }
create or replace function maintenance_part(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := (p->>'id')::uuid; m machines; mid uuid := nullif(p->>'maintenance_id', '')::uuid; k text := coalesce(nullif(p->>'kind', ''), 'replaced');
begin
  if exists (select 1 from machine_parts_log where id = pid) then return jsonb_build_object('id', pid); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid and site_id = any(array(select visible_site_ids()));
  if m.id is null then raise exception 'UNKNOWN_MACHINE'; end if;
  if nullif(trim(p->>'part_name'), '') is null then raise exception 'PART_REQUIRED (which part / what was changed)'; end if;
  if mid is null then select id into mid from machine_maintenance where machine_id = m.id and ended_at is null and deleted_at is null; end if;
  insert into machine_parts_log(id, site_id, machine_id, maintenance_id, kind, part_name, old_serial, new_serial, note, at, person_id, device_id)
  values (pid, m.site_id, m.id, mid, k, trim(p->>'part_name'), nullif(trim(p->>'old_serial'), ''), nullif(trim(p->>'new_serial'), ''), nullif(trim(p->>'note'), ''),
          p_at, current_person_id(), (current_device()).id);
  return jsonb_build_object('id', pid);
end $$;
revoke all on function maintenance_part(jsonb, timestamptz) from public, anon, authenticated;

-- parts sent outside for repair: { repair_id, machine_id?, maintenance_id?, party_id | party_name, taken_by, vehicle_no, expected_back, notes,
--   lines: [{ part_name, serial, qty, problem }] }
create or replace function repair_send(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := (p->>'repair_id')::uuid; site uuid := (current_device()).site_id; mach uuid := nullif(p->>'machine_id', '')::uuid; mid uuid := nullif(p->>'maintenance_id', '')::uuid;
  no text; it jsonb; n int := 0;
begin
  if exists (select 1 from repair_jobs where id = rid) then return (select jsonb_build_object('repair_id', id, 'repair_no', repair_no) from repair_jobs where id = rid); end if;
  if site is null then raise exception 'NOT_A_DEVICE'; end if;
  if nullif(p->>'party_id', '') is null and nullif(trim(p->>'party_name'), '') is null then raise exception 'PARTY_REQUIRED (who repairs it)'; end if;
  if mach is not null and mid is null then select id into mid from machine_maintenance where machine_id = mach and ended_at is null and deleted_at is null; end if;
  no := 'RP/' || lpad(next_number('repair')::text, 4, '0');
  insert into repair_jobs(id, repair_no, site_id, machine_id, maintenance_id, party_id, party_name, sent_at, sent_by, taken_by, vehicle_no, expected_back, notes, device_id)
  values (rid, no, site, mach, mid, nullif(p->>'party_id', '')::uuid, nullif(trim(p->>'party_name'), ''), p_at, current_person_id(),
          nullif(trim(p->>'taken_by'), ''), nullif(trim(p->>'vehicle_no'), ''), nullif(p->>'expected_back', '')::date, nullif(trim(p->>'notes'), ''), (current_device()).id);
  for it in select value from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) loop
    if nullif(trim(it->>'part_name'), '') is null then continue; end if;
    insert into repair_job_lines(repair_id, part_name, serial, qty, problem)
    values (rid, trim(it->>'part_name'), nullif(trim(it->>'serial'), ''), greatest(coalesce(nullif(it->>'qty', '')::int, 1), 1), nullif(trim(it->>'problem'), ''));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PARTS (add at least one part)'; end if;
  return jsonb_build_object('repair_id', rid, 'repair_no', no);
end $$;
revoke all on function repair_send(jsonb, timestamptz) from public, anon, authenticated;

-- repaired parts back: { repair_id, note, cost, lines: { <line id>: { back_serial, ok } } }
create or replace function repair_back(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r repair_jobs;
begin
  select * into r from repair_jobs where id = (p->>'repair_id')::uuid for update;
  if r.id is null or r.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_REPAIR'; end if;
  if r.status = 'back' then return jsonb_build_object('repair_no', r.repair_no, 'already', true); end if;
  update repair_job_lines l set back_serial = coalesce(nullif(trim(p->'lines'->l.id::text->>'back_serial'), ''), l.serial),
         back_ok = coalesce((p->'lines'->l.id::text->>'ok')::boolean, true)
   where l.repair_id = r.id;
  update repair_jobs set status = 'back', back_at = p_at, back_by = current_person_id(), back_note = nullif(trim(p->>'note'), ''),
         cost = nullif(p->>'cost', '')::numeric where id = r.id;
  return jsonb_build_object('repair_no', r.repair_no);
end $$;
revoke all on function repair_back(jsonb, timestamptz) from public, anon, authenticated;

-- the maintenance screen: machines, what is open, history with hours, parts log, repairs, parties
create or replace function maintenance_board(p_days int default 90) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids()); v_since timestamptz := now() - make_interval(days => greatest(p_days, 1));
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  return jsonb_build_object(
    'days', p_days,
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'state', s.state, 'since', s.since, 'down_reason', s.down_reason,
        'hours', round(coalesce((select sum(extract(epoch from coalesce(mm.ended_at, now()) - greatest(mm.started_at, v_since))) / 3600.0
                   from machine_maintenance mm where mm.machine_id = m.id and mm.deleted_at is null and coalesce(mm.ended_at, now()) > v_since), 0)::numeric, 1),
        'times', (select count(*) from machine_maintenance mm where mm.machine_id = m.id and mm.deleted_at is null and coalesce(mm.ended_at, now()) > v_since))
        order by m.code)
      from machines m left join machine_state s on s.machine_id = m.id where m.site_id = any(v_sites) and m.deleted_at is null), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(x order by x->>'open' desc, x->>'started_at' desc) from (
        select jsonb_build_object('id', mm.id, 'mt_no', mm.mt_no, 'machine_id', mm.machine_id, 'machine', m.code, 'reason_code', mm.reason_code,
          'reason_label', maintenance_reason_label(mm.reason_code), 'reason', mm.reason, 'open', mm.ended_at is null,
          'started_at', mm.started_at, 'ended_at', mm.ended_at, 'end_note', mm.end_note,
          'hours', round((extract(epoch from coalesce(mm.ended_at, now()) - mm.started_at) / 3600.0)::numeric, 1),
          'started_by', (select name from people where id = mm.started_by), 'ended_by', (select name from people where id = mm.ended_by)) x
          from machine_maintenance mm join machines m on m.id = mm.machine_id
         where mm.site_id = any(v_sites) and mm.deleted_at is null and (mm.ended_at is null or mm.ended_at > v_since)) z), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'machine_id', l.machine_id, 'machine', m.code, 'maintenance_id', l.maintenance_id, 'kind', l.kind,
          'part_name', l.part_name, 'old_serial', l.old_serial, 'new_serial', l.new_serial, 'note', l.note, 'at', l.at,
          'by', (select name from people where id = l.person_id)) order by l.at desc)
        from machine_parts_log l left join machines m on m.id = l.machine_id where l.site_id = any(v_sites) and l.deleted_at is null and l.at > v_since), '[]'::jsonb),
    'repairs', coalesce((select jsonb_agg(x order by x->>'status' desc, x->>'sent_at' desc) from (
        select jsonb_build_object('id', r.id, 'repair_no', r.repair_no, 'status', r.status, 'sent_at', r.sent_at, 'back_at', r.back_at,
          'machine_id', r.machine_id, 'machine', (select code from machines where id = r.machine_id), 'maintenance_id', r.maintenance_id,
          'party', coalesce((select name from parties where id = r.party_id), r.party_name), 'taken_by', r.taken_by, 'vehicle_no', r.vehicle_no,
          'expected_back', r.expected_back, 'notes', r.notes, 'back_note', r.back_note, 'cost', r.cost,
          'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'part_name', l.part_name, 'serial', l.serial, 'qty', l.qty, 'problem', l.problem,
                     'back_serial', l.back_serial, 'back_ok', l.back_ok) order by l.part_name) from repair_job_lines l where l.repair_id = r.id), '[]'::jsonb)) x
          from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and (r.status = 'out' or r.back_at > v_since)) z), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind) order by (kind <> 'repair_party'), name)
        from parties where deleted_at is null and active and kind in ('repair_party', 'supplier')), '[]'::jsonb));
end $$;
revoke all on function maintenance_board(int) from public;
grant execute on function maintenance_board(int) to authenticated;

-- scanned challan numbers: RP/0001 too
create or replace function challan_lookup(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c text := upper(trim(p_code)); v_sites uuid[] := array(select visible_site_ids()); r jsonb;
begin
  if c like 'LJ/%' then select jsonb_build_object('type', 'laser', 'id', id, 'open', status <> 'received') into r from laser_jobs where upper(job_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'PJ/%' then select jsonb_build_object('type', 'polish', 'id', id, 'open', status = 'issued') into r from polish_jobs where upper(job_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'DT/%' then select jsonb_build_object('type', 'transfer', 'id', id, 'open', false) into r from dept_transfers where upper(transfer_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'CY/%' then select jsonb_build_object('type', 'cylinder', 'id', id, 'open', status = 'out') into r from cylinder_refills where upper(refill_no) = c and site_id = any(v_sites);
  elsif c like 'RP/%' then select jsonb_build_object('type', 'repair', 'id', id, 'open', status = 'out') into r from repair_jobs where upper(repair_no) = c and site_id = any(v_sites) and deleted_at is null;
  end if;
  return r;
end $$;
revoke all on function challan_lookup(text) from public;
grant execute on function challan_lookup(text) to authenticated;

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

-- challan for machine parts sent for repair
create or replace function public.process_challan(p_type text, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('laser.view') or can('polish.work') or can('stock.view') or can('utility.entry') or can('transfer.dept') or can('machine.maintenance') or can('machines.view')) then raise exception 'NOT_ALLOWED: challan'; end if;
  if p_type not in ('laser', 'polish', 'transfer', 'cylinder', 'repair') then raise exception 'BAD_TYPE: %', p_type; end if;
  return jsonb_build_object(
    'type', p_type,
    'site', (select jsonb_build_object('name', st.name, 'company', co.legal_name, 'address', co.address, 'gstin', co.gstin)
               from sites st left join companies co on co.id = st.company_id
              where st.id = any(v_sites) order by st.code limit 1),
    'jobs', case when p_type = 'laser' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', j.id, 'job_no', j.job_no, 'challan_no', j.challan_no, 'issued_at', j.issued_at, 'status', j.status,
          'process', case j.operation when 'pkt' then 'PKT (packet cutting)' when 'facing' then 'Facing' else j.operation end || coalesce(' · ' || array_to_string(j.processes, ', '), ''),
          'outside', j.issued_to_party is not null,
          'to', coalesce((select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = j.issued_to_party),
                         (select jsonb_build_object('name', pe.name) from people pe where pe.id = j.issued_to_person)),
          'issued_by', (select name from people where id = j.issued_by), 'taken_by', (select name from people where id = j.taken_by),
          'rate', j.rate, 'rate_basis', j.rate_basis, 'notes', j.notes,
          'batch_no', (select batch_no from batches where id = j.batch_id),
          'pieces', coalesce((select jsonb_agg(jsonb_build_object('piece_no', i.piece_no, 'type', i.piece_type, 'weight', i.issue_weight,
                       'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height, 'status', i.status) order by i.piece_no)
                       from laser_job_inputs i where i.job_id = j.id and i.deleted_at is null), '[]'::jsonb)) order by j.issued_at)
        from laser_jobs j where j.id = any(p_ids) and j.site_id = any(v_sites) and j.deleted_at is null), '[]'::jsonb)
      when p_type = 'transfer' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', t.id, 'job_no', t.transfer_no, 'challan_no', null, 'issued_at', t.at, 'status', 'sent',
          'process', 'Department transfer', 'outside', false,
          'to', jsonb_build_object('name', concat_ws(' · ', (select name from stock_locations where id = t.to_location_id), (select name from people where id = t.to_person))),
          'issued_by', (select pe.name from piece_events e join people pe on pe.id = e.person_id where e.ref_table = 'dept_transfers' and e.ref_id = t.id limit 1),
          'taken_by', (select name from people where id = t.to_person),
          'rate', null, 'rate_basis', null, 'notes', t.notes, 'batch_no', null,
          'pieces', coalesce((select jsonb_agg(jsonb_build_object('piece_no', l.piece_no, 'type', l.piece_type, 'weight', l.weight,
                       'length', coalesce(s.length, b.length, c.length), 'width', coalesce(s.width, b.width, c.width), 'height', coalesce(s.height, b.height, c.height)) order by l.piece_no)
                       from dept_transfer_lines l
                       left join seeds s on l.piece_type = 'seed' and s.id = l.piece_id
                       left join blocks b on l.piece_type = 'block' and b.id = l.piece_id
                       left join chocolates c on l.piece_type = 'chocolate' and c.id = l.piece_id
                      where l.transfer_id = t.id and l.deleted_at is null), '[]'::jsonb)) order by t.at)
        from dept_transfers t where t.id = any(p_ids) and t.site_id = any(v_sites) and t.deleted_at is null), '[]'::jsonb)
      when p_type = 'cylinder' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', r.id, 'job_no', r.refill_no, 'challan_no', null, 'issued_at', r.issued_at, 'status', r.status,
          'process', 'Gas cylinders for refilling', 'outside', true,
          'to', (select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = r.party_id),
          'issued_by', (select name from people where id = r.issued_by), 'taken_by', r.taken_by,
          'vehicle_no', r.vehicle_no, 'rate', null, 'rate_basis', null, 'notes', r.notes, 'batch_no', null,
          'cylinders', coalesce((select jsonb_agg(jsonb_build_object('type', ct.name, 'qty', l.qty, 'nos', l.cylinder_nos, 'back', l.back_qty) order by ct.name)
                       from cylinder_refill_lines l join cylinder_types ct on ct.id = l.cylinder_type_id where l.refill_id = r.id), '[]'::jsonb),
          'pieces', '[]'::jsonb) order by r.issued_at)
        from cylinder_refills r where r.id = any(p_ids) and r.site_id = any(v_sites)), '[]'::jsonb)
      when p_type = 'repair' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', r.id, 'job_no', r.repair_no, 'challan_no', null, 'issued_at', r.sent_at, 'status', r.status,
          'process', 'Machine parts for repair' || coalesce(' · ' || (select code from machines where id = r.machine_id), ''), 'outside', true,
          'to', coalesce((select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = r.party_id),
                         jsonb_build_object('name', r.party_name)),
          'issued_by', (select name from people where id = r.sent_by), 'taken_by', r.taken_by,
          'vehicle_no', r.vehicle_no, 'expected_back', r.expected_back, 'rate', null, 'rate_basis', null, 'notes', r.notes, 'batch_no', null,
          'parts', coalesce((select jsonb_agg(jsonb_build_object('part_name', l.part_name, 'serial', l.serial, 'qty', l.qty, 'problem', l.problem,
                       'back_serial', l.back_serial, 'back_ok', l.back_ok) order by l.part_name) from repair_job_lines l where l.repair_id = r.id), '[]'::jsonb),
          'pieces', '[]'::jsonb) order by r.sent_at)
        from repair_jobs r where r.id = any(p_ids) and r.site_id = any(v_sites) and r.deleted_at is null), '[]'::jsonb)
      else coalesce((select jsonb_agg(jsonb_build_object(
          'id', j.id, 'job_no', j.job_no, 'challan_no', null, 'issued_at', j.issued_at, 'status', j.status,
          'process', 'Polish · ' || case j.side when 'seed' then 'seed side' when 'both' then 'both sides' else 'growth side' end,
          'outside', false,
          'to', (select jsonb_build_object('name', pe.name) from people pe where pe.id = j.issued_to),
          'issued_by', (select name from people where id = j.issued_by), 'taken_by', (select name from people where id = j.issued_to),
          'rate', null, 'rate_basis', null, 'notes', j.notes,
          'batch_no', (select batch_no from batches where id = j.batch_id),
          'pieces', coalesce((select jsonb_agg(jsonb_build_object('piece_no', p.piece_no, 'type', p.piece_type, 'cell_no', p.cell_no,
                       'side', coalesce(p.side, j.side), 'weight', coalesce(s.weight, b.weight), 'length', coalesce(s.length, b.length),
                       'width', coalesce(s.width, b.width), 'height', coalesce(p.height_before, s.height, b.height)) order by p.cell_no, p.piece_no)
                       from polish_job_pieces p
                       left join seeds s on p.piece_type = 'seed' and s.id = p.piece_id
                       left join blocks b on p.piece_type = 'block' and b.id = p.piece_id
                      where p.job_id = j.id), '[]'::jsonb)) order by j.issued_at)
        from polish_jobs j where j.id = any(p_ids) and j.site_id = any(v_sites) and j.deleted_at is null), '[]'::jsonb)
      end);
end $$;
revoke all on function public.process_challan(text, uuid[]) from public;
grant execute on function public.process_challan(text, uuid[]) to authenticated;

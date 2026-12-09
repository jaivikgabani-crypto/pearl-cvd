-- Owner 09-12-2026: "in the challan a barcode to receive those things; and a challan for cylinder issue for refilling
-- and for department transfer".
-- 1. Gas cylinders sent out for refilling and received back (a new, small process): cylinder_refills + lines,
--    outbox actions cylinder.issue / cylinder.receive (right: utility.entry, as for the gas cylinder change).
-- 2. The challan (process_challan, 0080) also for department transfers and cylinders.
-- 3. challan_lookup: a scanned challan number (LJ/0001, PJ/0001, DT/0001, CY/0001) → which job, to open its receive screen.

create table if not exists cylinder_refills (
  id uuid primary key, refill_no text unique not null, site_id uuid not null references sites(id), party_id uuid references parties(id),
  issued_at timestamptz not null, issued_by uuid references people(id), taken_by text, vehicle_no text, notes text,
  status text not null default 'out' check (status in ('out', 'back')),
  received_at timestamptz, received_by uuid references people(id), received_notes text);
select app_std_table('cylinder_refills');
create table if not exists cylinder_refill_lines (
  id uuid primary key default gen_random_uuid(), refill_id uuid not null references cylinder_refills(id) on delete cascade,
  cylinder_type_id uuid not null references cylinder_types(id), qty int not null check (qty > 0), cylinder_nos text, back_qty int);
alter table cylinder_refills enable row level security;
alter table cylinder_refill_lines enable row level security;
drop policy if exists cylinder_refills_read on cylinder_refills;
create policy cylinder_refills_read on cylinder_refills for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists cylinder_refill_lines_read on cylinder_refill_lines;
create policy cylinder_refill_lines_read on cylinder_refill_lines for select to authenticated
  using (exists (select 1 from cylinder_refills r where r.id = refill_id and r.site_id in (select visible_site_ids())));
grant select on cylinder_refills, cylinder_refill_lines to authenticated;

-- send cylinders for refilling: { refill_id, party_id, taken_by, vehicle_no, notes, lines: [{ cylinder_type_id, qty, cylinder_nos }] }
create or replace function cylinder_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := (p->>'refill_id')::uuid; site uuid := (current_device()).site_id; rno text; it jsonb; n int := 0;
begin
  if exists (select 1 from cylinder_refills where id = rid) then return (select jsonb_build_object('refill_no', refill_no) from cylinder_refills where id = rid); end if;
  if site is null then raise exception 'NOT_A_DEVICE'; end if;
  if nullif(p->>'party_id', '') is null then raise exception 'PARTY_REQUIRED (who refills the cylinders)'; end if;
  rno := 'CY/' || lpad(next_number('cylinder_refill')::text, 4, '0');
  insert into cylinder_refills(id, refill_no, site_id, party_id, issued_at, issued_by, taken_by, vehicle_no, notes, device_id)
  values (rid, rno, site, (p->>'party_id')::uuid, p_at, current_person_id(), nullif(trim(p->>'taken_by'), ''), nullif(trim(p->>'vehicle_no'), ''), nullif(trim(p->>'notes'), ''), (current_device()).id);
  for it in select value from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) loop
    if coalesce((it->>'qty')::int, 0) <= 0 then continue; end if;
    insert into cylinder_refill_lines(refill_id, cylinder_type_id, qty, cylinder_nos)
    values (rid, (it->>'cylinder_type_id')::uuid, (it->>'qty')::int, nullif(trim(it->>'cylinder_nos'), ''));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_CYLINDERS (add at least one cylinder)'; end if;
  return jsonb_build_object('refill_id', rid, 'refill_no', rno);
end $$;
revoke all on function cylinder_issue(jsonb, timestamptz) from public, anon, authenticated;

-- cylinders back from refilling: { refill_id, notes, back: { <line id>: qty } } (no back → all came back)
create or replace function cylinder_receive(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r cylinder_refills;
begin
  select * into r from cylinder_refills where id = (p->>'refill_id')::uuid for update;
  if r.id is null or r.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_REFILL'; end if;
  if r.status = 'back' then return jsonb_build_object('refill_no', r.refill_no, 'already', true); end if;
  update cylinder_refill_lines set back_qty = coalesce((p->'back'->>id::text)::int, qty) where refill_id = r.id;
  update cylinder_refills set status = 'back', received_at = p_at, received_by = current_person_id(), received_notes = nullif(trim(p->>'notes'), '') where id = r.id;
  return jsonb_build_object('refill_no', r.refill_no);
end $$;
revoke all on function cylinder_receive(jsonb, timestamptz) from public, anon, authenticated;

-- the cylinder screen: what is out, what came back lately, the cylinder types and the parties
create or replace function cylinder_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('utility.entry') or can('reports.view')) then raise exception 'NOT_ALLOWED: cylinders'; end if;
  return jsonb_build_object(
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by code, name) from cylinder_types where deleted_at is null and capacity is distinct from 'Generator'), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind) order by (kind <> 'supplier'), name) from parties where deleted_at is null and active and kind in ('supplier', 'gas_supplier')), '[]'::jsonb),
    'refills', coalesce((select jsonb_agg(x order by x->>'status' desc, x->>'issued_at' desc) from (
        select jsonb_build_object('id', r.id, 'refill_no', r.refill_no, 'status', r.status, 'issued_at', r.issued_at, 'received_at', r.received_at,
          'party', (select name from parties where id = r.party_id), 'taken_by', r.taken_by, 'vehicle_no', r.vehicle_no, 'notes', r.notes,
          'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'type', ct.name, 'qty', l.qty, 'nos', l.cylinder_nos, 'back', l.back_qty) order by ct.name)
                    from cylinder_refill_lines l join cylinder_types ct on ct.id = l.cylinder_type_id where l.refill_id = r.id), '[]'::jsonb)) x
          from cylinder_refills r where r.site_id = any(v_sites) and r.deleted_at is null and (r.status = 'out' or r.received_at > now() - interval '30 days')) z), '[]'::jsonb));
end $$;
revoke all on function cylinder_board() from public;
grant execute on function cylinder_board() to authenticated;

-- a scanned challan: its number → which job (to open the receive screen)
create or replace function challan_lookup(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c text := upper(trim(p_code)); v_sites uuid[] := array(select visible_site_ids()); r jsonb;
begin
  if c like 'LJ/%' then select jsonb_build_object('type', 'laser', 'id', id, 'open', status <> 'received') into r from laser_jobs where upper(job_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'PJ/%' then select jsonb_build_object('type', 'polish', 'id', id, 'open', status = 'issued') into r from polish_jobs where upper(job_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'DT/%' then select jsonb_build_object('type', 'transfer', 'id', id, 'open', false) into r from dept_transfers where upper(transfer_no) = c and site_id = any(v_sites) and deleted_at is null;
  elsif c like 'CY/%' then select jsonb_build_object('type', 'cylinder', 'id', id, 'open', status = 'out') into r from cylinder_refills where upper(refill_no) = c and site_id = any(v_sites);
  end if;
  return r;
end $$;
revoke all on function challan_lookup(text) from public;
grant execute on function challan_lookup(text) to authenticated;

-- the two new actions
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

-- challan for transfers and cylinders too
create or replace function public.process_challan(p_type text, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('laser.view') or can('polish.work') or can('stock.view') or can('utility.entry') or can('transfer.dept')) then raise exception 'NOT_ALLOWED: challan'; end if;
  if p_type not in ('laser', 'polish', 'transfer', 'cylinder') then raise exception 'BAD_TYPE: %', p_type; end if;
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

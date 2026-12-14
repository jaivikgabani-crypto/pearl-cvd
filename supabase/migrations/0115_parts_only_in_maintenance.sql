-- Owner 14-12-2026: "the software is allowing to send a part for repair even when the machine is in work. That should not be allowed.
-- Only when the machine is in maintenance mode, then and only then a part should be allowed to be repaired or changed."
-- A part change, or a repair sent for a machine, needs that machine in maintenance (state 'down'). Repairs of spare parts (no machine) stay allowed.
-- Same functions as 0083, with that one check added.

create or replace function maintenance_part(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := (p->>'id')::uuid; m machines; mid uuid := nullif(p->>'maintenance_id', '')::uuid; k text := coalesce(nullif(p->>'kind', ''), 'replaced');
begin
  if exists (select 1 from machine_parts_log where id = pid) then return jsonb_build_object('id', pid); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid and site_id = any(array(select visible_site_ids()));
  if m.id is null then raise exception 'UNKNOWN_MACHINE'; end if;
  if coalesce((select state::text from machine_state where machine_id = m.id), '') <> 'down' then raise exception 'NOT_IN_MAINTENANCE (put % in maintenance first)', m.code; end if;
  if nullif(trim(p->>'part_name'), '') is null then raise exception 'PART_REQUIRED (which part / what was changed)'; end if;
  if mid is null then select id into mid from machine_maintenance where machine_id = m.id and ended_at is null and deleted_at is null; end if;
  insert into machine_parts_log(id, site_id, machine_id, maintenance_id, kind, part_name, old_serial, new_serial, note, at, person_id, device_id)
  values (pid, m.site_id, m.id, mid, k, trim(p->>'part_name'), nullif(trim(p->>'old_serial'), ''), nullif(trim(p->>'new_serial'), ''), nullif(trim(p->>'note'), ''),
          p_at, current_person_id(), (current_device()).id);
  return jsonb_build_object('id', pid);
end $$;
revoke all on function maintenance_part(jsonb, timestamptz) from public, anon, authenticated;

create or replace function repair_send(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := (p->>'repair_id')::uuid; site uuid := (current_device()).site_id; mach uuid := nullif(p->>'machine_id', '')::uuid; mid uuid := nullif(p->>'maintenance_id', '')::uuid;
  no text; it jsonb; n int := 0;
begin
  if exists (select 1 from repair_jobs where id = rid) then return (select jsonb_build_object('repair_id', id, 'repair_no', repair_no) from repair_jobs where id = rid); end if;
  if site is null then raise exception 'NOT_A_DEVICE'; end if;
  if nullif(p->>'party_id', '') is null and nullif(trim(p->>'party_name'), '') is null then raise exception 'PARTY_REQUIRED (who repairs it)'; end if;
  if mach is not null and coalesce((select state::text from machine_state where machine_id = mach), '') <> 'down' then
    raise exception 'NOT_IN_MAINTENANCE (put % in maintenance first)', (select code from machines where id = mach); end if;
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

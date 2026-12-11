-- Owner 11-12-2026: "ADD SERIAL NUMBER OF MACHINE PARTS FOR EACH MACHINE, I WILL GIVE YOU EXCEL FOR MACHINE PART, ITS MACHINE
-- NUMBER, SO DATA IS THEIR AND IN CASE OF REPAIR OR PART CHANGED IT CAN BE TRACKED". Excel v10 covers PE01-PE09; PE10-PE21 later.
-- 1. machine_parts: the register, one row per physical part (serial), where it is now: fitted on a machine, at repair, spare, removed.
-- 2. Kept up to date by triggers on the existing maintenance tables, so the 0083 RPC bodies stay as they are:
--    - "Part replaced" (machine_parts_log kind replaced): old serial -> removed (or stays at repair), new serial -> fitted in the same slot.
--    - Repair challan line with a serial -> at repair; marked back -> fitted again (spare when the slot was refilled meanwhile).
-- 3. machine_parts_list(): the register for the maintenance screen. part_history(q): every event for a serial.

create table if not exists machine_parts (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references sites(id), machine_id uuid references machines(id),
  slot text not null,                 -- where it sits on the machine: "H2 MFC", "Plenum PC", "Magnetron head"
  category text, description text, manufacturer text, model text, serial text,
  made text,                          -- Rev / Mfg / Cal. date as written on the label
  calibrated_by text, medium text, rating text, interface text,
  status text not null default 'fitted' check (status in ('fitted', 'at_repair', 'spare', 'removed')),
  since timestamptz not null default now(), note text, source text);
select app_std_table('machine_parts');
create unique index if not exists machine_parts_serial_live on machine_parts(lower(serial))
  where serial is not null and status <> 'removed' and deleted_at is null;
create index if not exists machine_parts_machine on machine_parts(machine_id, slot);
alter table machine_parts enable row level security;
drop policy if exists machine_parts_read on machine_parts;
create policy machine_parts_read on machine_parts for select to authenticated using (site_id in (select visible_site_ids()));
grant select on machine_parts to authenticated;

-- "Part replaced" -> register
create or replace function machine_parts_on_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare o machine_parts; n machine_parts; v_slot text := trim(new.part_name);
begin
  if new.kind <> 'replaced' or new.machine_id is null then return new; end if;
  if new.old_serial is not null then
    select * into o from machine_parts where lower(serial) = lower(new.old_serial) and status <> 'removed' and deleted_at is null;
  end if;
  if o.id is null then  -- no serial typed: the one fitted part in that slot on this machine
    select * into o from machine_parts where machine_id = new.machine_id and status = 'fitted' and deleted_at is null and lower(slot) = lower(v_slot)
      and (select count(*) from machine_parts x where x.machine_id = new.machine_id and x.status = 'fitted' and x.deleted_at is null and lower(x.slot) = lower(v_slot)) = 1;
  end if;
  if o.id is not null then
    v_slot := o.slot;
    if o.status <> 'at_repair' then
      update machine_parts set status = 'removed', since = new.at, note = concat_ws(' · ', note, 'Removed from ' || (select code from machines where id = new.machine_id))
       where id = o.id;
    end if;
  end if;
  if new.new_serial is not null then
    select * into n from machine_parts where lower(serial) = lower(new.new_serial) and status <> 'removed' and deleted_at is null;
    if n.id is not null then
      update machine_parts set machine_id = new.machine_id, site_id = new.site_id, slot = v_slot, status = 'fitted', since = new.at where id = n.id;
    else
      insert into machine_parts(site_id, machine_id, slot, category, description, manufacturer, model, serial, status, since, note, source, device_id)
      values (new.site_id, new.machine_id, v_slot, o.category, o.description, o.manufacturer, o.model, new.new_serial, 'fitted', new.at,
              case when o.id is not null then 'Make / model copied from the part it replaced' end, 'part replaced', new.device_id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists machine_parts_on_log on machine_parts_log;
create trigger machine_parts_on_log after insert on machine_parts_log for each row execute function machine_parts_on_log();

-- repair challan: sent -> at repair
create or replace function machine_parts_on_repair_send() returns trigger
language plpgsql security definer set search_path = public as $$
declare r repair_jobs;
begin
  if new.serial is null then return new; end if;
  select * into r from repair_jobs where id = new.repair_id;
  update machine_parts set status = 'at_repair', since = r.sent_at, note = concat_ws(' · ', note, r.repair_no || ' to ' || coalesce((select name from parties where id = r.party_id), r.party_name))
   where lower(serial) = lower(new.serial) and status <> 'removed' and deleted_at is null;
  return new;
end $$;
drop trigger if exists machine_parts_on_repair_send on repair_job_lines;
create trigger machine_parts_on_repair_send after insert on repair_job_lines for each row execute function machine_parts_on_repair_send();

-- repair back -> fitted again in its slot (spare if the slot was filled meanwhile or it came back not OK); a new serial from the repairer is kept
create or replace function machine_parts_on_repair_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare p machine_parts; r repair_jobs; busy boolean;
begin
  if new.back_ok is null or old.back_ok is not null or new.serial is null then return new; end if;
  select * into p from machine_parts where lower(serial) = lower(new.serial) and status = 'at_repair' and deleted_at is null;
  if p.id is null then return new; end if;
  select * into r from repair_jobs where id = new.repair_id;
  busy := exists (select 1 from machine_parts x where x.machine_id = p.machine_id and lower(x.slot) = lower(p.slot) and x.status = 'fitted' and x.deleted_at is null);
  update machine_parts set status = case when new.back_ok and not busy then 'fitted' else 'spare' end,
         serial = coalesce(new.back_serial, serial), since = coalesce(r.back_at, now()),
         note = concat_ws(' · ', note, 'Back from ' || r.repair_no || case when not new.back_ok then ' (not OK)' else '' end
                || case when new.back_serial is not null and lower(new.back_serial) <> lower(new.serial) then ', was ' || new.serial else '' end)
   where id = p.id;
  return new;
end $$;
drop trigger if exists machine_parts_on_repair_back on repair_job_lines;
create trigger machine_parts_on_repair_back after update of back_ok on repair_job_lines for each row execute function machine_parts_on_repair_back();

-- the register for the maintenance screen (all live parts; removed ones of the last year)
create or replace function machine_parts_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'machine_id', p.machine_id, 'machine', m.code, 'slot', p.slot, 'category', p.category,
      'description', p.description, 'manufacturer', p.manufacturer, 'model', p.model, 'serial', p.serial, 'made', p.made, 'calibrated_by', p.calibrated_by,
      'medium', p.medium, 'rating', p.rating, 'interface', p.interface, 'status', p.status, 'since', p.since, 'note', p.note)
      order by m.code nulls last, p.status <> 'fitted', p.category, p.slot)
    from machine_parts p left join machines m on m.id = p.machine_id
   where p.site_id in (select visible_site_ids()) and p.deleted_at is null and (p.status <> 'removed' or p.since > now() - interval '365 days')), '[]'::jsonb);
end $$;
revoke all on function machine_parts_list() from public;
grant execute on function machine_parts_list() to authenticated;

-- everything that happened to a serial: register, part changes, repairs (spaces ignored: "34 2678 1307" = "3426781307")
create or replace function part_serial_key(t text) returns text language sql immutable as $$ select lower(replace(t, ' ', '')) $$;
create or replace function part_history(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := part_serial_key(trim(p_q)); v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  if length(coalesce(q, '')) < 3 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(e order by e->>'at' desc) from (
    select jsonb_build_object('at', l.at, 'what', case when part_serial_key(l.new_serial) like '%' || q || '%' then 'Fitted' else 'Removed' end,
           'machine', m.code, 'part', l.part_name, 'serial', case when part_serial_key(l.new_serial) like '%' || q || '%' then l.new_serial else l.old_serial end,
           'other', case when part_serial_key(l.new_serial) like '%' || q || '%' then l.old_serial else l.new_serial end,
           'note', l.note, 'by', (select name from people where id = l.person_id)) e
      from machine_parts_log l left join machines m on m.id = l.machine_id
     where l.site_id = any(v_sites) and l.deleted_at is null and l.kind = 'replaced'
       and (part_serial_key(l.old_serial) like '%' || q || '%' or part_serial_key(l.new_serial) like '%' || q || '%')
    union all
    select jsonb_build_object('at', r.sent_at, 'what', 'Sent for repair', 'machine', (select code from machines where id = r.machine_id), 'part', rl.part_name,
           'serial', rl.serial, 'other', null, 'note', concat_ws(' · ', r.repair_no, coalesce((select name from parties where id = r.party_id), r.party_name), rl.problem),
           'by', (select name from people where id = r.sent_by))
      from repair_job_lines rl join repair_jobs r on r.id = rl.repair_id
     where r.site_id = any(v_sites) and r.deleted_at is null and (part_serial_key(rl.serial) like '%' || q || '%' or part_serial_key(rl.back_serial) like '%' || q || '%')
    union all
    select jsonb_build_object('at', r.back_at, 'what', case when rl.back_ok then 'Back from repair' else 'Back from repair (not OK)' end,
           'machine', (select code from machines where id = r.machine_id), 'part', rl.part_name, 'serial', coalesce(rl.back_serial, rl.serial),
           'other', case when lower(rl.back_serial) <> lower(rl.serial) then rl.serial end, 'note', r.repair_no, 'by', (select name from people where id = r.back_by))
      from repair_job_lines rl join repair_jobs r on r.id = rl.repair_id
     where r.site_id = any(v_sites) and r.deleted_at is null and r.status = 'back' and (part_serial_key(rl.serial) like '%' || q || '%' or part_serial_key(rl.back_serial) like '%' || q || '%')
    union all
    select jsonb_build_object('at', p.created_at, 'what', 'In register' || case when p.source like 'Excel%' then ' (' || p.source || ')' else '' end,
           'machine', (select code from machines where id = p.machine_id), 'part', p.slot, 'serial', p.serial, 'other', null,
           'note', concat_ws(' · ', p.manufacturer, p.model), 'by', null)
      from machine_parts p where p.site_id = any(v_sites) and p.deleted_at is null and part_serial_key(p.serial) like '%' || q || '%'
  ) z), '[]'::jsonb);
end $$;
revoke all on function part_history(text) from public;
grant execute on function part_history(text) to authenticated;

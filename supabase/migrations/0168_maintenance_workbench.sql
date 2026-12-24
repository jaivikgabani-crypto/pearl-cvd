-- 0168 · maintenance workbench: work log, blocker and ready time, where every part came from, daily report (owner 24-12-2026)
-- 1. maintenance_logs: what was done on a down machine, what it waits for (blocker) and when it should be ready; the newest blocker and time also stand on
--    machine_maintenance. Photos in `photos` (entity_type maintenance_log).
-- 2. machine_parts_log says where a fitted part came from (spare | machine | repair | new), from / to which machine, and where the old part went. A part taken from
--    another machine writes a second row ('taken') on that machine, and both machines' parts register follow. The machine that GIVES the part may be running;
--    the machine that gets it must be in maintenance, as before (owner 14-12-2026).
-- 3. maintenance_report(day): one factory day (midnight to midnight), printable.
-- Additive: phones on the old version keep logging parts (the source is then read from the register where it is known).

create table if not exists public.maintenance_logs (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), machine_id uuid not null references public.machines(id),
  maintenance_id uuid references public.machine_maintenance(id), at timestamptz not null, person_id uuid references public.people(id),
  work text, blocker text, expected_at timestamptz);
comment on table public.maintenance_logs is 'Work log of a machine in maintenance. blocker: what it waits for at that moment ('''' = nothing any more, null = not said) · expected_at: when it should be ready';
create index if not exists maintenance_logs_job on public.maintenance_logs(maintenance_id, at desc);
create index if not exists maintenance_logs_at on public.maintenance_logs(site_id, at);
do $$ begin
  perform app_std_table('public.maintenance_logs');
  alter table public.maintenance_logs enable row level security;
  drop policy if exists maintenance_logs_read on public.maintenance_logs;
  create policy maintenance_logs_read on public.maintenance_logs for select to authenticated using (site_id in (select visible_site_ids()));
  revoke all on public.maintenance_logs from anon, authenticated; grant select on public.maintenance_logs to authenticated;
end $$;
alter table public.machine_maintenance add column if not exists blocker text, add column if not exists expected_at timestamptz;

alter table public.machine_parts_log add column if not exists source text, add column if not exists other_machine_id uuid references public.machines(id),
  add column if not exists old_to text, add column if not exists part_id uuid, add column if not exists old_part_id uuid, add column if not exists data jsonb not null default '{}'::jsonb;
comment on column public.machine_parts_log.source is 'where the fitted part came from: spare | machine (other_machine_id) | repair | new; null = not said (old phones)';
comment on column public.machine_parts_log.old_to is 'where the part that came out went: removed | spare | donor (fitted on other_machine_id)';
do $$ begin
  alter table public.machine_parts_log drop constraint if exists machine_parts_log_kind_check;
  alter table public.machine_parts_log add constraint machine_parts_log_kind_check check (kind in ('replaced', 'change', 'taken'));
  alter table public.machine_parts_log drop constraint if exists machine_parts_log_source_check;
  alter table public.machine_parts_log add constraint machine_parts_log_source_check check (source in ('spare', 'machine', 'repair', 'new'));
  alter table public.machine_parts_log drop constraint if exists machine_parts_log_old_to_check;
  alter table public.machine_parts_log add constraint machine_parts_log_old_to_check check (old_to in ('removed', 'spare', 'donor'));
end $$;

-- a part that came back repaired and waits as a spare
create or replace function public.part_is_repaired(p_serial text) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select p_serial is not null and exists (select 1 from repair_job_lines l join repair_jobs r on r.id = l.repair_id
    where r.deleted_at is null and l.back_ok and lower(coalesce(l.back_serial, l.serial)) = lower(p_serial)) $function$;

-- work log: what was done, what it waits for, when it should be ready
create or replace function public.maintenance_log_add(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare lid uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()); m machines; mm machine_maintenance; w text := nullif(trim(p->>'work'), ''); b text := trim(p->>'blocker'); e timestamptz := nullif(p->>'expected_at', '')::timestamptz;
begin
  if exists (select 1 from maintenance_logs where id = lid) then return jsonb_build_object('id', lid); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid and site_id = any(array(select visible_site_ids()));
  if m.id is null then raise exception 'UNKNOWN_MACHINE'; end if;
  select * into mm from machine_maintenance where machine_id = m.id and ended_at is null and deleted_at is null for update;
  if mm.id is null then raise exception 'NOT_IN_MAINTENANCE (put % in maintenance first)', m.code; end if;
  if w is null and b is null and e is null and coalesce(jsonb_array_length(p->'photos'), 0) = 0 then raise exception 'NOTHING_TO_SAVE (write what was done, what it waits for or when it is ready)'; end if;
  insert into maintenance_logs(id, site_id, machine_id, maintenance_id, at, person_id, work, blocker, expected_at, device_id)
  values (lid, m.site_id, m.id, mm.id, greatest(p_at, mm.started_at), current_person_id(), w, b, e, (current_device()).id);
  perform floor_add_photos(p->'photos', m.site_id, 'maintenance_log', lid, 'work');
  -- the newest word counts; one that arrives late does not overwrite it
  if not exists (select 1 from maintenance_logs x where x.maintenance_id = mm.id and x.deleted_at is null and x.id <> lid and x.at > p_at and x.blocker is not null) and b is not null then
    update machine_maintenance set blocker = nullif(b, '') where id = mm.id; end if;
  if not exists (select 1 from maintenance_logs x where x.maintenance_id = mm.id and x.deleted_at is null and x.id <> lid and x.at > p_at and x.expected_at is not null) and e is not null then
    update machine_maintenance set expected_at = e where id = mm.id; end if;
  return jsonb_build_object('id', lid, 'mt_no', mm.mt_no);
end $function$;

create or replace function public.maintenance_log_json(l maintenance_logs) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', l.id, 'machine_id', l.machine_id, 'maintenance_id', l.maintenance_id, 'at', l.at, 'by', (select name from people where id = l.person_id), 'work', l.work, 'blocker', l.blocker,
    'expected_at', l.expected_at, 'photos', coalesce((select jsonb_agg(ph.storage_path order by ph.taken_at, ph.id) from photos ph where ph.entity_type = 'maintenance_log' and ph.entity_id = l.id and ph.deleted_at is null), '[]'::jsonb)) $function$;

-- what a down machine is waiting for, for the board and the machine page
create or replace function public.maintenance_now(p_machine uuid) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', mm.id, 'mt_no', mm.mt_no, 'started_at', mm.started_at, 'reason', maintenance_reason_label(mm.reason_code), 'note', mm.reason, 'blocker', mm.blocker, 'expected_at', mm.expected_at,
    'last', (select jsonb_build_object('at', l.at, 'by', pe.name, 'work', l.work) from maintenance_logs l left join people pe on pe.id = l.person_id
              where l.maintenance_id = mm.id and l.deleted_at is null and l.work is not null order by l.at desc limit 1))
    from machine_maintenance mm where mm.machine_id = p_machine and mm.ended_at is null and mm.deleted_at is null order by mm.started_at desc limit 1 $function$;

-- places that gave their part away and have nothing fitted there since
create or replace function public.parts_missing() returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('machine_id', z.machine_id, 'machine', z.code, 'slot', z.part_name, 'serial', z.old_serial, 'at', z.at, 'to', z.to_code) order by z.at desc), '[]'::jsonb) from (
    select distinct on (l.machine_id, lower(l.part_name)) l.machine_id, m.code, l.part_name, l.old_serial, l.new_serial, l.at, o.code to_code
      from machine_parts_log l join machines m on m.id = l.machine_id left join machines o on o.id = l.other_machine_id
     where l.kind = 'taken' and l.deleted_at is null and l.site_id = any(array(select visible_site_ids())) order by l.machine_id, lower(l.part_name), l.at desc) z
   where z.new_serial is null and not exists (select 1 from machine_parts p where p.machine_id = z.machine_id and lower(p.slot) = lower(z.part_name) and p.status = 'fitted' and p.deleted_at is null) $function$;

-- a part replaced (with where the new one came from and where the old one went) or any other change
create or replace function public.maintenance_part(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare pid uuid := (p->>'id')::uuid; m machines; d machines; mid uuid := nullif(p->>'maintenance_id', '')::uuid; k text := coalesce(nullif(p->>'kind', ''), 'replaced');
  src text := nullif(p->>'source', ''); goes text := nullif(p->>'old_to', ''); n machine_parts; o machine_parts; v_new text := nullif(trim(p->>'new_serial'), ''); v_old text := nullif(trim(p->>'old_serial'), ''); extra jsonb;
begin
  if exists (select 1 from machine_parts_log where id = pid) then return jsonb_build_object('id', pid); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid and site_id = any(array(select visible_site_ids()));
  if m.id is null then raise exception 'UNKNOWN_MACHINE'; end if;
  if coalesce((select state::text from machine_state where machine_id = m.id), '') <> 'down' then raise exception 'NOT_IN_MAINTENANCE (put % in maintenance first)', m.code; end if;
  if nullif(trim(p->>'part_name'), '') is null then raise exception 'PART_REQUIRED (which part / what was changed)'; end if;
  if k not in ('replaced', 'change') then raise exception 'PART_REQUIRED (which part / what was changed)'; end if;
  if mid is null then select id into mid from machine_maintenance where machine_id = m.id and ended_at is null and deleted_at is null; end if;
  extra := jsonb_strip_nulls(jsonb_build_object('make', nullif(trim(p->>'make'), ''), 'model', nullif(trim(p->>'model'), ''), 'rating', nullif(trim(p->>'rating'), ''), 'supplier', nullif(trim(p->>'supplier'), ''), 'cost', nullif(p->>'cost', '')::numeric));
  if k = 'replaced' then
    -- the part that goes in: picked from the register, or found by its serial
    if nullif(p->>'part_id', '') is not null then
      select * into n from machine_parts where id = (p->>'part_id')::uuid and site_id = m.site_id and deleted_at is null and status <> 'removed' for update;
      if n.id is null then raise exception 'PART_NOT_FOUND (this part is no longer in the register, open the page again)'; end if;
      v_new := n.serial;
    elsif v_new is not null then
      select * into n from machine_parts where lower(serial) = lower(v_new) and status <> 'removed' and deleted_at is null for update;
    end if;
    if n.id is not null and n.machine_id = m.id and n.status = 'fitted' then raise exception 'PART_ALREADY_HERE (% % is fitted on % already)', n.slot, coalesce(n.serial, ''), m.code; end if;
    if src = 'machine' then
      select * into d from machines where id = coalesce(nullif(p->>'donor_machine_id', '')::uuid, case when n.status = 'fitted' then n.machine_id end) and site_id = m.site_id;
      if d.id is null then raise exception 'DONOR_REQUIRED (which machine did the part come from)'; end if;
      if d.id = m.id then raise exception 'DONOR_REQUIRED (the part must come from another machine)'; end if;
      if n.id is not null and not (n.status = 'fitted' and n.machine_id = d.id) then raise exception 'PART_NOT_THERE (% % is not fitted on %)', n.slot, coalesce(n.serial, ''), d.code; end if;
    elsif n.id is not null and n.status = 'fitted' and n.machine_id is not null then
      if src is not null then raise exception 'PART_ON_OTHER_MACHINE (% is fitted on %: choose "Another machine")', n.serial, (select code from machines where id = n.machine_id); end if;
      src := 'machine'; select * into d from machines where id = n.machine_id;       -- a phone on the old version typed the serial of another machine's part
    elsif n.id is not null and n.status = 'at_repair' and src is not null then
      raise exception 'PART_AT_REPAIR (% is still out for repair: receive it back first)', coalesce(n.serial, n.slot);
    elsif n.id is not null and src is null and n.status = 'spare' then src := case when part_is_repaired(n.serial) then 'repair' else 'spare' end;
    end if;
    -- the part that comes out
    if nullif(p->>'old_part_id', '') is not null then
      select * into o from machine_parts where id = (p->>'old_part_id')::uuid and machine_id = m.id and status = 'fitted' and deleted_at is null for update;
      if o.id is null then raise exception 'PART_NOT_FOUND (the old part is no longer fitted here, open the page again)'; end if;
      v_old := o.serial;
    end if;
    if goes = 'donor' and d.id is null then raise exception 'DONOR_REQUIRED (which machine gets the old part)'; end if;
  end if;
  insert into machine_parts_log(id, site_id, machine_id, maintenance_id, kind, part_name, old_serial, new_serial, note, at, person_id, device_id, source, other_machine_id, old_to, part_id, old_part_id, data)
  values (pid, m.site_id, m.id, mid, k, coalesce(o.slot, trim(p->>'part_name')), v_old, v_new, nullif(trim(p->>'note'), ''), p_at, current_person_id(), (current_device()).id,
          case when k = 'replaced' then src end, d.id, case when k = 'replaced' and (o.id is not null or v_old is not null) then coalesce(goes, 'removed') end, n.id, o.id, extra);
  if d.id is not null then
    insert into machine_parts_log(id, site_id, machine_id, maintenance_id, kind, part_name, old_serial, new_serial, note, at, person_id, device_id, other_machine_id, data)
    values (md5(pid::text || 'donor')::uuid, d.site_id, d.id, (select id from machine_maintenance where machine_id = d.id and ended_at is null and deleted_at is null), 'taken', coalesce(n.slot, o.slot, trim(p->>'part_name')), v_new,
            case when goes = 'donor' then v_old end, 'Taken for ' || m.code || case when goes = 'donor' then ', the old part of ' || m.code || ' fitted here' else '' end, p_at, current_person_id(), (current_device()).id, m.id,
            jsonb_build_object('pair', pid, 'while', (select state from machine_state where machine_id = d.id)))
    on conflict (id) do nothing;
  end if;
  return jsonb_build_object('id', pid, 'source', src, 'donor', d.code);
end $function$;

-- the parts register follows every logged part (0105): the one that comes out, the one that goes in, and the machine that gave it
create or replace function public.machine_parts_on_log() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare o machine_parts; n machine_parts; v_slot text := trim(new.part_name); v_here text := (select code from machines where id = new.machine_id); v_from text; v_from_slot text;
begin
  if new.kind <> 'replaced' or new.machine_id is null then return new; end if;
  if new.old_part_id is not null then select * into o from machine_parts where id = new.old_part_id and deleted_at is null;
  elsif new.old_serial is not null then
    select * into o from machine_parts where lower(serial) = lower(new.old_serial) and status <> 'removed' and deleted_at is null;
  end if;
  if o.id is null then  -- no serial typed: the one fitted part in that slot on this machine
    select * into o from machine_parts where machine_id = new.machine_id and status = 'fitted' and deleted_at is null and lower(slot) = lower(v_slot)
      and (select count(*) from machine_parts x where x.machine_id = new.machine_id and x.status = 'fitted' and x.deleted_at is null and lower(x.slot) = lower(v_slot)) = 1;
  end if;
  if o.id is not null then v_slot := o.slot; end if;
  if new.part_id is not null then select * into n from machine_parts where id = new.part_id and deleted_at is null;
  elsif new.new_serial is not null then select * into n from machine_parts where lower(serial) = lower(new.new_serial) and status <> 'removed' and deleted_at is null; end if;
  v_from := (select code from machines where id = coalesce(new.other_machine_id, case when n.status = 'fitted' then n.machine_id end)); v_from_slot := coalesce(n.slot, v_slot);
  if o.id is not null and o.status <> 'at_repair' then
    if new.old_to = 'donor' and new.other_machine_id is not null then
      update machine_parts set machine_id = new.other_machine_id, slot = v_from_slot, status = 'fitted', since = new.at, note = concat_ws(' · ', note, 'Moved from ' || v_here || ' to ' || v_from) where id = o.id;
    elsif new.old_to = 'spare' then
      update machine_parts set machine_id = null, status = 'spare', since = new.at, note = concat_ws(' · ', note, 'Spare, taken off ' || v_here) where id = o.id;
    else
      update machine_parts set status = 'removed', since = new.at, note = concat_ws(' · ', note, 'Removed from ' || v_here) where id = o.id;
    end if;
  end if;
  if n.id is not null then
    update machine_parts set machine_id = new.machine_id, site_id = new.site_id, slot = v_slot, status = 'fitted', since = new.at,
           note = concat_ws(' · ', note, case when v_from is not null and v_from <> v_here then 'Moved from ' || v_from || ' to ' || v_here when n.status = 'spare' then 'From spare stock to ' || v_here end) where id = n.id;
  elsif new.new_serial is not null then
    insert into machine_parts(site_id, machine_id, slot, category, description, manufacturer, model, rating, serial, status, since, note, source, device_id)
    values (new.site_id, new.machine_id, v_slot, o.category, o.description, coalesce(new.data->>'make', o.manufacturer), coalesce(new.data->>'model', o.model), new.data->>'rating', new.new_serial, 'fitted', new.at,
            concat_ws(' · ', case new.source when 'new' then 'New purchase' || coalesce(' from ' || (new.data->>'supplier'), '') when 'machine' then 'From ' || v_from when 'spare' then 'From spare stock' when 'repair' then 'Back from repair' end,
              case when o.id is not null and new.data->>'model' is null and o.model is not null then 'Make / model copied from the part it replaced' end), 'part replaced', new.device_id);
  end if;
  return new;
end $function$;

create or replace function public.maintenance_board(p_days integer DEFAULT 90)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
          'started_at', mm.started_at, 'ended_at', mm.ended_at, 'end_note', mm.end_note, 'blocker', mm.blocker, 'expected_at', mm.expected_at,
          'hours', round((extract(epoch from coalesce(mm.ended_at, now()) - mm.started_at) / 3600.0)::numeric, 1),
          'started_by', (select name from people where id = mm.started_by), 'ended_by', (select name from people where id = mm.ended_by)) x
          from machine_maintenance mm join machines m on m.id = mm.machine_id
         where mm.site_id = any(v_sites) and mm.deleted_at is null and (mm.ended_at is null or mm.ended_at > v_since)) z), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'machine_id', l.machine_id, 'machine', m.code, 'maintenance_id', l.maintenance_id, 'kind', l.kind,
          'part_name', l.part_name, 'old_serial', l.old_serial, 'new_serial', l.new_serial, 'note', l.note, 'at', l.at, 'source', l.source, 'other_machine', (select code from machines where id = l.other_machine_id), 'old_to', l.old_to, 'data', l.data,
          'by', (select name from people where id = l.person_id)) order by l.at desc)
        from machine_parts_log l left join machines m on m.id = l.machine_id where l.site_id = any(v_sites) and l.deleted_at is null and l.at > v_since), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(maintenance_log_json(l) || jsonb_build_object('machine', (select code from machines where id = l.machine_id)) order by l.at desc)
        from maintenance_logs l where l.site_id = any(v_sites) and l.deleted_at is null and (l.at > v_since or exists (select 1 from machine_maintenance mm where mm.id = l.maintenance_id and mm.ended_at is null))), '[]'::jsonb),
    'missing', parts_missing(),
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
end $function$;

create or replace function public.machine_parts_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'machine_id', p.machine_id, 'machine', m.code, 'slot', p.slot, 'category', p.category,
      'description', p.description, 'manufacturer', p.manufacturer, 'model', p.model, 'serial', p.serial, 'made', p.made, 'calibrated_by', p.calibrated_by,
      'medium', p.medium, 'rating', p.rating, 'interface', p.interface, 'status', p.status, 'since', p.since, 'note', p.note, 'repaired', case when p.status = 'spare' then part_is_repaired(p.serial) end)
      order by m.code nulls last, p.status <> 'fitted', p.category, p.slot)
    from machine_parts p left join machines m on m.id = p.machine_id
   where p.site_id in (select visible_site_ids()) and p.deleted_at is null and (p.status <> 'removed' or p.since > now() - interval '365 days')), '[]'::jsonb);
end $function$;

create or replace function public.part_history(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q text := part_serial_key(trim(p_q)); v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  if length(coalesce(q, '')) < 3 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(e order by e->>'at' desc) from (
    select jsonb_build_object('at', l.at, 'what', case when part_serial_key(l.new_serial) like '%' || q || '%' then 'Fitted' else 'Removed' end,
           'machine', m.code, 'part', l.part_name, 'serial', case when part_serial_key(l.new_serial) like '%' || q || '%' then l.new_serial else l.old_serial end,
           'other', case when part_serial_key(l.new_serial) like '%' || q || '%' then l.old_serial else l.new_serial end,
           'note', concat_ws(' · ', case l.source when 'machine' then 'taken from ' || (select code from machines where id = l.other_machine_id) when 'spare' then 'from spare stock' when 'repair' then 'back from repair' when 'new' then 'new purchase' end,
             case when part_serial_key(l.new_serial) like '%' || q || '%' then null when l.old_to = 'spare' then 'to spare stock' when l.old_to = 'donor' then 'now on ' || (select code from machines where id = l.other_machine_id) end, l.note),
           'by', (select name from people where id = l.person_id)) e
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
end $function$;

create or replace function public.floor_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_signed', (select coalesce(jsonb_agg(jsonb_build_object('step_no', rs.step_no, 'at', rs.done_at, 'by', pe.name) order by rs.done_at desc), '[]'::jsonb)
                             from checklist_run_steps rs left join people pe on pe.id = rs.done_by where rs.run_id = s.checklist_run_id and rs.deleted_at is null),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', floor_batch_json(s.batch_id), 'prep', case when s.cycle_id is null then jsonb_build_object('stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'batch_id', cs.batch_id, 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs  where cs.machine_id = m.id and cs.cycle_id is null and cs.deleted_at is null and cs.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity')),'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t  where t.machine_id = m.id and t.cycle_id is null and t.deleted_at is null and t.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity'))) end,
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'start_at', c.start_at, 'input_type', c.input_type, 'shutdown_at', c.shutdown_at, 'shutdown_reason_id', c.shutdown_reason_id, 'shutdown_note', c.shutdown_note, 'deposition_hours', cycle_deposition_hours(c.id), 'segments', (select coalesce(jsonb_agg(jsonb_build_object('seq', sg.seq, 'start_at', sg.start_at, 'end_at', sg.end_at, 'end_reason', sg.end_reason, 'note', sg.note) order by sg.seq), '[]'::jsonb) from cycle_segments sg where sg.cycle_id = c.id), 'stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs where cs.cycle_id = c.id and cs.deleted_at is null), 'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t where t.cycle_id = c.id and t.deleted_at is null), 'latest_defect', (select jsonb_build_object('at', dr.at, 'defects', dr.defects, 'events', dr.events, 'note', dr.note) from defect_reports dr where dr.cycle_id = c.id order by dr.at desc limit 1),
                     -- up to 8 different remarks that name a defect, serious words first, so a newer "ok" reading never hides an older crack
                     'defect_remarks', (select coalesce(jsonb_agg(jsonb_build_object('at', q.at, 'remark', q.remark) order by q.at desc), '[]'::jsonb) from (
                        select max(rr.taken_at) at, trim(rr.remark) remark from readings rr
                         where rr.machine_id = m.id and rr.taken_at >= c.start_at and rr.deleted_at is null and coalesce(rr.cycle_id, c.id) = c.id
                           and rr.remark ~* 'crack|break|broken|mov|heat|hot|arc|trip|dot|grit|inclusion|cloud|poly|rim|dull|red|brown|black|flicker|unstable'
                         group by trim(rr.remark) order by (trim(rr.remark) ~* 'crack|break|broken|mov|heat|hot|arc|trip') desc, max(rr.taken_at) desc limit 8) q),
                     -- every defect report of this cycle by piece (cell id), and what was marked "not there" (0153)
                     'defect_log', (select coalesce(jsonb_agg(jsonb_build_object('id', dr.id, 'at', dr.at, 'by', pe.name, 'defects', dr.defects, 'cells', dr.defect_cell_ids, 'note', dr.note) order by dr.at), '[]'::jsonb)
                                      from defect_reports dr left join people pe on pe.id = dr.person_id where dr.cycle_id = c.id and dr.deleted_at is null and (dr.defects <> '{}'::jsonb or dr.defect_cell_ids <> '{}'::jsonb)),
                     'defect_clears', (select coalesce(jsonb_agg(jsonb_build_object('cell_id', dc.cell_id, 'defect', dc.defect, 'at', dc.at, 'by', pe.name, 'note', dc.note) order by dc.at), '[]'::jsonb)
                                         from defect_clears dc left join people pe on pe.id = dc.person_id where dc.cycle_id = c.id and dc.deleted_at is null),
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', coalesce(c.weight_entering, case when c.input_type = 'batch' then /* rule of batch_weight_now() */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = c.batch_id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = c.batch_id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               /* 0160 */ (select nullif(greatest(b0.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b0.id and held_at_cycle is not null), 0), 0), 0)
                  from batches b0 where b0.id = c.batch_id and not exists (select 1 from cycles x where x.batch_id = b0.id and x.status = 'completed' and x.deleted_at is null)),
               (select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end))
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', run_seq_max(m.id),
        'maintenance', case when s.state = 'down' then maintenance_now(m.id) end,
        'handover', case when s.state = 'operational' and s.cycle_id is not null then machine_handover(s.cycle_id) end,
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    -- batches not growing right now: new ones (never started) and ones waiting for their next cycle
    'batches', coalesce((select jsonb_agg(floor_batch_json(b.id) || jsonb_build_object('final', b.status = 'completed', 'held_by', (select mm.code from machine_state ms join machines mm on mm.id = ms.machine_id where ms.batch_id = b.id limit 1))
                  order by b.loaded_at desc)
                from batches b where (b.status in ('loaded','growing') or (b.status = 'completed' and (exists (select 1 from cycles fc join chocolates fch on fch.id = fc.output_chocolate_id where fc.batch_id = b.id and fc.status = 'completed' and fc.deleted_at is null and fch.status in ('available', 'at_laser') and fc.cycle_no = (select max(fc2.cycle_no) from cycles fc2 where fc2.batch_id = b.id and fc2.status = 'completed' and fc2.deleted_at is null)) or exists (select 1 from laser_jobs lj where lj.batch_id = b.id and lj.status = 'issued' and lj.deleted_at is null) or exists (select 1 from polish_jobs pj where pj.batch_id = b.id and pj.status = 'issued' and pj.deleted_at is null)))) and b.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  -- hide old IMPORTED (Kodllin) batches never closed: app batches always show, however long they wait between cycles (PE17 waited 32 and 44 days)
                  and (b.kodllin_id is null or b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  -- a chocolate cut into blocks (used up) ends the batch; a chocolate SEPARATED into its pieces (output = pieces) does not
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))), '[]'::jsonb),
    'final_requests', final_requests(),
    'recipes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from recipes where deleted_at is null), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code,
                  'uses', (select count(*) from cycles c where c.end_reason_id = r.id and c.end_at > now() - interval '60 days')) order by r.name)
                from closure_reasons r where r.active), '[]'::jsonb),
    'checklist_steps', coalesce((select jsonb_agg(jsonb_build_object('step_no', cs.step_no, 'title', cs.title) order by cs.step_no)
                from checklist_steps cs join checklist_templates t on t.id = cs.template_id
                where t.name = 'Machine Cleaning' and t.active and (t.site_id = (current_device()).site_id or t.site_id is null)), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb),
    'molies', coalesce((select jsonb_agg(jsonb_build_object('id', mo.id, 'moly_no', mo.moly_no, 'kind', t.kind, 'diameter', t.diameter,
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code, 'was_used', case when mo.status = 'in_use' then true end) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.site_id = any(array(select visible_site_ids())) and moly_is_free(mo.id)), '[]'::jsonb)
  )
$function$;

create or replace function public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'defect.report' then
    r := defect_report(p, p_at);
    if jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then update defect_reports set plans = p->'plans' where id = (r->>'report_id')::uuid; end if;
    perform run_plans_save(c, p, p_at, null, (r->>'report_id')::uuid) from defect_reports d join cycles c on c.id = d.cycle_id where d.id = (r->>'report_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    return r;
  end if;
  if p_kind in ('plan.add', 'plan.close', 'handover.seen') then return run_handover_act(p_kind, p, p_at); end if;
  if p_kind = 'cycle.shutdown' then
    r := cycle_shutdown(p, p_at);
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
    return r;
  end if;
  if p_kind = 'cycle.stage' then return cycle_stage_add(p, p_at); end if;
  if p_kind = 'leak.test' then return cycle_leak_test(p, p_at); end if;
  if p_kind = 'cycle.stop' then return cycle_stop(p, p_at); end if;
  if p_kind = 'cycle.resume' then return cycle_resume(p, p_at); end if;
  if p_kind = 'cycle.reopen' then return cycle_reopen(p, p_at); end if;
  if p_kind = 'cycle.laser_plan' then return cycle_laser_plan(p, p_at); end if;
  if p_kind = 'packet.split' then return packet_split(p, p_at); end if;
  if p_kind = 'heat.round' then return heat_round(p, p_at); end if;
  if p_kind = 'admin.override' then return admin_override(p, p_at); end if;
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then r := laser_receive_separate(p, p_at); return r || laser_separate_packet(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'hold.decide' then return hold_decide(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'batch.pieces' then return batch_pieces(p, p_at); end if;
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'box.create' then return box_create(p, p_at); end if;
  if p_kind = 'box.put' then return box_put(p, p_at); end if;
  if p_kind = 'box.take' then return box_take(p, p_at); end if;
  if p_kind = 'box.edit' then return box_edit(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'recipe.change' then return recipe_change(p, p_at); end if;
  if p_kind = 'cycle.start_time' then return cycle_start_time(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'maintenance.log' then return maintenance_log_add(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'reading.add' then
    if nullif(trim(p->>'observation'), '') is not null or nullif(p->>'plan', '') is not null then
      update readings set observation = nullif(trim(p->>'observation'), ''), plan = nullif(p->>'plan', ''), plan_hours = nullif(p->>'plan_hours', '')::numeric,
             obs_tags = case when jsonb_typeof(p->'obs_tags') = 'array' then array(select jsonb_array_elements_text(p->'obs_tags')) end,
             plans = case when jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then p->'plans' end
       where id = (p->>'reading_id')::uuid;
    end if;
    perform run_plans_close(rd.cycle_id, p->'plans_close', p_at, signer_of(p)), run_plans_save(c, p, rd.taken_at, rd.id)
       from readings rd join cycles c on c.id = rd.cycle_id where rd.id = (p->>'reading_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    -- a parameter plan is done once a reading shows the value
    update run_plans r2 set closed_at = rd.taken_at, closed_by = signer_of(p), closed_how = 'done' from readings rd
     where rd.id = (p->>'reading_id')::uuid and r2.cycle_id = rd.cycle_id and r2.kind = 'param' and r2.closed_at is null and r2.at < rd.taken_at and r2.data->>'to' ~ '^[0-9.]+$'
       and (to_jsonb(rd)->>(r2.data->>'param'))::numeric = (r2.data->>'to')::numeric;
  end if;
  if p_kind = 'cycle.end' then   -- ended without a shutdown first
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
  end if;
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage' when 'hold.decide' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

-- one factory day on paper: every machine that was down, what was done, parts, repairs
create or replace function public.maintenance_report(p_day date) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_sites uuid[] := array(select visible_site_ids()); t0 timestamptz := p_day::timestamp at time zone 'Asia/Kolkata'; t1 timestamptz := (p_day + 1)::timestamp at time zone 'Asia/Kolkata'; z timestamptz := least(t1, now());
begin
  if not (can('machines.view') or can('machine.maintenance') or can('reports.view')) then raise exception 'NOT_ALLOWED: maintenance'; end if;
  return jsonb_build_object('day', p_day, 'site', (select jsonb_build_object('name', s.name, 'company', c.legal_name) from sites s left join companies c on c.id = s.company_id where s.id = v_sites[1]),
    'machines', coalesce((select jsonb_agg(x order by x->>'code', x->>'started_at') from (
      select jsonb_build_object('code', m.code, 'mt_no', mm.mt_no, 'reason', maintenance_reason_label(mm.reason_code), 'note', mm.reason, 'started_at', mm.started_at, 'started_by', (select name from people where id = mm.started_by),
        'ended_at', case when mm.ended_at < t1 then mm.ended_at end, 'ended_by', case when mm.ended_at < t1 then (select name from people where id = mm.ended_by) end, 'end_note', case when mm.ended_at < t1 then mm.end_note end,
        'hours_day', round((extract(epoch from least(coalesce(mm.ended_at, z), z) - greatest(mm.started_at, t0)) / 3600.0)::numeric, 1),
        'hours_all', round((extract(epoch from least(coalesce(mm.ended_at, z), z) - mm.started_at) / 3600.0)::numeric, 1),
        'blocker', (select nullif(l.blocker, '') from maintenance_logs l where l.maintenance_id = mm.id and l.deleted_at is null and l.blocker is not null and l.at < t1 order by l.at desc limit 1),
        'expected_at', (select l.expected_at from maintenance_logs l where l.maintenance_id = mm.id and l.deleted_at is null and l.expected_at is not null and l.at < t1 order by l.at desc limit 1),
        'logs', coalesce((select jsonb_agg(maintenance_log_json(l) order by l.at) from maintenance_logs l where l.maintenance_id = mm.id and l.deleted_at is null and l.at >= t0 and l.at < t1), '[]'::jsonb)) x
        from machine_maintenance mm join machines m on m.id = mm.machine_id
       where mm.site_id = any(v_sites) and mm.deleted_at is null and mm.started_at < z and coalesce(mm.ended_at, z) > t0) y), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'by', (select name from people where id = l.person_id), 'machine', m.code, 'kind', l.kind, 'part_name', l.part_name, 'old_serial', l.old_serial, 'new_serial', l.new_serial,
          'source', l.source, 'other_machine', (select code from machines where id = l.other_machine_id), 'old_to', l.old_to, 'note', l.note, 'data', l.data) order by l.at)
        from machine_parts_log l left join machines m on m.id = l.machine_id where l.site_id = any(v_sites) and l.deleted_at is null and l.at >= t0 and l.at < t1), '[]'::jsonb),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object('repair_no', r.repair_no, 'what', case when r.sent_at >= t0 and r.sent_at < t1 then 'sent' else 'back' end, 'party', coalesce((select name from parties where id = r.party_id), r.party_name),
          'machine', (select code from machines where id = r.machine_id), 'at', case when r.sent_at >= t0 and r.sent_at < t1 then r.sent_at else r.back_at end, 'cost', r.cost,
          'lines', (select jsonb_agg(jsonb_build_object('part_name', l.part_name, 'serial', l.serial, 'qty', l.qty, 'problem', l.problem, 'back_ok', l.back_ok) order by l.part_name) from repair_job_lines l where l.repair_id = r.id)) order by r.sent_at)
        from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and ((r.sent_at >= t0 and r.sent_at < t1) or (r.back_at >= t0 and r.back_at < t1))), '[]'::jsonb),
    'out', (select count(*) from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and r.sent_at < t1 and (r.back_at is null or r.back_at >= t1)));
end $function$;

do $$ declare f text; begin
  foreach f in array array['maintenance_log_add(jsonb, timestamptz)', 'maintenance_log_json(maintenance_logs)', 'maintenance_now(uuid)', 'parts_missing()', 'part_is_repaired(text)', 'maintenance_report(date)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.maintenance_report(date) to authenticated;
end $$;

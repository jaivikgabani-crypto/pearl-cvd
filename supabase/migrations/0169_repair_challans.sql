-- 0169 · repair challans: a machine and a part per line, parts that come back one by one, our own challan number (owner 24-12-2026)
-- 1. repair_jobs.challan_no: the running number of the paper challan book, from 147; a number used on paper in between can be typed. RP/0001 … stays the job number.
-- 2. repair_job_lines: machine, part of the register, model, range, value; and for each line when it came back, where it went (machine | spare | scrap), cost, note.
--    A job is 'back' only when every line is back; until then it stays 'out' (phones on the old version read it the same way).
-- 3. A part goes out from spare stock or any machine. A part that is still FITTED goes out only while its machine is in maintenance (owner 14-12-2026).
-- 4. companies: e-mail, contact and who signs, for the foot of the challan (typed in Admin → Site; never in the code).
-- Additive: old phones keep sending and receiving whole repairs.

alter table public.repair_jobs add column if not exists challan_no int;
create unique index if not exists repair_jobs_challan_no on public.repair_jobs(site_id, challan_no) where challan_no is not null and deleted_at is null;
alter table public.repair_job_lines add column if not exists line_no int, add column if not exists machine_id uuid references public.machines(id), add column if not exists machine_part_id uuid references public.machine_parts(id),
  add column if not exists make text, add column if not exists model text, add column if not exists rating text, add column if not exists value numeric,
  add column if not exists returned_at timestamptz, add column if not exists returned_by uuid references public.people(id), add column if not exists back_to text, add column if not exists back_machine_id uuid references public.machines(id),
  add column if not exists back_cost numeric, add column if not exists back_note text;
do $$ begin
  alter table public.repair_job_lines drop constraint if exists repair_job_lines_back_to_check;
  alter table public.repair_job_lines add constraint repair_job_lines_back_to_check check (back_to in ('machine', 'spare', 'scrap'));
end $$;
create index if not exists repair_job_lines_job on public.repair_job_lines(repair_id);
-- lines written before: the machine of the job, the part with that serial, and the day the whole repair came back
update public.repair_job_lines l set machine_id = r.machine_id from public.repair_jobs r where r.id = l.repair_id and l.machine_id is null and r.machine_id is not null;
update public.repair_job_lines l set machine_part_id = p.id, make = coalesce(l.make, p.manufacturer), model = coalesce(l.model, p.model), rating = coalesce(l.rating, p.rating)
  from public.machine_parts p where l.machine_part_id is null and l.serial is not null and lower(p.serial) = lower(l.serial) and p.status <> 'removed' and p.deleted_at is null;
update public.repair_job_lines l set returned_at = coalesce(r.back_at, r.updated_at), returned_by = r.back_by from public.repair_jobs r where r.id = l.repair_id and l.returned_at is null and r.status = 'back';
alter table public.companies add column if not exists email text, add column if not exists phone text, add column if not exists signatory text, add column if not exists signatory_title text;

-- the next number of the challan book: one after the highest used, never below 147
create or replace function public.repair_next_challan(p_site uuid) returns int language sql stable security definer set search_path to 'public' as $function$
  select greatest(146, coalesce(max(challan_no), 0)) + 1 from repair_jobs where site_id = p_site and deleted_at is null $function$;

create or replace function public.repair_line_json(l repair_job_lines) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('id', l.id, 'part_name', l.part_name, 'serial', l.serial, 'qty', l.qty, 'problem', l.problem, 'back_serial', l.back_serial, 'back_ok', l.back_ok,
    'machine_id', l.machine_id, 'machine', (select code from machines where id = l.machine_id), 'part_id', l.machine_part_id, 'make', l.make, 'model', l.model, 'rating', l.rating, 'value', l.value,
    'returned_at', l.returned_at, 'returned_by', (select name from people where id = l.returned_by), 'back_to', l.back_to, 'back_machine', (select code from machines where id = l.back_machine_id), 'cost', l.back_cost, 'back_note', l.back_note) $function$;

create or replace function public.repair_send(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare rid uuid := (p->>'repair_id')::uuid; site uuid := (current_device()).site_id; mach uuid := nullif(p->>'machine_id', '')::uuid; mid uuid := nullif(p->>'maintenance_id', '')::uuid;
  no text; it jsonb; n int := 0; v2 boolean := coalesce((p->>'v')::int, 1) >= 2; ch int := nullif(p->>'challan_no', '')::int; nxt int; q machine_parts; lm uuid; one uuid; many boolean := false; who text;
begin
  if exists (select 1 from repair_jobs where id = rid) then return (select jsonb_build_object('repair_id', id, 'repair_no', repair_no, 'challan_no', challan_no) from repair_jobs where id = rid); end if;
  if site is null then raise exception 'NOT_A_DEVICE'; end if;
  if nullif(p->>'party_id', '') is null and nullif(trim(p->>'party_name'), '') is null then raise exception 'PARTY_REQUIRED (who repairs it)'; end if;
  if not v2 and mach is not null and coalesce((select state::text from machine_state where machine_id = mach), '') <> 'down' then
    raise exception 'NOT_IN_MAINTENANCE (put % in maintenance first)', (select code from machines where id = mach); end if;
  -- one number per challan, also when two phones send at the same moment
  perform pg_advisory_xact_lock(hashtext('repair_challan' || site::text)); nxt := repair_next_challan(site);
  if ch is null then ch := nxt;
  elsif ch < 1 or ch > nxt + 100 then raise exception 'CHALLAN_NO_WRONG (challan number % does not fit: the next one is %)', ch, nxt;
  else select repair_no into who from repair_jobs where site_id = site and challan_no = ch and deleted_at is null;
    if who is not null then raise exception 'CHALLAN_NO_TAKEN (challan number % is used already on %: the next free one is %)', ch, who, nxt; end if;
  end if;
  no := 'RP/' || lpad(next_number('repair')::text, 4, '0');
  insert into repair_jobs(id, repair_no, challan_no, site_id, machine_id, maintenance_id, party_id, party_name, sent_at, sent_by, taken_by, vehicle_no, expected_back, notes, device_id)
  values (rid, no, ch, site, mach, mid, nullif(p->>'party_id', '')::uuid, nullif(trim(p->>'party_name'), ''), p_at, current_person_id(),
          nullif(trim(p->>'taken_by'), ''), nullif(trim(p->>'vehicle_no'), ''), nullif(p->>'expected_back', '')::date, nullif(trim(p->>'notes'), ''), (current_device()).id);
  for it in select value from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) loop
    if nullif(trim(it->>'part_name'), '') is null then continue; end if;
    q := null; lm := coalesce(nullif(it->>'machine_id', '')::uuid, mach);
    if nullif(it->>'part_id', '') is not null then
      select * into q from machine_parts where id = (it->>'part_id')::uuid and site_id = site and deleted_at is null for update;
      if q.id is null then raise exception 'PART_NOT_FOUND (% is no longer in the register, open the page again)', it->>'part_name'; end if;
    elsif nullif(trim(it->>'serial'), '') is not null then
      select * into q from machine_parts where lower(serial) = lower(trim(it->>'serial')) and status <> 'removed' and deleted_at is null for update;
    end if;
    if q.status = 'at_repair' then raise exception 'ALREADY_AT_REPAIR (% % is out for repair already)', q.slot, coalesce(q.serial, ''); end if;
    if q.status = 'fitted' and q.machine_id is not null and coalesce((select state::text from machine_state where machine_id = q.machine_id), '') <> 'down' then
      raise exception 'NOT_IN_MAINTENANCE (% % is fitted on %: put % in maintenance first, or change the part there first)', q.slot, coalesce(q.serial, ''), (select code from machines where id = q.machine_id), (select code from machines where id = q.machine_id); end if;
    if q.id is null and v2 and lm is not null and not coalesce((it->>'loose')::boolean, false) and coalesce((select state::text from machine_state where machine_id = lm), '') <> 'down' then
      raise exception 'NOT_IN_MAINTENANCE (% is not in maintenance: say that the part is out of it already)', (select code from machines where id = lm); end if;
    if q.status = 'fitted' then lm := coalesce(lm, q.machine_id); end if;
    n := n + 1;
    insert into repair_job_lines(repair_id, line_no, part_name, serial, qty, problem, machine_id, machine_part_id, make, model, rating, value)
    values (rid, n, trim(it->>'part_name'), coalesce(q.serial, nullif(trim(it->>'serial'), '')), greatest(coalesce(nullif(it->>'qty', '')::int, 1), 1), nullif(trim(it->>'problem'), ''), lm, q.id,
            coalesce(nullif(trim(it->>'make'), ''), q.manufacturer), coalesce(nullif(trim(it->>'model'), ''), q.model), coalesce(nullif(trim(it->>'rating'), ''), q.rating), nullif(it->>'value', '')::numeric);
    if n = 1 then one := lm; elsif one is distinct from lm then many := true; end if;
  end loop;
  if n = 0 then raise exception 'NO_PARTS (add at least one part)'; end if;
  one := case when many then null else one end;   -- the whole challan is for one machine only when every line is
  update repair_jobs set machine_id = one, maintenance_id = coalesce(maintenance_id, (select id from machine_maintenance where machine_id = one and ended_at is null and deleted_at is null)) where id = rid;
  return jsonb_build_object('repair_id', rid, 'repair_no', no, 'challan_no', ch);
end $function$;

create or replace function public.machine_parts_on_repair_send() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare r repair_jobs;
begin
  if new.serial is null and new.machine_part_id is null then return new; end if;
  select * into r from repair_jobs where id = new.repair_id;
  update machine_parts set status = 'at_repair', since = r.sent_at, note = concat_ws(' · ', note, coalesce('Challan ' || r.challan_no, r.repair_no) || ' to ' || coalesce((select name from parties where id = r.party_id), r.party_name))
   where case when new.machine_part_id is not null then id = new.machine_part_id else lower(serial) = lower(new.serial) and status <> 'removed' end and deleted_at is null;
  return new;
end $function$;

-- parts back from repair: the ticked lines (new phones: v 2) or the whole job (old phones). Each line goes to a machine in maintenance, to spare stock, or out of use.
create or replace function public.repair_back(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r repair_jobs; v2 boolean := coalesce((p->>'v')::int, 1) >= 2; l repair_job_lines; x jsonb; t text; bm uuid; q machine_parts; sn text; n int := 0; left_n int; who uuid := current_person_id();
begin
  select * into r from repair_jobs where id = (p->>'repair_id')::uuid for update;
  if r.id is null or r.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_REPAIR'; end if;
  if r.status = 'back' then return jsonb_build_object('repair_no', r.repair_no, 'challan_no', r.challan_no, 'already', true); end if;
  if not v2 then
    update repair_jobs set back_at = p_at where id = r.id;
    update repair_job_lines a set back_serial = coalesce(nullif(trim(p->'lines'->a.id::text->>'back_serial'), ''), a.serial), back_ok = coalesce((p->'lines'->a.id::text->>'ok')::boolean, true), returned_at = p_at, returned_by = who
     where a.repair_id = r.id and a.returned_at is null;
  else
    for l in select * from repair_job_lines where repair_id = r.id and returned_at is null and coalesce(p->'lines', '{}'::jsonb) ? id::text order by line_no nulls last, part_name loop
      x := p->'lines'->l.id::text; t := coalesce(nullif(x->>'to', ''), 'spare'); sn := coalesce(nullif(trim(x->>'back_serial'), ''), l.serial); bm := null; q := null;
      if t not in ('machine', 'spare', 'scrap') then raise exception 'WHERE_TO_REQUIRED (say where % goes: a machine, spare stock or out of use)', l.part_name; end if;
      if t = 'machine' then
        bm := coalesce(nullif(x->>'machine_id', '')::uuid, l.machine_id);
        if bm is null or not exists (select 1 from machines where id = bm and site_id = r.site_id) then raise exception 'WHERE_TO_REQUIRED (on which machine is % fitted)', l.part_name; end if;
        if coalesce((select state::text from machine_state where machine_id = bm), '') <> 'down' then
          raise exception 'NOT_IN_MAINTENANCE (% is not in maintenance: receive % into spare stock, or put the machine in maintenance first)', (select code from machines where id = bm), l.part_name; end if;
      end if;
      update repair_job_lines set back_serial = sn, back_ok = coalesce((x->>'ok')::boolean, true), returned_at = p_at, returned_by = who, back_to = t, back_machine_id = bm,
             back_cost = nullif(x->>'cost', '')::numeric, back_note = nullif(trim(x->>'note'), '') where id = l.id;
      -- the register: the part itself (a part it never knew is added, so it is on the shelf or on the machine from now on)
      select * into q from machine_parts where deleted_at is null and case when l.machine_part_id is not null then id = l.machine_part_id else lower(serial) = lower(l.serial) and status = 'at_repair' end limit 1;
      if q.id is null and sn is not null then
        insert into machine_parts(site_id, machine_id, slot, manufacturer, model, rating, serial, status, since, source, device_id)
        values (r.site_id, null, l.part_name, l.make, l.model, l.rating, sn, 'spare', p_at, 'repair', (current_device()).id) returning * into q;
      end if;
      if q.id is not null then
        update machine_parts set status = case t when 'scrap' then 'removed' else 'spare' end, machine_id = case when t = 'scrap' then machine_id end, serial = coalesce(sn, serial), since = p_at,
               note = concat_ws(' · ', note, 'Back from ' || coalesce('challan ' || r.challan_no, r.repair_no) || case when not coalesce((x->>'ok')::boolean, true) then ' (not repaired)' else '' end || case when lower(sn) <> lower(l.serial) then ', was ' || l.serial else '' end)
         where id = q.id;
      end if;
      if t = 'machine' then   -- fitted: the machine's own history says so; a part that sits in that place now goes to spare stock
        insert into machine_parts_log(id, site_id, machine_id, maintenance_id, kind, part_name, old_serial, new_serial, note, at, person_id, device_id, source, old_to, part_id, old_part_id)
        select md5(l.id::text || 'back')::uuid, r.site_id, bm, (select id from machine_maintenance where machine_id = bm and ended_at is null and deleted_at is null), 'replaced', coalesce(q.slot, l.part_name), o.serial, sn,
               coalesce('Challan ' || r.challan_no, r.repair_no), p_at, who, (current_device()).id, 'repair', case when o.id is not null then 'spare' end, q.id, o.id
          from (select 1) one left join lateral (select * from machine_parts mp where mp.machine_id = bm and mp.status = 'fitted' and mp.deleted_at is null and lower(mp.slot) = lower(coalesce(q.slot, l.part_name)) order by mp.since desc limit 1) o on true
        on conflict (id) do nothing;
      end if;
      n := n + 1;
    end loop;
    if n = 0 then raise exception 'NO_PARTS (tick the parts that came back)'; end if;
  end if;
  select count(*) into left_n from repair_job_lines where repair_id = r.id and returned_at is null;
  if left_n = 0 then
    update repair_jobs set status = 'back', back_at = p_at, back_by = who, back_note = coalesce(nullif(trim(p->>'note'), ''), back_note),
           cost = coalesce(nullif(p->>'cost', '')::numeric, (select sum(back_cost) from repair_job_lines where repair_id = r.id)) where id = r.id;
  end if;
  return jsonb_build_object('repair_no', r.repair_no, 'challan_no', r.challan_no, 'left', left_n);
end $function$;
create or replace function public.machine_parts_on_repair_back()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p machine_parts; r repair_jobs; busy boolean;
begin
  if new.back_ok is null or old.back_ok is not null or new.serial is null or new.back_to is not null then return new; end if;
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
    'next_challan', (select repair_next_challan(id) from sites where id = coalesce((current_device()).site_id, v_sites[1])),
    'repairs', coalesce((select jsonb_agg(x order by x->>'status' desc, x->>'sent_at' desc) from (
        select jsonb_build_object('id', r.id, 'repair_no', r.repair_no, 'status', r.status, 'sent_at', r.sent_at, 'back_at', r.back_at,
          'machine_id', r.machine_id, 'machine', (select code from machines where id = r.machine_id), 'maintenance_id', r.maintenance_id,
          'party', coalesce((select name from parties where id = r.party_id), r.party_name), 'taken_by', r.taken_by, 'vehicle_no', r.vehicle_no,
          'expected_back', r.expected_back, 'notes', r.notes, 'back_note', r.back_note, 'cost', r.cost,
          'challan_no', r.challan_no, 'sent_by', (select name from people where id = r.sent_by),
          'lines', coalesce((select jsonb_agg(repair_line_json(l) order by l.line_no nulls last, l.part_name) from repair_job_lines l where l.repair_id = r.id), '[]'::jsonb)) x
          from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and (r.status = 'out' or r.back_at > v_since)) z), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind) order by (kind <> 'repair_party'), name)
        from parties where deleted_at is null and active and kind in ('repair_party', 'supplier')), '[]'::jsonb));
end $function$;

create or replace function public.process_challan(p_type text, p_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('laser.view') or can('polish.work') or can('stock.view') or can('utility.entry') or can('transfer.dept') or can('machine.maintenance') or can('machines.view')) then raise exception 'NOT_ALLOWED: challan'; end if;
  if p_type not in ('laser', 'polish', 'transfer', 'cylinder', 'repair') then raise exception 'BAD_TYPE: %', p_type; end if;
  return jsonb_build_object(
    'type', p_type,
    'site', (select jsonb_build_object('name', st.name, 'company', co.legal_name, 'address', co.address, 'gstin', co.gstin, 'email', co.email, 'phone', co.phone, 'signatory', co.signatory, 'signatory_title', co.signatory_title)
               from sites st left join companies co on co.id = st.company_id
              where st.id = any(v_sites) order by st.code limit 1),
    'jobs', case when p_type = 'laser' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', j.id, 'job_no', j.job_no, 'challan_no', j.challan_no, 'issued_at', j.issued_at, 'status', j.status,
          'process', case j.operation when 'pkt' then 'PKT (packet cutting)' when 'facing' then 'Facing' else j.operation end || coalesce(' · ' || array_to_string(j.processes, ', '), ''),
          'outside', j.issued_to_party is not null,
          'to', coalesce((select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = j.issued_to_party),
                         (select jsonb_build_object('name', pe.name) from people pe where pe.id = j.issued_to_person)),
          'issued_by', (select name from people where id = j.issued_by),
          'taken_by', coalesce((select name from people where id = laser_job_operator(j.id) and id is distinct from j.issued_to_person), (select name from people where id = j.taken_by)),
          'machines', case when j.issued_to_party is null then laser_job_machine_codes(j.id) else '[]'::jsonb end,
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
          'id', r.id, 'job_no', r.repair_no, 'challan_no', r.challan_no::text, 'issued_at', r.sent_at, 'status', r.status,
          'process', 'Machine parts for repair' || coalesce(' · ' || (select code from machines where id = r.machine_id), ''), 'outside', true,
          'to', coalesce((select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = r.party_id),
                         jsonb_build_object('name', r.party_name)),
          'issued_by', (select name from people where id = r.sent_by), 'taken_by', r.taken_by,
          'vehicle_no', r.vehicle_no, 'expected_back', r.expected_back, 'rate', null, 'rate_basis', null, 'notes', r.notes, 'batch_no', null,
          'parts', coalesce((select jsonb_agg(repair_line_json(l) order by l.line_no nulls last, l.part_name) from repair_job_lines l where l.repair_id = r.id), '[]'::jsonb),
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
    select jsonb_build_object('at', r.sent_at, 'what', 'Sent for repair', 'machine', (select code from machines where id = coalesce(rl.machine_id, r.machine_id)), 'part', rl.part_name,
           'serial', rl.serial, 'other', null, 'note', concat_ws(' · ', coalesce('Challan ' || r.challan_no, r.repair_no), coalesce((select name from parties where id = r.party_id), r.party_name), rl.problem),
           'by', (select name from people where id = r.sent_by))
      from repair_job_lines rl join repair_jobs r on r.id = rl.repair_id
     where r.site_id = any(v_sites) and r.deleted_at is null and (part_serial_key(rl.serial) like '%' || q || '%' or part_serial_key(rl.back_serial) like '%' || q || '%')
    union all
    select jsonb_build_object('at', coalesce(rl.returned_at, r.back_at), 'what', case when rl.back_ok then 'Back from repair' else 'Back from repair (not OK)' end,
           'machine', (select code from machines where id = coalesce(rl.back_machine_id, rl.machine_id, r.machine_id)), 'part', rl.part_name, 'serial', coalesce(rl.back_serial, rl.serial),
           'other', case when lower(rl.back_serial) <> lower(rl.serial) then rl.serial end, 'note', concat_ws(' · ', coalesce('Challan ' || r.challan_no, r.repair_no), case rl.back_to when 'machine' then 'fitted on ' || (select code from machines where id = rl.back_machine_id) when 'spare' then 'to spare stock' when 'scrap' then 'out of use' end,
             case when rl.back_cost is not null then 'Rs ' || rl.back_cost end, rl.back_note), 'by', (select name from people where id = coalesce(rl.returned_by, r.back_by)))
      from repair_job_lines rl join repair_jobs r on r.id = rl.repair_id
     where r.site_id = any(v_sites) and r.deleted_at is null and coalesce(rl.returned_at, r.back_at) is not null and (part_serial_key(rl.serial) like '%' || q || '%' or part_serial_key(rl.back_serial) like '%' || q || '%')
    union all
    select jsonb_build_object('at', p.created_at, 'what', 'In register' || case when p.source like 'Excel%' then ' (' || p.source || ')' else '' end,
           'machine', (select code from machines where id = p.machine_id), 'part', p.slot, 'serial', p.serial, 'other', null,
           'note', concat_ws(' · ', p.manufacturer, p.model), 'by', null)
      from machine_parts p where p.site_id = any(v_sites) and p.deleted_at is null and part_serial_key(p.serial) like '%' || q || '%'
  ) z), '[]'::jsonb);
end $function$;

create or replace function public.maintenance_report(p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'repairs', coalesce((select jsonb_agg(z.x order by z.at) from (
        select r.sent_at at, jsonb_build_object('repair_no', r.repair_no, 'challan_no', r.challan_no, 'what', 'sent', 'party', coalesce((select name from parties where id = r.party_id), r.party_name), 'machine', (select code from machines where id = r.machine_id),
            'at', r.sent_at, 'cost', null, 'lines', (select jsonb_agg(repair_line_json(l) order by l.line_no nulls last, l.part_name) from repair_job_lines l where l.repair_id = r.id)) x
          from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and r.sent_at >= t0 and r.sent_at < t1
        union all
        select min(l.returned_at), jsonb_build_object('repair_no', r.repair_no, 'challan_no', r.challan_no, 'what', 'back', 'party', coalesce((select name from parties where id = r.party_id), r.party_name), 'machine', (select code from machines where id = r.machine_id),
            'at', min(l.returned_at), 'cost', coalesce(sum(l.back_cost), r.cost), 'lines', jsonb_agg(repair_line_json(l) order by l.line_no nulls last, l.part_name))
          from repair_jobs r join repair_job_lines l on l.repair_id = r.id where r.site_id = any(v_sites) and r.deleted_at is null and l.returned_at >= t0 and l.returned_at < t1 group by r.id) z), '[]'::jsonb),
    'out', (select count(*) from repair_jobs r where r.site_id = any(v_sites) and r.deleted_at is null and r.sent_at < t1 and (r.back_at is null or r.back_at >= t1)));
end $function$;

do $$ begin
  revoke all on function public.repair_next_challan(uuid) from public, anon, authenticated; revoke all on function public.repair_line_json(repair_job_lines) from public, anon, authenticated;
end $$;

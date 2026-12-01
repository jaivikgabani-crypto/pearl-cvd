-- Pearl CVD · per-person read/write permissions (owner request 01-12-2026) + reading photos
-- Each role has predefined rights; the admin can switch single rights on/off per person. Enforced in the database.

create table permissions (
  code text primary key, label text not null, grp text not null, sort_order int not null default 0
);
insert into permissions(code, label, grp, sort_order) values
  ('machines.view',      'See machine board',                 'Machines', 10),
  ('floor.reading',      'Add readings',                      'Machines', 11),
  ('floor.checklist',    'Do cleaning checklist',             'Machines', 12),
  ('floor.load_batch',   'Load batch (layout)',               'Machines', 13),
  ('floor.start_cycle',  'Start cycle',                       'Machines', 14),
  ('floor.end_cycle',    'End cycle',                         'Machines', 15),
  ('floor.machine_status','Mark machine down / up',           'Machines', 16),
  ('floor.photos',       'Machine photos',                    'Machines', 17),
  ('laser.view',         'See laser jobs',                    'Laser', 20),
  ('laser.issue',        'Issue to laser',                    'Laser', 21),
  ('laser.receive',      'Receive from laser',                'Laser', 22),
  ('laser.supervise',    'Cancel / correct laser jobs',       'Laser', 23),
  ('transfer.dept',      'Department transfer',               'Laser', 24),
  ('stock.view',         'See stock and piece history',       'Stock', 30),
  ('stock.purchase',     'Enter purchases',                   'Stock', 31),
  ('stock.scrap',        'Scrap pieces',                      'Stock', 32),
  ('reports.view',       'See reports (loss, production)',    'Reports', 40),
  ('admin.manage',       'Admin: people, machines, devices',  'Admin', 50);

create table role_permissions (role app_role not null, code text not null references permissions(code), primary key (role, code));
insert into role_permissions(role, code)
select r.role::app_role, c.code from (values
  ('operator', array['machines.view','floor.reading','floor.checklist','floor.load_batch','floor.start_cycle','floor.end_cycle','floor.machine_status','floor.photos','laser.view','stock.view']),
  ('laser',    array['machines.view','laser.view','laser.issue','laser.receive','transfer.dept','stock.view']),
  ('supervisor', array['machines.view','floor.reading','floor.checklist','floor.load_batch','floor.start_cycle','floor.end_cycle','floor.machine_status','floor.photos',
                       'laser.view','laser.issue','laser.receive','laser.supervise','transfer.dept','stock.view','stock.purchase','stock.scrap','reports.view']),
  ('polish',   array['machines.view','stock.view']),
  ('viewer',   array['machines.view','laser.view','stock.view','reports.view'])
) r(role, codes), unnest(r.codes) c(code);

create table person_permissions (
  person_id uuid not null references people(id) on delete cascade,
  code text not null references permissions(code),
  allowed boolean not null,
  updated_at timestamptz not null default now(), updated_by uuid,
  primary key (person_id, code)
);

-- admin: everything; otherwise the person's override, else the role's default
create or replace function person_can(p_person uuid, p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p.role = 'admin' then true
              else coalesce((select pp.allowed from person_permissions pp where pp.person_id = p.id and pp.code = p_code),
                            exists (select 1 from role_permissions rp where rp.role = p.role and rp.code = p_code)) end
  from people p where p.id = p_person and p.active
$$;
create or replace function can(p_code text) returns boolean language sql stable as $$ select coalesce(person_can(current_person_id(), p_code), false) $$;

alter table permissions enable row level security;
alter table role_permissions enable row level security;
alter table person_permissions enable row level security;
create policy permissions_read on permissions for select to authenticated using (is_device());
create policy role_permissions_read on role_permissions for select to authenticated using (is_device());
create policy person_permissions_read on person_permissions for select to authenticated using (is_device());
create trigger trg_audit after insert or update or delete on person_permissions for each row execute function app_audit();

-- admin sets/clears one override (null = back to the role default)
create or replace function set_person_permission(p_person uuid, p_code text, p_allowed boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if p_allowed is null then delete from person_permissions where person_id = p_person and code = p_code;
  else insert into person_permissions(person_id, code, allowed, updated_by) values (p_person, p_code, p_allowed, current_person_id())
       on conflict (person_id, code) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by;
  end if;
  return jsonb_build_object('ok', true, 'now', person_can(p_person, p_code));
end $$;
revoke all on function set_person_permission(uuid, text, boolean), person_can(uuid, text) from public, anon;
grant execute on function set_person_permission(uuid, text, boolean), can(text), person_can(uuid, text) to authenticated;

-- every synced action is checked against the acting person's rights
create or replace function sync_required_permission(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' end $$;

alter function sync_apply(text, jsonb, timestamptz) rename to sync_apply_core;
create or replace function sync_apply(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare need text := sync_required_permission(p_kind);
begin
  if need is not null and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  return sync_apply_core(p_kind, p, p_at);
end $$;
revoke all on function sync_apply_core(text, jsonb, timestamptz), sync_apply(text, jsonb, timestamptz) from public, anon, authenticated;

-- read rights on office data
alter function stock_search(text, text, text, uuid, int, int) rename to stock_search_v2;
create or replace function stock_search(p_type text, p_q text default '', p_status text default 'available', p_band uuid default null, p_limit int default 100, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  return stock_search_v2(p_type, p_q, p_status, p_band, p_limit, p_offset);
end $$;
alter function stock_summary() rename to stock_summary_core;
create or replace function stock_summary() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if; return stock_summary_core(); end $$;
alter function piece_history(text) rename to piece_history_v2;
create or replace function piece_history(p_query text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if; return piece_history_v2(p_query); end $$;
alter function laser_loss_report(date, date) rename to laser_loss_report_core;
create or replace function laser_loss_report(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin if not can('reports.view') then raise exception 'NOT_ALLOWED: reports'; end if; return laser_loss_report_core(p_from, p_to); end $$;
revoke all on function stock_search_v2(text, text, text, uuid, int, int), stock_summary_core(), piece_history_v2(text), laser_loss_report_core(date, date) from public, anon, authenticated;
revoke all on function stock_search(text, text, text, uuid, int, int), stock_summary(), piece_history(text), laser_loss_report(date, date) from public, anon;
grant execute on function stock_search(text, text, text, uuid, int, int), stock_summary(), piece_history(text), laser_loss_report(date, date) to authenticated;

-- admin screens: replace role checks with the admin.manage right
drop policy if exists people_ins on people; drop policy if exists people_upd on people;
create policy people_ins on people for insert to authenticated with check (can('admin.manage'));
create policy people_upd on people for update to authenticated using (can('admin.manage')) with check (can('admin.manage'));


-- redefined: bootstrap carries each person's rights (offline UI); readings store photos; purchase/scrap/laser cancel+correct use rights
create or replace function device_bootstrap(p_app_version text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; res jsonb;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE' using hint = 'This account is not registered as a device.'; end if;
  update devices set last_seen_at = now(), app_version = coalesce(p_app_version, app_version) where id = d.id;
  select jsonb_build_object(
    'device', to_jsonb(d),
    'site', (select to_jsonb(s) from sites s where s.id = d.site_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'name', p.name, 'role', p.role, 'pin_hash', p.pin_hash,
                 'has_pin', p.pin_hash is not null, 'locked_until', p.pin_locked_until,
                 'perms', (select coalesce(jsonb_agg(pm.code order by pm.code), '[]'::jsonb) from permissions pm where person_can(p.id, pm.code))) order by p.name)
               from people p
               where p.active and p.deleted_at is null
                 and (p.home_site_id = d.site_id or p.role = 'admin'
                      or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'server_time', now()
  ) into res;
  return res;
end $$;

create or replace function floor_reading_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; rid uuid := (p->>'reading_id')::uuid;
begin
  if exists (select 1 from readings where id = rid) then return jsonb_build_object('reading_id', rid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, moly_h, moly_temp, m_torr, total_pcs, size, power, ref_power,
                       chamber, plenum, h2, ch4, o2, n2, ar, temp, remark, source)
  values (rid, m.id, m.site_id, case when st.state = 'operational' then st.cycle_id end,
          coalesce(nullif(p->>'record_type',''), 'hourly'), coalesce((p->>'taken_at')::timestamptz, p_at),
          jnum(p,'moly_h'), jnum(p,'moly_temp'), jnum(p,'m_torr'), jnum(p,'total_pcs')::int, jnum(p,'size'), jnum(p,'power'), jnum(p,'ref_power'),
          jnum(p,'chamber'), jnum(p,'plenum'), jnum(p,'h2'), jnum(p,'ch4'), jnum(p,'o2'), jnum(p,'n2'), jnum(p,'ar'), jnum(p,'temp'),
          nullif(p->>'remark',''), 'manual');
  perform floor_add_photos(p->'photos', m.site_id, 'reading', rid, 'reading');
  return jsonb_build_object('reading_id', rid);
end $$;

create or replace function create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := gen_random_uuid(); seq bigint; pdate date := (p->>'purchase_date')::date; site uuid := (p->>'site_id')::uuid;
        pcode text; pno text; it jsonb; k int := 0; sb size_bands; mt moly_types; n int; i int; tw numeric := 0; made jsonb := '[]'::jsonb;
        sno text; bc text; mno text; cons uuid;
begin
  if not can('stock.purchase') then raise exception 'NOT_ALLOWED: purchases'; end if;
  if site is null or site not in (select visible_site_ids()) then raise exception 'SITE_NOT_ALLOWED'; end if;
  if p->>'kind' not in ('seed','moly','consumable') then raise exception 'BAD_KIND'; end if;
  if pdate is null then raise exception 'DATE_REQUIRED'; end if;
  seq := next_number('purchase_no');
  pcode := 'PS' || seq; pno := 'PUR/' || to_char(pdate, 'DDMMYY') || '/' || lpad(seq::text, 4, '0');
  select id into cons from consumables where name = case p->>'kind' when 'seed' then 'Seed' when 'moly' then 'Moly' else 'Cylinder' end;
  insert into purchases(id, purchase_no, purchase_code, site_id, party_id, purchase_date, kind, consumable_id, price_ct, location, notes)
  values (pid, pno, pcode, site, nullif(p->>'party_id','')::uuid, pdate, p->>'kind', coalesce(nullif(p->>'consumable_id','')::uuid, cons),
          jnum(p,'price_ct'), nullif(p->>'location',''), nullif(p->>'notes',''));

  if p->>'kind' = 'seed' then
    for it in select value from jsonb_array_elements(coalesce(p->'seeds','[]'::jsonb)) loop
      k := k + 1;
      select * into sb from size_bands where id = (it->>'size_band_id')::uuid;
      if sb.id is null then raise exception 'SIZE_BAND_REQUIRED (row %)', k; end if;
      if jnum(it,'weight') is null or jnum(it,'weight') <= 0 then raise exception 'WEIGHT_REQUIRED (row %)', k; end if;
      sno := to_char(pdate, 'DDMMYY') || '/' || sb.label || '/SC01/' || pcode || '_' || k;
      bc := '1' || lpad(next_number('barcode_seed')::text, 9, '0');
      insert into seeds(seed_no, barcode, lot_no, site_id, size_band_id, color_id, stress_id, weight, length, width, height, purchase_id, status)
      values (sno, bc, nullif(it->>'lot_no',''), site, sb.id, nullif(it->>'color_id','')::uuid, nullif(it->>'stress_id','')::uuid,
              jnum(it,'weight'), jnum(it,'length'), jnum(it,'width'), jnum(it,'height'), pid, 'available');
      tw := tw + jnum(it,'weight');
      made := made || jsonb_build_array(jsonb_build_object('no', sno, 'barcode', bc, 'weight', jnum(it,'weight')));
    end loop;
    if k = 0 then raise exception 'NO_SEEDS'; end if;
  elsif p->>'kind' = 'moly' then
    select * into mt from moly_types where id = (p->>'moly_type_id')::uuid;
    n := coalesce((p->>'qty')::int, 0);
    if mt.id is null or n < 1 or n > 500 then raise exception 'MOLY_TYPE_AND_QTY_REQUIRED'; end if;
    for i in 1..n loop
      mno := mt.code || '/' || lpad(next_number('moly_no', mt.code)::text, 4, '0');
      insert into molies(moly_no, moly_type_id, site_id, status, purchase_id) values (mno, mt.id, site, 'available', pid);
      made := made || jsonb_build_array(jsonb_build_object('no', mno));
    end loop;
    k := n;
  else
    for it in select value from jsonb_array_elements(coalesce(p->'lines','[]'::jsonb)) loop
      k := k + 1;
      insert into purchase_lines(purchase_id, item, qty, unit, rate, value)
      values (pid, it->>'item', jnum(it,'qty'), nullif(it->>'unit',''), jnum(it,'rate'), coalesce(jnum(it,'value'), jnum(it,'qty') * jnum(it,'rate')));
    end loop;
  end if;
  update purchases set total_pcs = k, weight_ct = nullif(tw, 0),
         total_value = coalesce(jnum(p,'total_value'), case when jnum(p,'price_ct') is not null then round(tw * jnum(p,'price_ct'), 2) end,
                                (select sum(value) from purchase_lines where purchase_id = pid))
   where id = pid;
  return jsonb_build_object('purchase_id', pid, 'purchase_no', pno, 'purchase_code', pcode, 'items', made);
end $$;

create or replace function scrap_piece(p_type text, p_id uuid, p_reason text, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not can('stock.scrap') then raise exception 'NOT_ALLOWED: scrap'; end if;
  if not p_undo and nullif(trim(p_reason), '') is null then raise exception 'REASON_REQUIRED'; end if;
  perform set_config('app.event_note', coalesce(p_reason, ''), true);
  if p_type = 'seed' then
    select status into cur from seeds where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update seeds set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'block' then
    select status into cur from blocks where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update blocks set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'moly' then
    select status into cur from molies where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    update molies set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  else raise exception 'BAD_TYPE'; end if;
  perform set_config('app.event_note', '', true);
  return jsonb_build_object('ok', true);
end $$;

create or replace function laser_cancel(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; n int := 0;
begin
  if not can('laser.supervise') then raise exception 'ONLY_SUPERVISOR_CAN_CANCEL'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  perform app_event('laser_cancelled');
  for i in select * from laser_job_inputs where job_id = jid and status = 'pending' for update loop
    if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
    else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
    update laser_job_inputs set status = 'cancelled' where id = i.id; n := n + 1;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NOTHING_PENDING_TO_CANCEL'; end if;
  update laser_jobs set status = case when exists (select 1 from laser_job_inputs where job_id = jid and status = 'received') then 'received' else 'cancelled' end,
         cancel_reason = p->>'reason' where id = jid;
  return jsonb_build_object('cancelled', n);
end $$;

create or replace function laser_correct(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o laser_job_outputs;
begin
  if not can('laser.supervise') then raise exception 'ONLY_SUPERVISOR_CAN_CORRECT'; end if;
  select * into o from laser_job_outputs where id = (p->>'output_id')::uuid for update;
  if o.id is null then raise exception 'UNKNOWN_OUTPUT'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  update laser_job_outputs set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.id;
  perform app_event('corrected'); perform set_config('app.event_note', p->>'reason', true);
  if o.piece_type = 'block' then update blocks set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  elsif o.piece_type = 'seed' then update seeds set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  elsif o.piece_type = 'chocolate' then update chocolates set current_weight = coalesce(jnum(p,'weight'), current_weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  end if;
  perform app_event(null); perform set_config('app.event_note', '', true);
  perform laser_job_totals(o.job_id, p_at);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function floor_reading_add(jsonb, timestamptz), laser_cancel(jsonb, timestamptz), laser_correct(jsonb, timestamptz) from public, anon, authenticated;

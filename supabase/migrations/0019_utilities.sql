-- Pearl CVD · utilities readings (owner 02-12-2026): Kodllin's Monitoring forms — Chiller, H2 generator, Gas bank, RO water, Water tank,
-- Gas cylinder entry — plus any new reading form the admin adds. A form = a list of fields; per-unit forms (3 chillers, 5 tanks) pick the unit first.
-- Readings are entered offline on the phone (outbox kind 'utility.add'); Kodllin history is imported with kodllin_id.

create table utility_forms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, name text not null, icon text, sort_order int not null default 0,
  fields jsonb not null,               -- [{key, label, unit?, type: number|pair|yesno|text|select, options?, main?}]
  unit_label text,                     -- e.g. 'Chiller' → each reading belongs to one unit of this form; null = one per site
  every_hours numeric not null default 12,   -- due again after this many hours (0 = no reminder, e.g. cylinder entry)
  site_id uuid references sites(id),   -- null = every site
  active boolean not null default true
);
select app_std_table('utility_forms');
create table utility_units (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references utility_forms(id) on delete cascade,
  site_id uuid not null references sites(id),
  name text not null, sort_order int not null default 0, active boolean not null default true,
  unique (form_id, site_id, name)
);
select app_std_table('utility_units');
create table utility_readings (
  id uuid primary key,                 -- made on the phone
  form_id uuid not null references utility_forms(id),
  unit_id uuid references utility_units(id),
  site_id uuid not null references sites(id),
  taken_at timestamptz not null,
  shift text,                          -- Day 09–21 / Night (IST)
  vals jsonb not null default '{}'::jsonb,
  remark text,
  person_id uuid references people(id),
  by_name text                         -- Kodllin "monitoring by / checked by / entry by"
);
select app_std_table('utility_readings');
create unique index utility_readings_kodllin_uq on utility_readings (form_id, kodllin_id) where kodllin_id is not null;
create index utility_readings_last on utility_readings (form_id, unit_id, taken_at desc);

do $$
declare t text;
begin
  foreach t in array array['utility_forms','utility_units','utility_readings'] loop
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create policy utility_forms_read on utility_forms for select to authenticated using (is_device());
create policy utility_units_read on utility_units for select to authenticated using (site_id in (select visible_site_ids()));
create policy utility_readings_read on utility_readings for select to authenticated using (site_id in (select visible_site_ids()));

-- ───────── rights ─────────
insert into permissions(code, label, grp, sort_order) values ('utility.entry', 'Utilities readings (chiller, H2, gas…)', 'Utilities', 35) on conflict do nothing;
insert into role_permissions(role, code) values ('operator', 'utility.entry'), ('supervisor', 'utility.entry') on conflict do nothing;

-- ───────── the Kodllin forms ─────────
insert into utility_forms(code, name, icon, sort_order, unit_label, every_hours, fields) values
('chiller', 'Chiller', '❄️', 10, 'Chiller', 12, '[
  {"key":"set_point","label":"Set point","unit":"°C","type":"number","main":true},
  {"key":"tank_temp","label":"Tank temp","unit":"°C","type":"number","main":true},
  {"key":"amps","label":"Amps","unit":"A","type":"number","main":true},
  {"key":"fla","label":"FLA","unit":"A","type":"number","main":true},
  {"key":"exv","label":"EXV","unit":"%","type":"number","main":true},
  {"key":"ssh","label":"SSH","type":"number","main":true},
  {"key":"dsh","label":"DSH","type":"number","main":true},
  {"key":"st","label":"ST","type":"number"},
  {"key":"dt","label":"DT","type":"number"},
  {"key":"sst","label":"SST","type":"number"},
  {"key":"sct","label":"SCT","type":"number"},
  {"key":"ea","label":"EA","type":"number"},
  {"key":"ca","label":"CA","type":"number"},
  {"key":"alarm","label":"Alarm","type":"yesno"},
  {"key":"state","label":"Running state","type":"select","options":["RUNNING","STEADY","STOP"]}]'::jsonb),
('h2_generator', 'H2 generator', '💧', 20, null, 12, '[
  {"key":"lg_220","label":"LG-220 level","unit":"%","type":"number","main":true},
  {"key":"rs_209","label":"RS-209","type":"number","main":true},
  {"key":"pt_307","label":"PT-307","type":"number","main":true},
  {"key":"pt_312","label":"PT-312","type":"number","main":true},
  {"key":"h1_slpm","label":"H2 flow","unit":"SLPM","type":"number","main":true},
  {"key":"te_218","label":"TE-218 temp","unit":"°C","type":"number","main":true},
  {"key":"in_water_tds","label":"In water TDS","type":"number"},
  {"key":"out_water_tds","label":"Out water TDS","type":"number"},
  {"key":"alarm","label":"Alarm","type":"yesno"}]'::jsonb),
('gas', 'Gas bank', '🧪', 30, null, 12, '[
  {"key":"h2_c1","label":"H2 cyl 1","type":"pair","main":true},{"key":"h2_c2","label":"H2 cyl 2","type":"pair","main":true},
  {"key":"ch4_c1","label":"CH4 cyl 1","type":"pair","main":true},{"key":"ch4_c2","label":"CH4 cyl 2","type":"pair","main":true},
  {"key":"n2_c1","label":"N2 cyl 1","type":"pair","main":true},{"key":"n2_c2","label":"N2 cyl 2","type":"pair","main":true},
  {"key":"o2_c1","label":"O2 cyl 1","type":"pair","main":true},{"key":"o2_c2","label":"O2 cyl 2","type":"pair","main":true},
  {"key":"ar_c1","label":"Ar cyl 1","type":"pair","main":true},{"key":"ar_c2","label":"Ar cyl 2","type":"pair","main":true},
  {"key":"cda_bank","label":"CDA gas bank","unit":"bar","type":"number"},
  {"key":"cda_line1","label":"CDA line 1","unit":"bar","type":"number"},
  {"key":"cda_line2","label":"CDA line 2","unit":"bar","type":"number"},
  {"key":"cda_line3","label":"CDA line 3","unit":"bar","type":"number"}]'::jsonb),
('ro_water', 'RO & process water', '🚰', 40, null, 24, '[
  {"key":"tds","label":"TDS","type":"number","main":true},{"key":"ph","label":"pH","type":"number","main":true},
  {"key":"inlet","label":"Inlet water","type":"number","main":true},{"key":"outlet","label":"Outlet water","type":"number","main":true},
  {"key":"amp","label":"Amp","unit":"A","type":"number","main":true},{"key":"visual","label":"Visual check","type":"select","options":["OK","Dust","Colour","Smell"]}]'::jsonb),
('tank', 'Water tank', '🛢️', 50, 'Tank', 24, '[
  {"key":"tds","label":"TDS","type":"number","main":true},{"key":"qty","label":"Quantity","unit":"L","type":"number","main":true},
  {"key":"ph","label":"pH","type":"number","main":true},{"key":"visual","label":"Visual check","type":"select","options":["OK","Dust","Colour","Smell"]}]'::jsonb),
('cylinder', 'Gas cylinder change', '🔁', 60, null, 0, '[
  {"key":"cylinder","label":"Cylinder","type":"select","options":["H2 G","CH4 C1","CH4 C2","H2 C1","H2 C2","N2 C1","N2 C2","O2 C1","O2 C2","Ar C1","Ar C2"],"main":true},
  {"key":"capacity","label":"Capacity","unit":"kg","type":"number","main":true},
  {"key":"qty","label":"Quantity","type":"number","main":true},
  {"key":"supplier","label":"From (supplier / city)","type":"text"}]'::jsonb);

insert into utility_units(form_id, site_id, name, sort_order, kodllin_id)
select f.id, s.id, x.name, x.n, x.k from utility_forms f cross join sites s
join (values ('chiller', 'CHILLER-1', 1, 1), ('chiller', 'CHILLER-2', 2, 2), ('chiller', 'CHILLER-3', 3, 3),
             ('tank', 'Tank 1', 1, null), ('tank', 'Tank 2', 2, null), ('tank', 'Tank 3', 3, null), ('tank', 'Tank 4', 4, null), ('tank', 'Tank 5', 5, null)) x(code, name, n, k)
  on x.code = f.code where s.code = 'MASMA';

-- ───────── add a reading (from the phone, through sync) ─────────
create or replace function utility_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f utility_forms; u utility_units; site uuid := (current_device()).site_id; rid uuid := (p->>'reading_id')::uuid;
        at timestamptz := coalesce((p->>'taken_at')::timestamptz, p_at); fld jsonb; v jsonb := '{}'::jsonb; x text; h int;
begin
  select * into f from utility_forms where id = (p->>'form_id')::uuid and active;
  if f.id is null then raise exception 'UNKNOWN_UTILITY_FORM'; end if;
  if f.unit_label is not null then
    select * into u from utility_units where id = (p->>'unit_id')::uuid and form_id = f.id and site_id = site;
    if u.id is null then raise exception 'CHOOSE_%', upper(f.unit_label); end if;
  end if;
  -- keep only the form's fields; numbers must be numbers
  for fld in select value from jsonb_array_elements(f.fields) loop
    x := nullif(trim(p->'vals'->>(fld->>'key')), '');
    if x is null then continue; end if;
    if fld->>'type' = 'number' and x !~ '^-?\d+(\.\d+)?$' then raise exception 'NOT_A_NUMBER: % = %', fld->>'label', x; end if;
    v := v || jsonb_build_object(fld->>'key', case when fld->>'type' = 'number' then to_jsonb(x::numeric) else to_jsonb(x) end);
  end loop;
  if v = '{}'::jsonb then raise exception 'NOTHING_ENTERED'; end if;
  h := extract(hour from at at time zone 'Asia/Kolkata');
  insert into utility_readings(id, form_id, unit_id, site_id, taken_at, shift, vals, remark, person_id)
  values (rid, f.id, u.id, site, at, case when h >= 9 and h < 21 then 'Day' else 'Night' end, v, nullif(trim(p->>'remark'), ''), current_person_id())
  on conflict (id) do nothing;
  perform floor_add_photos(p->'photos', site, 'utility_reading', rid, 'utility');
  return jsonb_build_object('reading_id', rid, 'form', f.code);
end $$;
revoke all on function utility_add(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry' end $$;

alter function sync_apply_core(text, jsonb, timestamptz) rename to sync_apply_floor;
create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  return sync_apply_floor(p_kind, p, p_at);
end $$;
revoke all on function sync_apply_floor(text, jsonb, timestamptz), sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

-- ───────── phone snapshot (cached offline): forms, this site's units, last reading of each form/unit ─────────
create or replace function utility_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('server_time', now(), 'forms', coalesce((select jsonb_agg(jsonb_build_object(
      'id', f.id, 'code', f.code, 'name', f.name, 'icon', f.icon, 'fields', f.fields, 'unit_label', f.unit_label, 'every_hours', f.every_hours,
      'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.sort_order, u.name) from utility_units u
                         where u.form_id = f.id and u.active and u.site_id = (current_device()).site_id), '[]'::jsonb),
      'last', coalesce((select jsonb_agg(l) from (
                 select distinct on (r.unit_id) jsonb_build_object('unit_id', r.unit_id, 'taken_at', r.taken_at, 'vals', r.vals,
                        'by', coalesce((select name from people where id = r.person_id), r.by_name)) l
                 from utility_readings r where r.form_id = f.id and r.site_id = (current_device()).site_id and r.deleted_at is null
                 order by r.unit_id, r.taken_at desc) z), '[]'::jsonb)
    ) order by f.sort_order, f.name) from utility_forms f where f.active and (f.site_id is null or f.site_id = (current_device()).site_id)), '[]'::jsonb))
$$;
revoke all on function utility_snapshot() from public, anon;
grant execute on function utility_snapshot() to authenticated;

-- ───────── history (online): newest first ─────────
create or replace function utility_history(p_form uuid, p_unit uuid default null, p_days int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('utility.entry') or can('reports.view')) then raise exception 'NOT_ALLOWED: utilities'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'taken_at', r.taken_at, 'shift', r.shift, 'unit', u.name, 'vals', r.vals, 'remark', r.remark,
           'by', coalesce(pe.name, r.by_name)) order by r.taken_at desc)
    from utility_readings r left join utility_units u on u.id = r.unit_id left join people pe on pe.id = r.person_id
    where r.form_id = p_form and (p_unit is null or r.unit_id = p_unit) and r.site_id in (select visible_site_ids()) and r.deleted_at is null
      and r.taken_at > now() - make_interval(days => greatest(1, least(p_days, 400)))), '[]'::jsonb);
end $$;
revoke all on function utility_history(uuid, uuid, int) from public, anon;
grant execute on function utility_history(uuid, uuid, int) to authenticated;

-- ───────── admin: add / change a form and its units ─────────
create or replace function utility_form_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare fid uuid := nullif(p->>'id', '')::uuid; site uuid := (current_device()).site_id; nm text; i int := 0;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'NAME_REQUIRED'; end if;
  if jsonb_typeof(p->'fields') <> 'array' or jsonb_array_length(p->'fields') = 0 then raise exception 'ADD_AT_LEAST_ONE_FIELD'; end if;
  if exists (select 1 from jsonb_array_elements(p->'fields') e where coalesce(trim(e.value->>'label'), '') = '' or coalesce(e.value->>'key', '') !~ '^[a-z0-9_]+$') then raise exception 'EVERY_FIELD_NEEDS_A_NAME'; end if;
  if fid is null then
    insert into utility_forms(code, name, icon, sort_order, fields, unit_label, every_hours)
    values (coalesce(nullif(p->>'code', ''), 'f_' || substr(md5(random()::text), 1, 8)), trim(p->>'name'), nullif(p->>'icon', ''),
            coalesce((select max(sort_order) + 10 from utility_forms), 10), p->'fields', nullif(trim(p->>'unit_label'), ''), coalesce((p->>'every_hours')::numeric, 12))
    returning id into fid;
  else
    update utility_forms set name = trim(p->>'name'), icon = nullif(p->>'icon', ''), fields = p->'fields', unit_label = nullif(trim(p->>'unit_label'), ''),
           every_hours = coalesce((p->>'every_hours')::numeric, every_hours), active = coalesce((p->>'active')::boolean, active) where id = fid;
  end if;
  if p ? 'units' then
    update utility_units set active = false where form_id = fid and site_id = site and name not in (select trim(value) from jsonb_array_elements_text(p->'units'));
    for nm in select trim(value) from jsonb_array_elements_text(p->'units') loop
      i := i + 1; continue when nm = '';
      insert into utility_units(form_id, site_id, name, sort_order) values (fid, site, nm, i)
      on conflict (form_id, site_id, name) do update set active = true, sort_order = excluded.sort_order;
    end loop;
  end if;
  return jsonb_build_object('id', fid);
end $$;
revoke all on function utility_form_save(jsonb) from public, anon;
grant execute on function utility_form_save(jsonb) to authenticated;

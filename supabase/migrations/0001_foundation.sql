-- Pearl CVD · Phase 1 foundation
-- Multi-company, multi-site masters, people + PIN, devices, audit log, number sequences, sync inbox.
create extension if not exists pgcrypto;

-- ───────────────────────── helpers ─────────────────────────
create or replace function app_touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- Common columns are added by this helper so every table is consistent.
create or replace function app_std_table(t regclass) returns void language plpgsql as $$
begin
  execute format('alter table %s
    add column if not exists created_at timestamptz not null default now(),
    add column if not exists updated_at timestamptz not null default now(),
    add column if not exists created_by uuid,
    add column if not exists updated_by uuid,
    add column if not exists device_id uuid,
    add column if not exists deleted_at timestamptz,
    add column if not exists kodllin_id integer', t);
  execute format('drop trigger if exists trg_touch on %s', t);
  execute format('create trigger trg_touch before update on %s for each row execute function app_touch_updated_at()', t);
end $$;

-- ───────────────────────── organisation ─────────────────────────
create table companies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                -- PEARL, AUTHENTIC
  legal_name text not null,
  gstin text, pan text, address text,
  doc_prefix text not null                  -- challan/invoice series prefix, per financial year
);
select app_std_table('companies');

create table sites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                -- MASMA, SACHIN
  name text not null,
  company_id uuid not null references companies(id),
  address text,
  timezone text not null default 'Asia/Kolkata',
  machine_code_prefix text not null default 'PE',  -- Sachin prefix still to be decided (configurable)
  active boolean not null default true,
  go_live_date date
);
select app_std_table('sites');

create table areas (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id),
  name text not null,
  sort_order int not null default 0,
  unique (site_id, name)
);
select app_std_table('areas');

create table departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                -- LAB, LASER, POLISH, OFFICE
  name text not null
);
select app_std_table('departments');

create table stock_locations (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id),
  department_id uuid references departments(id),
  name text not null,
  unique (site_id, name)
);
select app_std_table('stock_locations');

-- ───────────────────────── people, devices, sessions ─────────────────────────
create type app_role as enum ('admin','supervisor','operator','laser','polish','viewer');

create table people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role app_role not null default 'operator',
  department_id uuid references departments(id),
  home_site_id uuid references sites(id),
  mobile text,
  pin_hash text,                             -- bcrypt ($2a$/$2b$), compatible with bcryptjs offline check
  pin_failed_count int not null default 0,
  pin_locked_until timestamptz,
  active boolean not null default true
);
select app_std_table('people');

create table person_sites (
  person_id uuid not null references people(id) on delete cascade,
  site_id uuid not null references sites(id),
  primary key (person_id, site_id)
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,                  -- the Supabase auth account this phone/PC is signed in with
  site_id uuid not null references sites(id),
  area_id uuid references areas(id),
  label text not null,                       -- "Masma Hall A phone 2"
  kind text not null default 'phone',        -- phone / tablet / office_pc
  last_seen_at timestamptz,
  app_version text,
  active boolean not null default true
);
select app_std_table('devices');

-- A person acting on a device after a PIN check. Created online (server PIN check)
-- or offline (bcrypt check on the phone, then pushed with offline_verified = true).
create table person_sessions (
  id uuid primary key,                       -- generated on the phone
  person_id uuid not null references people(id),
  device_id uuid not null references devices(id),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  offline_verified boolean not null default false
);

-- ───────────────────────── masters ─────────────────────────
create table colors (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, name text not null, sort_order int not null default 0
);
select app_std_table('colors');

create table stress_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, name text not null, description text, sort_order int not null default 0
);
select app_std_table('stress_types');

create table size_bands (
  id uuid primary key default gen_random_uuid(),
  length numeric(8,2) not null, width numeric(8,2) not null,
  thickness_min numeric(8,2), thickness_max numeric(8,2),
  label text not null unique,                -- 10/10/1.21-2.00
  active boolean not null default true
);
select app_std_table('size_bands');

create table moly_types (
  id uuid primary key default gen_random_uuid(),
  kind text not null,                        -- Flat / Groove
  diameter numeric(8,2) not null, thickness numeric(8,2) not null,
  ring_width numeric(8,2), button_details text,
  code text not null unique,
  active boolean not null default true
);
select app_std_table('moly_types');

create table recipes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id),         -- null = all sites
  name text not null, sort_order int not null default 0,
  unique (site_id, name)
);
select app_std_table('recipes');

create type closure_category as enum ('planned','machine_fault','piece_defect','utility','human');
create table closure_reasons (
  id uuid primary key default gen_random_uuid(),
  code text, name text not null unique,
  category closure_category,                 -- to be set by the factory (not guessed)
  active boolean not null default true
);
select app_std_table('closure_reasons');

create table processes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- GROWING, LASER_FACING, LASER_PKT, ...
  name text not null,
  kodllin_name text,
  active boolean not null default false,
  sort_order int not null default 0
);
select app_std_table('processes');

create table parties (
  id uuid primary key default gen_random_uuid(),
  name text not null, kind text not null,    -- supplier / laser_party / polish_party / customer
  gstin text, mobile text, address text,
  active boolean not null default true
);
select app_std_table('parties');

create table shifts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id),
  name text not null, start_time time not null, end_time time not null
);
select app_std_table('shifts');

create table machine_models (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,                 -- "Pearl Exim 6 kW"
  manufacturer text, capacity_kw numeric(6,2),
  reading_ranges jsonb not null default '{}'::jsonb   -- {"power":[min,max], "m_torr":[..]} per model
);
select app_std_table('machine_models');

create table machines (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- PE01 … (global, unique across sites)
  site_id uuid not null references sites(id),
  area_id uuid references areas(id),
  model_id uuid references machine_models(id),
  capacity_kw numeric(6,2),
  manufacturer text, service_no text, division text,
  commissioned_on date,
  plc_tag text,
  status text not null default 'active',     -- active / inactive / decommissioned
  sort_order int not null default 0
);
select app_std_table('machines');

create table checklist_templates (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id),
  name text not null, active boolean not null default true,
  unique (site_id, name)
);
select app_std_table('checklist_templates');

create table checklist_steps (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references checklist_templates(id) on delete cascade,
  step_no int not null, title text not null, requires_pin boolean not null default true,
  unique (template_id, step_no)
);
select app_std_table('checklist_steps');

create table cylinder_types (
  id uuid primary key default gen_random_uuid(),
  name text not null, code text, capacity text
);
select app_std_table('cylinder_types');

create table consumables (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, unit text, hsn_code text, gst_pct numeric(5,2)
);
select app_std_table('consumables');

create table settings (
  key text primary key, value jsonb not null, updated_at timestamptz not null default now()
);

-- ───────────────────────── numbering (server-side only) ─────────────────────────
-- kind: batch_no, chocolate_no, barcode_seed, barcode_block, barcode_chocolate, challan:<company>:<fy> …
create table number_sequences (
  kind text not null, scope text not null default '',
  last_value bigint not null default 0,
  primary key (kind, scope)
);

create or replace function next_number(p_kind text, p_scope text default '') returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  insert into number_sequences(kind, scope, last_value) values (p_kind, p_scope, 1)
  on conflict (kind, scope) do update set last_value = number_sequences.last_value + 1
  returning last_value into v;
  return v;
end $$;
revoke all on function next_number(text, text) from public, anon, authenticated;

-- ───────────────────────── audit log ─────────────────────────
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  table_name text not null, row_id uuid, action text not null,
  person_id uuid, device_id uuid,
  before jsonb, after jsonb
);
create index on audit_log (table_name, row_id);
create index on audit_log (at);

create or replace function app_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare j_old jsonb; j_new jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then j_old := to_jsonb(old) - 'pin_hash'; end if;
  if tg_op in ('INSERT','UPDATE') then j_new := to_jsonb(new) - 'pin_hash'; end if;
  insert into audit_log(table_name, row_id, action, person_id, device_id, before, after)
  values (tg_table_name,
          coalesce((j_new->>'id')::uuid, (j_old->>'id')::uuid),
          tg_op,
          coalesce((j_new->>'updated_by')::uuid, (j_new->>'created_by')::uuid, current_person_id()),
          coalesce((j_new->>'device_id')::uuid, (current_device()).id),
          j_old, j_new);
  return coalesce(new, old);
end $$;

-- ───────────────────────── sync inbox (idempotent offline pushes) ─────────────────────────
create table sync_inbox (
  client_id uuid primary key,                -- UUID made on the phone; replaying is a no-op
  device_id uuid not null references devices(id),
  person_session_id uuid,
  kind text not null,                        -- mutation type, e.g. 'person_session.open'
  payload jsonb not null,
  device_time timestamptz not null,
  received_at timestamptz not null default now(),
  status text not null default 'applied',    -- applied / conflict / rejected
  error text,
  result jsonb
);
create index on sync_inbox (device_id, received_at);

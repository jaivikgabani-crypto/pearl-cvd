-- Pearl CVD · Phase 2 · machine floor schema
-- Pieces (minimal; Phase 3 adds purchases + piece_events ledger), machine state, checklists, batches, cycles, readings, photos.

-- ───────────────────────── pieces (minimal) ─────────────────────────
create table seeds (
  id uuid primary key default gen_random_uuid(),
  seed_no text not null unique,              -- 281126/10/10/0.01-1.20/SC01/PS275_3
  barcode text unique,                       -- 1xxxxxxxxx
  lot_no text,
  site_id uuid not null references sites(id),
  size_band_id uuid references size_bands(id),
  color_id uuid references colors(id),
  stress_id uuid references stress_types(id),
  weight numeric(10,4), length numeric(8,2), width numeric(8,2), height numeric(8,2),
  grow_count int not null default 0,
  status text not null default 'available' check (status in ('available','in_batch','at_laser','scrapped','consumed'))
);
select app_std_table('seeds');

create table chocolates (
  id uuid primary key default gen_random_uuid(),
  chocolate_no text unique,                  -- CH_528 (assigned by server)
  barcode text unique,                       -- 5xxxxxxxxx
  site_id uuid not null references sites(id),
  batch_id uuid,                             -- FK added below
  origin_cycle_id uuid,
  weight numeric(10,3), current_weight numeric(10,3),
  length numeric(8,2), width numeric(8,2), height numeric(8,2),
  color_id uuid references colors(id), stress_id uuid references stress_types(id),
  total_pieces int,
  status text not null default 'available' check (status in ('in_machine','available','at_laser','consumed','completed'))
);
select app_std_table('chocolates');

create table blocks (
  id uuid primary key default gen_random_uuid(),
  block_no text not null unique,             -- PE18/P00272/B36, PE20/P00072/B64/2/1
  barcode text unique,                       -- 3xxxxxxxxx
  site_id uuid not null references sites(id),
  parent_block_id uuid references blocks(id),
  seed_id uuid references seeds(id),
  chocolate_id uuid references chocolates(id),
  size_band_id uuid references size_bands(id),
  color_id uuid references colors(id), stress_id uuid references stress_types(id),
  weight numeric(10,4), length numeric(8,2), width numeric(8,2), height numeric(8,2),
  grow_count int not null default 0,
  seed_separated boolean not null default false,
  status text not null default 'available' check (status in ('available','in_batch','at_laser','scrapped','consumed'))
);
select app_std_table('blocks');

create table molies (
  id uuid primary key default gen_random_uuid(),
  moly_no text not null unique,              -- G/64/4/G/0.5(G40)/0004
  moly_type_id uuid references moly_types(id),
  site_id uuid not null references sites(id),
  status text not null default 'available' check (status in ('available','in_use','scrapped'))
);
select app_std_table('molies');

-- ───────────────────────── machine state ─────────────────────────
create type machine_state_t as enum ('prep_needed','cleaning','available','loaded','operational','down');

create table machine_state (
  machine_id uuid primary key references machines(id),
  state machine_state_t not null default 'prep_needed',
  batch_id uuid, cycle_id uuid, checklist_run_id uuid,
  down_reason text,
  since timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into machine_state(machine_id) select id from machines on conflict do nothing;

create table machine_state_log (
  id bigint generated always as identity primary key,
  machine_id uuid not null references machines(id),
  from_state machine_state_t, to_state machine_state_t not null,
  at timestamptz not null,                   -- when it really happened (device time)
  batch_id uuid, cycle_id uuid, reason text,
  person_id uuid, device_id uuid,
  recorded_at timestamptz not null default now()
);
create index on machine_state_log (machine_id, at);

-- ───────────────────────── checklist runs ─────────────────────────
create table checklist_runs (
  id uuid primary key,                       -- made on the phone
  machine_id uuid not null references machines(id),
  site_id uuid not null references sites(id),
  template_id uuid not null references checklist_templates(id),
  started_at timestamptz not null, completed_at timestamptz,
  status text not null default 'in_progress' check (status in ('in_progress','completed','cancelled'))
);
select app_std_table('checklist_runs');

create table checklist_run_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references checklist_runs(id) on delete cascade,
  step_id uuid not null references checklist_steps(id),
  step_no int not null,
  done_at timestamptz not null,
  done_by uuid not null references people(id),
  remark text,
  pin_verified boolean not null default true,
  unique (run_id, step_no)
);
select app_std_table('checklist_run_steps');

-- ───────────────────────── batches ─────────────────────────
create table batches (
  id uuid primary key,                       -- made on the phone
  batch_no text unique,                      -- PE20/P00336 (assigned by server at sync)
  machine_id uuid not null references machines(id),
  site_id uuid not null references sites(id),
  recipe_id uuid references recipes(id),
  start_type text not null default 'batch' check (start_type in ('batch','chocolate')),
  deposition_area_pct numeric(6,2), layout_diagonal_mm numeric(8,2),
  no_of_moly int, moly_stacking_text text,
  seed_size int check (seed_size between 1 and 200),
  holder_size int check (holder_size between 1 and 200),
  notes text,
  total_pieces int not null default 0, total_weight numeric(10,4) not null default 0,
  loaded_at timestamptz not null,
  status text not null default 'loaded' check (status in ('draft','loaded','growing','completed','cancelled')),
  check (seed_size < holder_size)
);
select app_std_table('batches');
alter table chocolates add constraint chocolates_batch_fk foreign key (batch_id) references batches(id);

create table batch_molies (
  batch_id uuid not null references batches(id) on delete cascade,
  moly_id uuid not null references molies(id),
  position int not null default 0,
  primary key (batch_id, moly_id)
);

create table batch_cells (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references batches(id) on delete cascade,
  cell_no int not null, row int not null, col int not null,
  piece_type text not null check (piece_type in ('seed','block')),
  seed_id uuid references seeds(id), block_id uuid references blocks(id),
  start_weight numeric(10,4), start_length numeric(8,2), start_width numeric(8,2), start_height numeric(8,2),
  unique (batch_id, cell_no), unique (batch_id, row, col),
  check ((piece_type = 'seed' and seed_id is not null and block_id is null) or (piece_type = 'block' and block_id is not null and seed_id is null))
);
select app_std_table('batch_cells');
-- A piece can be in only one active batch (enforced in batch.load); also unique per batch:
create unique index batch_cells_seed_once on batch_cells (batch_id, seed_id) where seed_id is not null;
create unique index batch_cells_block_once on batch_cells (batch_id, block_id) where block_id is not null;

-- ───────────────────────── cycles ─────────────────────────
create table cycles (
  id uuid primary key,                       -- made on the phone
  batch_id uuid not null references batches(id),
  machine_id uuid not null references machines(id),
  site_id uuid not null references sites(id),
  cycle_no int not null,
  run_no text,
  input_type text not null check (input_type in ('batch','chocolate')),
  input_chocolate_id uuid references chocolates(id),
  start_at timestamptz not null, start_entered_at timestamptz not null,
  late_start_reason text, start_remark text, started_by uuid references people(id),
  end_at timestamptz, end_entered_at timestamptz,
  end_reason_id uuid references closure_reasons(id), end_remark text, ended_by uuid references people(id),
  output_chocolate_id uuid references chocolates(id),
  is_final boolean not null default false,
  status text not null default 'running' check (status in ('running','completed','cancelled')),
  -- metrics computed at close (same formulas as Kodllin)
  run_hours numeric(10,2), avg_batch_height numeric(8,2), avg_growth numeric(8,2), net_height numeric(8,2),
  avg_growth_rate numeric(8,2), max_growth_rate numeric(8,2), min_growth_rate numeric(8,2),
  max_seed_size numeric(8,2), mkb_pct numeric(8,2), weight_entering numeric(10,3), net_weight numeric(10,3),
  unique (batch_id, cycle_no)
);
select app_std_table('cycles');
alter table chocolates add constraint chocolates_cycle_fk foreign key (origin_cycle_id) references cycles(id);

create table cycle_cell_heights (
  cycle_id uuid not null references cycles(id) on delete cascade,
  cell_id uuid not null references batch_cells(id),
  start_height numeric(8,2), final_height numeric(8,2),
  primary key (cycle_id, cell_id)
);

-- ───────────────────────── readings (typed now; PLC later, same table) ─────────────────────────
create table readings (
  id uuid primary key,                       -- made on the phone (or by the PLC ingester)
  machine_id uuid not null references machines(id),
  site_id uuid not null references sites(id),
  cycle_id uuid references cycles(id),
  record_type text not null check (record_type in ('pre_process','hourly','plc')),
  taken_at timestamptz not null,
  moly_h numeric, moly_temp numeric, m_torr numeric, total_pcs int, size numeric,
  power numeric, ref_power numeric, chamber numeric, plenum numeric,
  h2 numeric, ch4 numeric, o2 numeric, n2 numeric, ar numeric, temp numeric,
  remark text,
  source text not null default 'manual' check (source in ('manual','plc'))
);
select app_std_table('readings');
create index on readings (machine_id, taken_at desc);

-- ───────────────────────── photos ─────────────────────────
create table photos (
  id uuid primary key,                       -- made on the phone
  site_id uuid not null references sites(id),
  storage_path text not null,                -- bucket "photos"
  entity_type text not null,                 -- batch / cycle / machine / piece
  entity_id uuid not null,
  kind text not null,                        -- plotting / result / front / left_top / ... / piece
  taken_at timestamptz not null
);
select app_std_table('photos');
create index on photos (entity_type, entity_id);

-- ───────────────────────── RLS for new tables ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['seeds','chocolates','blocks','molies','checklist_runs','batches','cycles','readings','photos']
  loop
    execute format('drop trigger if exists trg_stamp on %I', t);
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('drop trigger if exists trg_audit on %I', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
    -- reads by site; all floor writes go through sync_push (security definer), so no direct write policies
    execute format('create policy %I on %I for select to authenticated using (site_id in (select visible_site_ids()))', t||'_read', t);
  end loop;
  foreach t in array array['checklist_run_steps','batch_cells']
  loop
    execute format('drop trigger if exists trg_stamp on %I', t);
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('drop trigger if exists trg_audit on %I', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create policy checklist_run_steps_read on checklist_run_steps for select to authenticated
  using (run_id in (select id from checklist_runs));
create policy batch_cells_read on batch_cells for select to authenticated using (batch_id in (select id from batches));
alter table batch_molies enable row level security;
create policy batch_molies_read on batch_molies for select to authenticated using (batch_id in (select id from batches));
alter table cycle_cell_heights enable row level security;
create policy cycle_cell_heights_read on cycle_cell_heights for select to authenticated using (cycle_id in (select id from cycles));
alter table machine_state enable row level security;
create policy machine_state_read on machine_state for select to authenticated
  using (machine_id in (select id from machines));
alter table machine_state_log enable row level security;
create policy machine_state_log_read on machine_state_log for select to authenticated
  using (machine_id in (select id from machines));

-- New machines get a state row automatically.
create or replace function app_machine_state_row() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into machine_state(machine_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger trg_machine_state_row after insert on machines for each row execute function app_machine_state_row();

-- Admin may edit machines' kW/area and rename people (Phase 1 gap): covered by existing admin update policies.

-- ───────────────────────── photo storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy photos_upload on storage.objects for insert to authenticated with check (bucket_id = 'photos' and public.is_device());
create policy photos_read on storage.objects for select to authenticated using (bucket_id = 'photos' and public.is_device());

-- ───────────────────────── number sequences continue after Kodllin ─────────────────────────
-- NOTE: Kodllin is still in use until cutover; these are re-set from the final import before go-live (Phase 6/7).
insert into number_sequences(kind, scope, last_value) values
  ('batch_no', '', 335), ('chocolate_no', '', 527),
  ('barcode_seed', '', 3683), ('barcode_block', '', 3462), ('barcode_chocolate', '', 526)
on conflict (kind, scope) do update set last_value = greatest(number_sequences.last_value, excluded.last_value);

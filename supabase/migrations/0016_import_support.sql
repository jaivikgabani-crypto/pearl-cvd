-- Pearl CVD · Phase 6 · Kodllin history import support (idempotent re-runs during the parallel period)

-- people named in Kodllin records (not all are app users)
alter table cycles add column if not exists started_by_name text, add column if not exists ended_by_name text,
                   add column if not exists kodllin_stored jsonb;           -- Kodllin's own stored metrics, for the mismatch report
alter table checklist_runs add column if not exists operator_name text;
alter table checklist_run_steps alter column done_by drop not null;
alter table checklist_run_steps add column if not exists done_by_name text;
alter table piece_events add column if not exists kodllin_ref text;
alter table batches add column if not exists kodllin_batch_code text;      -- GBI/0331
alter table cycles add column if not exists kodllin_job_no text;           -- PMI/1504

-- one row per Kodllin record → upserts by kodllin_id
do $$
declare t text;
begin
  foreach t in array array['purchases','seeds','blocks','chocolates','molies','batches','cycles','readings','checklist_runs'] loop
    execute format('create unique index if not exists %I on %I (kodllin_id) where kodllin_id is not null', t || '_kodllin_uq', t);
  end loop;
end $$;
create unique index if not exists piece_events_kodllin_uq on piece_events (piece_type, piece_id, kodllin_ref) where kodllin_ref is not null;

create table if not exists import_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(), finished_at timestamptz,
  source text not null, summary jsonb
);
create table if not exists import_mismatches (
  id bigint generated always as identity primary key,
  run_id bigint references import_runs(id) on delete cascade,
  entity text not null, kodllin_id int, label text, field text not null,
  kodllin_value text, new_value text, note text
);
-- raw Kodllin records not yet modelled (monitoring logs, laser transactions…) kept for later phases
create table if not exists import_raw (
  entity text not null, kodllin_id int not null, data jsonb not null, imported_at timestamptz not null default now(),
  primary key (entity, kodllin_id)
);
alter table import_runs enable row level security; alter table import_mismatches enable row level security; alter table import_raw enable row level security;
create policy import_runs_read on import_runs for select to authenticated using (can('admin.manage'));
create policy import_mismatches_read on import_mismatches for select to authenticated using (can('admin.manage'));

-- Owner 02-12-2026 (photo of the Main sheet filled before a batch): the header fields the app did not have yet.
--   batch:  Seed make (default: supplier of the batch's seeds), Side DLC / All separate, Treatment time
--   cycle:  Microscope checked by (start), Post leak rate (end; "Closed run & approved by" = the person who ends the cycle)
--   checklist: a value on a step (Pre leak rate)
-- Initial / Re-growth Hg and SW are not typed: they are worked out from the cells (average height, total weight).
alter table batches add column if not exists seed_make text, add column if not exists separation text check (separation in ('side_dlc','all_separate')),
                    add column if not exists treatment_time text;
alter table cycles add column if not exists microscope_by uuid references people(id), add column if not exists microscope_by_name text,
                   add column if not exists post_leak_rate numeric;
alter table checklist_run_steps add column if not exists value numeric;

alter function floor_batch_load(jsonb, timestamptz) rename to floor_batch_load_core;
create or replace function floor_batch_load(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_batch_load_core(p, p_at); bid uuid := (p->>'batch_id')::uuid;
begin
  update batches set
    seed_make = coalesce(nullif(trim(p->>'seed_make'), ''),
                         (select pa.name from batch_cells bc join seeds s on s.id = bc.seed_id join purchases pu on pu.id = s.purchase_id join parties pa on pa.id = pu.party_id
                          where bc.batch_id = bid group by pa.name order by count(*) desc limit 1)),
    separation = nullif(p->>'separation', ''), treatment_time = nullif(trim(p->>'treatment_time'), '')
  where id = bid;
  return r;
end $$;

alter function floor_cycle_start(jsonb, timestamptz) rename to floor_cycle_start_core;
create or replace function floor_cycle_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_cycle_start_core(p, p_at); who uuid := nullif(p->>'microscope_by', '')::uuid;
begin
  if who is not null then
    update cycles set microscope_by = who, microscope_by_name = (select name from people where id = who) where id = (p->>'cycle_id')::uuid;
  end if;
  return r;
end $$;

alter function floor_cycle_end(jsonb, timestamptz) rename to floor_cycle_end_core;
create or replace function floor_cycle_end(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_cycle_end_core(p, p_at);
begin
  if jnum(p, 'post_leak_rate') is not null then update cycles set post_leak_rate = jnum(p, 'post_leak_rate') where id = (p->>'cycle_id')::uuid; end if;
  return r;
end $$;

alter function floor_checklist_step(jsonb, timestamptz) rename to floor_checklist_step_core;
create or replace function floor_checklist_step(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_checklist_step_core(p, p_at);
begin
  if jnum(p, 'value') is not null then
    update checklist_run_steps set value = jnum(p, 'value') where run_id = (p->>'run_id')::uuid and step_no = (p->>'step_no')::int;
  end if;
  return r;
end $$;
revoke all on function floor_batch_load_core(jsonb, timestamptz), floor_batch_load(jsonb, timestamptz), floor_cycle_start_core(jsonb, timestamptz), floor_cycle_start(jsonb, timestamptz),
  floor_cycle_end_core(jsonb, timestamptz), floor_cycle_end(jsonb, timestamptz), floor_checklist_step_core(jsonb, timestamptz), floor_checklist_step(jsonb, timestamptz) from public, anon, authenticated;

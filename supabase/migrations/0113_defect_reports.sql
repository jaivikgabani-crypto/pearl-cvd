-- Owner 14-12-2026: "the defect report page appears when the operator or supervisor finds defects and needs to report it, not always
-- when taking a reading; also with every reading the operator can type his observation and the plan, like shut after X hours or
-- continue running". Two things:
--  1. defect_reports: what was seen (defect → number of pieces), which cells, machine events, photos, the plan. Action 'defect.report'
--     (needs floor.reading, like a reading): { report_id, machine_id, defects: {dots: 5, crack: 1}, cells?: [3, 7], events?: ['plasma'],
--     note?, plan?, plan_hours?, photos? }. Read by the owner's run page.
--  2. readings.observation / plan / plan_hours: written with the reading (same plan values).
-- Plans: continue · shut_after (plan_hours) · shut_now · change_param · call_supervisor.
create table if not exists defect_reports (
  id uuid primary key, site_id uuid not null references sites(id), machine_id uuid not null references machines(id),
  cycle_id uuid references cycles(id), batch_id uuid references batches(id), at timestamptz not null,
  defects jsonb not null default '{}'::jsonb, cells int[] not null default '{}', events text[] not null default '{}',
  note text, plan text check (plan in ('continue', 'shut_after', 'shut_now', 'change_param', 'call_supervisor')), plan_hours numeric,
  person_id uuid references people(id));
select app_std_table('defect_reports');
create index if not exists defect_reports_cycle on defect_reports(cycle_id, at);
create index if not exists defect_reports_machine on defect_reports(machine_id, at);
alter table defect_reports enable row level security;
drop policy if exists defect_reports_read on defect_reports;
create policy defect_reports_read on defect_reports for select to authenticated using (site_id in (select visible_site_ids()));
grant select on defect_reports to authenticated;

alter table readings add column if not exists observation text;
alter table readings add column if not exists plan text;
alter table readings add column if not exists plan_hours numeric;
alter table readings drop constraint if exists readings_plan_check;
alter table readings add constraint readings_plan_check check (plan in ('continue', 'shut_after', 'shut_now', 'change_param', 'call_supervisor'));

create or replace function defect_report(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(nullif(p->>'report_id', '')::uuid, gen_random_uuid()); st machine_state; m machines; c cycles; d jsonb := coalesce(p->'defects', '{}'::jsonb);
begin
  if exists (select 1 from defect_reports where id = rid) then return jsonb_build_object('report_id', rid, 'already', true); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid;
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  select * into st from machine_state where machine_id = m.id;
  if st.cycle_id is not null then select * into c from cycles where id = st.cycle_id; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'BAD_DEFECTS'; end if;
  if d = '{}'::jsonb and coalesce(jsonb_array_length(p->'events'), 0) = 0 and nullif(trim(p->>'note'), '') is null then raise exception 'EMPTY_REPORT (nothing was reported)'; end if;
  insert into defect_reports(id, site_id, machine_id, cycle_id, batch_id, at, defects, cells, events, note, plan, plan_hours, person_id, device_id)
  values (rid, m.site_id, m.id, c.id, c.batch_id, p_at, d,
          coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb)) x), '{}'),
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'events', '[]'::jsonb)) x), '{}'),
          nullif(trim(p->>'note'), ''), nullif(p->>'plan', ''), nullif(p->>'plan_hours', '')::numeric, current_person_id(), (current_device()).id);
  perform floor_add_photos(p->'photos', m.site_id, 'defect_report', rid, 'defect');
  return jsonb_build_object('report_id', rid, 'machine', m.code);
end $$;
revoke all on function defect_report(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.view' when 'box.put' then 'stock.view' when 'box.take' then 'stock.view' when 'box.edit' then 'stock.view'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $$;

-- as live 13-12-2026 (0098 onwards), plus defect.report and the reading's observation / plan
create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'defect.report' then return defect_report(p, p_at); end if;
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'box.create' then return box_create(p, p_at); end if;
  if p_kind = 'box.put' then return box_put(p, p_at); end if;
  if p_kind = 'box.take' then return box_take(p, p_at); end if;
  if p_kind = 'box.edit' then return box_edit(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'recipe.change' then return recipe_change(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'reading.add' and (nullif(trim(p->>'observation'), '') is not null or nullif(p->>'plan', '') is not null) then
    update readings set observation = nullif(trim(p->>'observation'), ''), plan = nullif(p->>'plan', ''), plan_hours = nullif(p->>'plan_hours', '')::numeric
     where id = (p->>'reading_id')::uuid;
  end if;
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

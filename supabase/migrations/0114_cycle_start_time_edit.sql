-- Owner 14-12-2026: "an option to edit start time". Correct the start time of the cycle running on a machine (wrong time typed,
-- or the run was entered late). New action 'cycle.start_time' (needs floor.start_cycle): { edit_id, machine_id, start_at, note? }.
-- Every edit is logged in cycle_start_edits (from, to, who, when, why). The new start may not be in the future and may not be
-- before the end of the previous cycle on this machine or of this batch (same rule as 0075). Only adds this; the rest is unchanged (sync functions as in 0113).
create table if not exists cycle_start_edits (
  id uuid primary key, site_id uuid not null references sites(id), machine_id uuid not null references machines(id),
  cycle_id uuid not null references cycles(id), from_start_at timestamptz not null, to_start_at timestamptz not null,
  at timestamptz not null, person_id uuid references people(id), note text);
select app_std_table('cycle_start_edits');
create index if not exists cycle_start_edits_cycle on cycle_start_edits(cycle_id, at);
alter table cycle_start_edits enable row level security;
drop policy if exists cycle_start_edits_read on cycle_start_edits;
create policy cycle_start_edits_read on cycle_start_edits for select to authenticated using (site_id in (select visible_site_ids()));
grant select on cycle_start_edits to authenticated;

create or replace function cycle_start_time(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare eid uuid := coalesce(nullif(p->>'edit_id', '')::uuid, gen_random_uuid()); st machine_state; m machines; c cycles;
        v_new timestamptz := (p->>'start_at')::timestamptz; last_end timestamptz;
begin
  if exists (select 1 from cycle_start_edits where id = eid) then return jsonb_build_object('edit_id', eid, 'already', true); end if;
  if v_new is null then raise exception 'START_TIME_REQUIRED'; end if;
  select * into st from machine_state where machine_id = (p->>'machine_id')::uuid;
  select * into m from machines where id = st.machine_id;
  if st.state is distinct from 'operational' or st.cycle_id is null then raise exception 'NOT_RUNNING (% is not running a cycle)', coalesce(m.code, 'the machine'); end if;
  select * into c from cycles where id = st.cycle_id for update;
  if v_new > greatest(p_at, now()) then raise exception 'START_IN_FUTURE'; end if;
  select max(end_at) into last_end from cycles
   where id <> c.id and deleted_at is null and status = 'completed' and (machine_id = m.id or batch_id = c.batch_id);
  if last_end is not null and v_new < last_end then raise exception 'START_BEFORE_LAST_CYCLE_ENDED (last cycle ended %)', last_end; end if;
  if v_new = c.start_at then return jsonb_build_object('edit_id', eid, 'same', true); end if;
  insert into cycle_start_edits(id, site_id, machine_id, cycle_id, from_start_at, to_start_at, at, person_id, note, device_id)
  values (eid, m.site_id, m.id, c.id, c.start_at, v_new, p_at, current_person_id(), nullif(trim(p->>'note'), ''), (current_device()).id);
  update cycles set start_at = v_new where id = c.id;
  update machine_state set since = v_new where machine_id = m.id and since = c.start_at;
  return jsonb_build_object('edit_id', eid, 'cycle_id', c.id, 'start_at', v_new);
end $$;
revoke all on function cycle_start_time(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_required_permission(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'floor.start_cycle' when 'cycle.start_time' then 'floor.start_cycle'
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
  if p_kind = 'cycle.start_time' then return cycle_start_time(p, p_at); end if;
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

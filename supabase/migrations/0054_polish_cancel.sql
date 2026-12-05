-- Pearl CVD · cancel a polish job sent by mistake (owner 05-12-2026), like the laser: supervisor / admin, a reason is required.
-- Stock pieces go back to their status; batch pieces are simply back in the lab (a cancelled job is not a polish step).
-- action polish.cancel { job_id, reason }. Backward compatible: new columns, permission and action.

alter table polish_jobs add column if not exists cancelled_at timestamptz;
alter table polish_jobs add column if not exists cancelled_by uuid references people(id);
alter table polish_jobs add column if not exists cancel_reason text;

insert into permissions(code, label, grp, sort_order) values ('polish.supervise', 'Cancel a polish job', 'Polish', 51) on conflict (code) do nothing;
insert into role_permissions(role, code) select r::app_role, 'polish.supervise' from unnest(array['admin','supervisor']) r on conflict do nothing;

create or replace function polish_cancel(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j polish_jobs; pp polish_job_pieces; why text := nullif(trim(coalesce(p->>'reason', '')), ''); n int := 0;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status = 'cancelled' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  if why is null then raise exception 'REASON_REQUIRED'; end if;
  for pp in select * from polish_job_pieces where job_id = j.id and cell_id is null loop
    perform set_config('app.event_note', 'Polish ' || coalesce(j.job_no, '') || ' cancelled: ' || why, true);
    perform app_event('polish_cancelled');
    if pp.piece_type = 'seed' then update seeds set status = coalesce(pp.prev_status, 'available') where id = pp.piece_id and status = 'at_polish';
    else update blocks set status = coalesce(pp.prev_status, 'available') where id = pp.piece_id and status = 'at_polish'; end if;
    n := n + 1;
  end loop;
  perform app_event(null); perform set_config('app.event_note', '', true);
  update polish_jobs set status = 'cancelled', cancelled_at = p_at, cancelled_by = current_person_id(), cancel_reason = why where id = j.id;
  return jsonb_build_object('job_id', j.id, 'job_no', j.job_no, 'stock_back', n);
end $$;
revoke all on function polish_cancel(jsonb, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $function$;

CREATE OR REPLACE FUNCTION public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

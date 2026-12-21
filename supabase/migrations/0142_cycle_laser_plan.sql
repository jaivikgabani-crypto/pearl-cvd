-- Laser plan at the Result (owner 21-12-2026, pre-launch): the planned laser processes (Separate, Side DLC, Same Ht Facing, Seed Remove)
-- and a remark, optional, chosen at Make Result and editable later until the laser issue by an Operator, a Shift Incharge (supervisor) or
-- an Admin (never the owner, laser or polish). Printed on the packet label; Laser → Issue pre-ticks them. Action 'cycle.laser_plan'.
alter table cycles add column if not exists laser_plan text[] not null default '{}',
  add column if not exists laser_remark text, add column if not exists laser_plan_at timestamptz, add column if not exists laser_plan_by uuid references people(id);

create or replace function cycle_laser_plan(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_role text; v_by uuid; v_p text[];
begin
  if c.id is null or c.deleted_at is not null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.site_id not in (select visible_site_ids()) then raise exception 'CYCLE_NOT_FOUND'; end if;
  v_by := coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id());
  select case when is_owner then 'owner' else role::text end into v_role from people where id = v_by;
  if coalesce(v_role, '') not in ('operator', 'supervisor', 'admin') then raise exception 'LASER_PLAN_ROLE (an operator, shift incharge or admin sets the laser plan)'; end if;
  if c.output_chocolate_id is not null and exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id
       where i.piece_id = c.output_chocolate_id and j.deleted_at is null) then raise exception 'LASER_ALREADY_ISSUED (change the processes in Laser → Issue)'; end if;
  v_p := array(select distinct x from jsonb_array_elements_text(coalesce(p->'processes', '[]'::jsonb)) x
               where x in ('Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove') order by x);
  update cycles set laser_plan = v_p, laser_remark = nullif(trim(p->>'remark'), ''), laser_plan_at = p_at, laser_plan_by = v_by where id = c.id;
  return jsonb_build_object('cycle_id', c.id, 'processes', to_jsonb(v_p));
end $$;
revoke all on function cycle_laser_plan(jsonb, timestamptz) from public, anon, authenticated;

do $$ declare d text; n text; begin
  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('cycle.laser_plan' in d) = 0 then
    n := replace(d, 'when ''cycle.reopen'' then ''floor.end_cycle''', 'when ''cycle.reopen'' then ''floor.end_cycle'' when ''cycle.laser_plan'' then ''floor.end_cycle''');
    if n = d then raise exception 'sync_required_permission: cycle.reopen line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_apply_core(text, jsonb, timestamptz)'::regprocedure);
  if position('cycle.laser_plan' in d) = 0 then
    n := replace(d, '  if p_kind = ''cycle.reopen'' then return cycle_reopen(p, p_at); end if;',
      '  if p_kind = ''cycle.reopen'' then return cycle_reopen(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''cycle.laser_plan'' then return cycle_laser_plan(p, p_at); end if;');
    if n = d then raise exception 'sync_apply_core: cycle.reopen line not found'; end if; execute n; end if;
end $$;

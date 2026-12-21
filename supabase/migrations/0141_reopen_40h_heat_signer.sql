-- Pre-launch 21-12-2026 (owner):
--  · cycle.reopen ("Resume same cycle, no Result") only for a cycle under 40 h of active methane (SHORT_H in EndCycle.tsx); a cycle of
--    40 h or more must Make Result & close. The app hides the choice; this is the server guard.
--  · heat.round records the person who signed with their PIN (payload signed_by, an active person), like cycle.stage / leak.test,
--    so several operators can sign rounds on one shared phone. Falls back to the signed-in person.
create or replace function cycle_reopen(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_reason text; v_h numeric;
begin
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'running' then raise exception 'RESULT_ALREADY_MADE (the cycle is closed; load the batch as a new cycle)'; end if;
  if c.shutdown_at is null then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  v_h := cycle_deposition_hours(c.id);
  if v_h >= 40 then raise exception 'RESUME_ONLY_UNDER_40H (this cycle has % h of methane: make the Result and close it)', round(v_h, 1); end if;
  select name into v_reason from closure_reasons where id = c.shutdown_reason_id;
  -- the shut-down segment becomes a stop, so a later shut-down edit never moves it; the reason + remark stay on it
  update cycle_segments set end_reason = 'stop',
         note = concat_ws(' · ', 'Shut down' || coalesce(': ' || v_reason, ''), nullif(trim(c.shutdown_note), ''), 'resumed same cycle (no result)' || coalesce(': ' || nullif(trim(p->>'note'), ''), ''))
   where cycle_id = c.id and end_reason = 'shutdown';
  update cycles set shutdown_at = null, shutdown_reason_id = null, shutdown_note = null, shutdown_by = null where id = c.id;
  return jsonb_build_object('cycle_id', c.id, 'reopened', true, 'was_shutdown_at', c.shutdown_at);
end $$;
revoke all on function cycle_reopen(jsonb, timestamptz) from public, anon, authenticated;

create or replace function heat_round(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare hid uuid := coalesce(nullif(p->>'round_id', '')::uuid, gen_random_uuid()); c cycles := sop_cycle(p); n int;
begin
  if exists (select 1 from cycle_heat_treatments where id = hid) then return jsonb_build_object('round_id', hid, 'already', true); end if;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'completed' then raise exception 'RESULT_FIRST (enter the result before heat treatment)'; end if;
  if p->>'result' not in ('pass', 'fail') then raise exception 'STRESS_RESULT_REQUIRED'; end if;
  if exists (select 1 from cycle_heat_treatments where cycle_id = c.id and result = 'pass') then raise exception 'STRESS_ALREADY_PASSED'; end if;
  select coalesce(max(round), 0) + 1 into n from cycle_heat_treatments where cycle_id = c.id;
  insert into cycle_heat_treatments(id, site_id, cycle_id, batch_id, round, furnace, result, note, at, person_id, device_id)
  values (hid, c.site_id, c.id, c.batch_id, n, coalesce(nullif(trim(p->>'furnace'), ''), 'PE15'), p->>'result', nullif(trim(p->>'note'), ''), p_at,
          coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id()), (current_device()).id);
  return jsonb_build_object('round_id', hid, 'round', n, 'result', p->>'result');
end $$;
revoke all on function heat_round(jsonb, timestamptz) from public, anon, authenticated;

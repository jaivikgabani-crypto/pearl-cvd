-- 0137 (owner 20-12-2026): a second leak-test mode, "Timed Δ": start Torr + duration (default 30 min) → end Torr; the phone sends
-- mode 'timed', end_torr and total_s (seconds) with no laps. The 3-lap mode is unchanged (end = start + 0.0010 × laps, total = Σ laps,
-- a pass needs all 3 laps). Leak rate (Torr/min) = (end_torr − start_torr) ÷ (total_s ÷ 60) for both. No table change; re-runnable.
create or replace function cycle_leak_test(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(nullif(p->>'test_id', '')::uuid, gen_random_uuid()); m machines; c cycles; v_phase text := p->>'phase'; laps numeric[];
  v_timed boolean := p->>'mode' = 'timed';
begin
  if exists (select 1 from cycle_leak_tests where id = tid) then return jsonb_build_object('test_id', tid, 'already', true); end if;
  if v_phase = 'post' then c := sop_cycle(p); if c.id is null or c.shutdown_at is null then raise exception 'NOT_SHUT_DOWN (post-leak test is after shut down)'; end if; end if;
  select * into m from machines where id = coalesce(nullif(p->>'machine_id', '')::uuid, c.machine_id);
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  if jnum(p, 'start_torr') is null then raise exception 'START_TORR_REQUIRED'; end if;
  if v_timed then
    laps := '{}';
    if jnum(p, 'end_torr') is null then raise exception 'END_TORR_REQUIRED (timed test)'; end if;
    if coalesce(jnum(p, 'total_s'), 0) <= 0 then raise exception 'DURATION_REQUIRED (timed test)'; end if;
  else
    select coalesce(array_agg(x::numeric), '{}') into laps from jsonb_array_elements_text(coalesce(p->'laps', '[]'::jsonb)) x;
    if p->>'result' = 'pass' and cardinality(laps) <> 3 then raise exception 'THREE_LAPS_NEEDED (a pass needs all 3 laps)'; end if;
  end if;
  insert into cycle_leak_tests(id, site_id, machine_id, cycle_id, batch_id, phase, start_torr, end_torr, laps, total_s, result, started_at, at, note, person_id, device_id)
  values (tid, m.site_id, m.id, c.id, coalesce(nullif(p->>'batch_id', '')::uuid, c.batch_id), v_phase, jnum(p, 'start_torr'),
          case when v_timed then jnum(p, 'end_torr') else jnum(p, 'start_torr') + 0.001 * cardinality(laps) end, laps,
          case when v_timed then jnum(p, 'total_s') else (select sum(x) from unnest(laps) x) end, p->>'result',
          nullif(p->>'started_at', '')::timestamptz, p_at, nullif(trim(p->>'note'), ''), coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id()), (current_device()).id);
  return jsonb_build_object('test_id', tid, 'machine', m.code, 'phase', v_phase, 'result', p->>'result', 'mode', case when v_timed then 'timed' else 'laps' end);
end $$;

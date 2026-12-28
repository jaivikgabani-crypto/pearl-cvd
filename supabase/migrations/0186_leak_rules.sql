-- 0186 (owner 28-12-2026): leak-test pass / fail and the Admin + Owner alert. Additive and re-runnable; no table change, no old row touched.
--  1. cycle_leak_test: a test over the limit is stored 'fail' even if a phone sends 'pass' (an old app, a queued save). Rate in mTorr/min
--     on 2 decimals: 0.70 and up fails; 3-lap: lap 1 at least 150 s, every later lap strictly longer. Same as src/lib/leakRules.ts.
--     It never refuses the save: the floor goes on, the test just says failed.
--  2. floor_snapshot: its leak tests also carry end_torr and total_s, so every screen can show a Timed Δ rate.
--  3. leak_failures: the failed tests nobody has passed since (newest per machine + phase), for the Admin / Owner alerts; still listed
--     after the cycle result is saved, when the test has left the floor snapshot.
create or replace function cycle_leak_test(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(nullif(p->>'test_id', '')::uuid, gen_random_uuid()); m machines; c cycles; v_phase text := p->>'phase'; laps numeric[];
  v_timed boolean := p->>'mode' = 'timed'; v_result text := p->>'result'; v_total numeric; v_delta numeric;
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
    v_total := jnum(p, 'total_s'); v_delta := jnum(p, 'end_torr') - jnum(p, 'start_torr');
  else
    select coalesce(array_agg(x::numeric order by n), '{}') into laps from jsonb_array_elements_text(coalesce(p->'laps', '[]'::jsonb)) with ordinality as l(x, n);
    if v_result = 'pass' and cardinality(laps) <> 3 then raise exception 'THREE_LAPS_NEEDED (a pass needs all 3 laps)'; end if;
    select sum(x) into v_total from unnest(laps) x; v_delta := 0.001 * cardinality(laps);
    if (cardinality(laps) >= 1 and laps[1] < 150) or (cardinality(laps) >= 2 and laps[2] <= laps[1]) or (cardinality(laps) >= 3 and laps[3] <= laps[2]) then v_result := 'fail'; end if;
  end if;
  if v_total > 0 and round(v_delta * 1000 / (v_total / 60), 2) >= 0.70 then v_result := 'fail'; end if;
  insert into cycle_leak_tests(id, site_id, machine_id, cycle_id, batch_id, phase, start_torr, end_torr, laps, total_s, result, started_at, at, note, person_id, device_id)
  values (tid, m.site_id, m.id, c.id, coalesce(nullif(p->>'batch_id', '')::uuid, c.batch_id), v_phase, jnum(p, 'start_torr'),
          case when v_timed then jnum(p, 'end_torr') else jnum(p, 'start_torr') + 0.001 * cardinality(laps) end, laps, v_total, v_result,
          nullif(p->>'started_at', '')::timestamptz, p_at, nullif(trim(p->>'note'), ''), coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id()), (current_device()).id);
  return jsonb_build_object('test_id', tid, 'machine', m.code, 'phase', v_phase, 'result', v_result, 'mode', case when v_timed then 'timed' else 'laps' end);
end $$;

do $$
declare d text := pg_get_functiondef('public.floor_snapshot()'::regprocedure); n text;
begin
  if position('''total_s'', t.total_s' in d) > 0 then return; end if;   -- already done
  n := replace(d, '''laps'', t.laps, ''batch_id'', t.batch_id,', '''laps'', t.laps, ''end_torr'', t.end_torr, ''total_s'', t.total_s, ''batch_id'', t.batch_id,');
  if n = d then raise exception 'floor_snapshot leak_tests end_torr: pattern not found'; end if;
  execute n;
end $$;

create or replace function leak_failures(p_hours int default 72) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'end_torr', t.end_torr,
      'laps', t.laps, 'total_s', t.total_s, 'at', t.at, 'machine', m.code, 'by', pe.name) order by t.at desc), '[]'::jsonb)
  from (select distinct on (x.machine_id, x.phase) x.* from cycle_leak_tests x
        where x.deleted_at is null and x.site_id = any(array(select visible_site_ids()))
          and x.at > now() - make_interval(hours => greatest(1, least(coalesce(p_hours, 72), 720)))
        order by x.machine_id, x.phase, x.at desc) t
  join machines m on m.id = t.machine_id left join people pe on pe.id = t.person_id
  where t.result = 'fail' $$;
revoke all on function leak_failures(int) from public, anon;
grant execute on function leak_failures(int) to authenticated;

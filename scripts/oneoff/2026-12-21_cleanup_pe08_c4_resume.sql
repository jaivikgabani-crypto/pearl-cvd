-- 21-12-2026 one-off (owner): PE08 / PE08/P00344 (NOV01-26) Cycle 4 — revert the glitchy 15:34–17:42 IST taps and the
-- premature 17:42 Result (typo 95.695 ct) and put C4 back in the clean "reopened, methane stopped" state, so Sharad taps
-- Resume methane. The pieces are physically in PE08 (owner confirmed); the 18:49 P1121 chamber-load/condition rows were a wrong pick.
-- Undoes exactly what floor_cycle_end_core + cycle_laser_plan + cycle_shutdown wrote (no chocolate, no batch_continuations,
-- no new blocks were made: the cells are blocks). Keeps the real prep: 17:38 chamber open / back clean / post leak, 17:43
-- cleaning checklist, 17:44 chamber load + condition check, 18:06 pre-leak pass, 18:10 O2 x2 (linked to C4).
-- Does NOT start methane, does NOT create Cycle 5, does NOT touch C3 or any other batch/machine.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  m_id uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02';   -- PE08
  b_id uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561';   -- PE08/P00344
  c4   uuid := 'b9136c43-4a94-48cd-9876-de556f2ae803';   -- Cycle 4
  c4_start timestamptz := '2026-12-21 04:45:00+05:30';
  c4_stop  timestamptz := '2026-12-21 08:20:00+05:30';
  v_note text := 'Real 04:45–08:20 (3:35 h) run; glitchy 15:34–17:42 taps and typo 95.695 Ct Result reverted before Resume methane.';
begin
  -- guards
  if (select status from cycles where id = c4) <> 'completed' then raise exception 'C4 is not in the Result-made state'; end if;
  if exists (select 1 from cycles where batch_id = b_id and cycle_no >= 5) then raise exception 'a Cycle 5 exists'; end if;
  if exists (select 1 from cycles where machine_id = m_id and status = 'running' and deleted_at is null) then raise exception 'PE08 has a running cycle'; end if;
  if (select state from machine_state where machine_id = m_id) <> 'available' then raise exception 'PE08 state changed'; end if;
  if exists (select 1 from batch_continuations where batch_id = b_id) then raise exception 'unexpected continuation row'; end if;
  if (select count(*) from cycle_segments where cycle_id = c4) <> 2
     or not exists (select 1 from cycle_segments where cycle_id = c4 and seq = 1 and start_at = c4_start and end_at = c4_stop and end_reason = 'stop')
    then raise exception 'C4 segments are not as expected'; end if;

  -- 1. undo the Result (floor_cycle_end_core) + the RG laser plan (cycle_laser_plan) + the 17:34 shut-down (cycle_shutdown)
  update cycles set status = 'running', end_at = null, end_entered_at = null, end_reason_id = null, end_remark = null,
         ended_by = null, ended_by_name = null, output_chocolate_id = null, is_final = false, output_type = 'chocolate',
         output_weight = null, net_weight = null, run_hours = null, avg_growth = null, net_height = null,
         avg_growth_rate = null, max_growth_rate = null, min_growth_rate = null, max_seed_size = null, mkb_pct = null,
         post_leak_rate = null, weight_entering = 95.965, avg_batch_height = 1.57,
         laser_plan = '{}', laser_remark = null, laser_plan_at = null, laser_plan_by = null,
         shutdown_at = null, shutdown_reason_id = null, shutdown_note = null, shutdown_by = null,
         start_remark = concat_ws(' · ', start_remark, v_note)
   where id = c4;
  update cycle_cell_heights set final_height = null, final_weight = null where cycle_id = c4;
  -- the Result set the 54 grown blocks' height to the final height: back to the C4 start height (weights were and stay NULL)
  perform set_config('app.importing', 'on', true);
  perform set_config('app.event_note', 'C4 Result reverted (typo 95.695 ct) · CUTOVER 21-12-2026', true);
  update blocks k set height = h.start_height, weight = null
    from batch_cells bc join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c4
   where bc.batch_id = b_id and bc.held_at_cycle is null and k.id = bc.block_id;
  perform set_config('app.event_note', '', true);
  perform set_config('app.importing', 'off', true);
  update photos set deleted_at = now()
   where entity_type = 'cycle' and entity_id = c4 and kind in ('result', 'shutdown') and created_at > '2026-12-21 15:30:00+05:30' and deleted_at is null;

  -- 2. keep only the real 04:45–08:20 methane segment (ended 'stop', as cycle_reopen leaves it); drop the 17:09–17:34 one
  delete from cycle_segments where cycle_id = c4 and seq = 2;

  -- 3. machine back to the open C4 (as floor_cycle_start_core left it); Sharad's 17:43 cleaning checklist stays on it
  perform floor_set_state(m_id, 'operational', c4_start, b_id, c4, (select checklist_run_id from machine_state where machine_id = m_id));

  -- 4. Sharad's real prep for this batch → linked to C4; the 18:49 P1121 rows on PE08 were a wrong pick → soft-deleted
  update cycle_stages set cycle_id = c4
   where machine_id = m_id and batch_id = b_id and cycle_id is null and deleted_at is null and at > '2026-12-21 17:30:00+05:30';
  update cycle_leak_tests set cycle_id = c4
   where machine_id = m_id and batch_id = b_id and cycle_id is null and phase = 'pre' and deleted_at is null and at > '2026-12-21 17:30:00+05:30';
  update cycle_stages set deleted_at = now(), note = concat_ws(' · ', note, 'Wrong batch picked on PE08 (P00344 is in the machine) · removed 21-12-2026')
   where id in ('50c6e0ed-71df-401e-8144-4ae688b50bfd', 'f830fa96-71d3-4351-b8b7-4860cd93c635') and deleted_at is null;

  -- checks
  if cycle_deposition_hours(c4) <> 3.583 then raise exception 'deposition hours %', cycle_deposition_hours(c4); end if;
  if (select count(*) from batch_cells where batch_id = b_id and held_at_cycle is null) <> 54
     or (select count(*) from batch_cells where batch_id = b_id and held_at_cycle = 4) <> 15 then raise exception 'cell counts changed'; end if;
  if exists (select 1 from blocks where id in (select block_id from batch_cells where batch_id = b_id) and status <> 'in_batch') then raise exception 'a block left in_batch'; end if;
  if (select sum(height) from blocks where id in (select block_id from batch_cells where batch_id = b_id and held_at_cycle is null)) <> 84.88 then raise exception 'block heights not restored'; end if;
end $$;
commit;

-- 22-12-2026: PE09 NOV02-26 (Kodllin PE09/P00331) ready for Cycle 2 in PE09's Continue picker (owner request, one transaction).
-- Merge duplicate P1061 into P1100 · receive LJ/0048 (28 faced, 93.440 ct) and PJ/0020 back to the lab · 28 verified heights.
-- Cycle 2 is NOT created; PE09 machine state and P1122 are not touched.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  p1100 uuid := 'ce035b00-7000-4696-89ea-b9c3b48c0ca3';
  p1061 uuid := 'bb280275-8002-4c0e-8bd8-610bdc9b6910';
  c1    uuid := '9d3088cf-10ff-4f79-8537-39efe647e4bb';   -- P1100 Cycle 1
  k1    uuid := '25bbe940-bc2c-40c4-b97d-17ac6365e87e';   -- P1061 Cycle 1 (Kodllin job 900001554)
  k2    uuid := '7d6a6d17-9ea6-466a-944f-1dda8920e849';   -- P1061 Cycle 2 (cancelled test, already deleted)
  lj    uuid := 'bae154b7-567a-4e53-9b8a-f57fee92445e';   -- LJ/0048
  lin   uuid := '834514c9-3a03-4122-8feb-b5898698e7eb';   -- its CH_1079 input
  ch    uuid := 'fcc67ab6-11f5-46b8-8597-a7d2b1b676c6';   -- CH_1079
  pj20  uuid := '63064ff2-6161-4b61-b26d-fe143cbd5b6c';   -- PJ/0020
  p1122_cycle uuid := '422d4327-c656-4872-b0a5-c2186386b62b';
  jay   uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  hts numeric[] := array[2.37,2.34,2.36,2.32,2.42, 2.38,2.30,2.29,2.29,2.29,2.30, 2.31,2.27,2.25,2.24,2.27,2.33,
                         2.35,2.30,2.26,2.27,2.30,2.33, 2.40,2.35,2.32,2.34,2.37];
  t_at timestamptz := now();
  oA uuid := gen_random_uuid();
  p1122_before text; n int; r record;
begin
  -- ── guards: as found in the 22-12 read-only check ──
  if array_length(hts, 1) <> 28 or (select sum(x) from unnest(hts) x) <> 64.92 then raise exception 'height list is not 28 / 64.92'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id
       where bc.batch_id = p1100 and bc.deleted_at is null and bc.held_at_cycle is null and bc.cell_no between 1 and 28) <> 28
     or (select count(*) from batch_cells where batch_id = p1100 and deleted_at is null) <> 28 then raise exception 'P1100 does not have cells 1-28'; end if;
  if (select kodllin_id from batches where id = p1061) is distinct from 340 or (select deleted_at from batches where id = p1061) is not null then raise exception 'P1061 changed'; end if;
  if exists (select 1 from cycles where batch_id = p1100 and cycle_no >= 2) then raise exception 'P1100 already has a Cycle 2'; end if;
  if (select status from laser_job_inputs where id = lin) <> 'pending' or (select status from laser_jobs where id = lj) <> 'issued' then raise exception 'LJ/0048 changed'; end if;
  if (select status from polish_jobs where id = pj20) <> 'issued' then raise exception 'PJ/0020 changed'; end if;
  select to_jsonb(c)::text into p1122_before from cycles c where id = p1122_cycle;

  perform set_config('app.event_note', 'CUTOVER 22-12-2026: PE09 NOV02-26 (PE09/P00331) ready for Cycle 2', true);

  -- ── 1. retire P1061, merge its Kodllin genealogy into P1100 ──
  update cycles set kodllin_id = null, deleted_at = coalesce(deleted_at, now()),
         end_remark = concat_ws(' · ', end_remark, 'Merged into P1100 C1 on 22-12-2026 (duplicate of PE09/P00331)') where id in (k1, k2);
  update batches set kodllin_id = null, kodllin_batch_code = null, deleted_at = now(),
         notes = concat_ws(' · ', notes, 'Duplicate of PE09/P00331: merged into P1100 on 22-12-2026') where id = p1061;
  update seeds s set status = 'consumed' from batch_cells bc where bc.batch_id = p1061 and bc.seed_id = s.id and s.status = 'in_batch';
  get diagnostics n = row_count; if n <> 28 then raise exception 'consumed % P1061 seeds, expected 28', n; end if;
  update blocks k set status = 'scrapped', deleted_at = now(), scrap_reason = 'Stray test block from cancelled P1061 Cycle 2 (cutover 22-12-2026)'
    from batch_cells bc where bc.batch_id = p1061 and bc.block_id = k.id and k.block_no in ('B21542','B21543','B21544','B21545','B21546');
  get diagnostics n = row_count; if n <> 5 then raise exception 'retired % test blocks, expected 5', n; end if;

  update batches set kodllin_id = 340, kodllin_batch_code = 'GBI/0332', status = 'growing',
         former_nos = coalesce(former_nos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('no', 'PE09/P00331', 'at', now()), jsonb_build_object('no', 'P1061', 'at', now())),
         notes = concat_ws(' · ', notes, 'PE16/APR02-26=25PCS & LAB STOCK =3PCS (merged from P1061 / PE09/P00331). C1 moly: 4mm Flat 75Ø + 4.0/0.5/50/64Ø, Recipe M-1, Treatment 17.06+17.06.')
   where id = p1100;
  update cycles set start_at = '2026-11-25 13:42:00+05:30', end_at = '2026-12-08 07:01:00+05:30', weight_entering = 38.065,
         kodllin_id = 900001554, is_final = false,
         start_remark = concat_ws(' · ', start_remark, 'Kodllin growing job PMI/1538 (900001554) · 28 pcs, 38.065 ct, 0.81 mm (PE16/APR02-26 25 pcs + lab stock 3 pcs)')
   where id = c1;

  -- ── 2. receive LJ/0048 back to the lab (28 faced pieces, 93.440 ct) ──
  update laser_jobs set batch_id = p1100 where id = lj;
  update handovers set status = 'accepted', done_at = t_at, done_by = jay where id = lj and status = 'pending_receipt';
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, heights, dest, note, at, person_id)
  values (oA, lj, lin, 'A', 'Same Ht Facing', 28, 93.440, (select jsonb_agg(jsonb_build_object('post', x) order by i) from unnest(hts) with ordinality u(x, i)), 'lab',
          '28 pcs faced & returned for PE09 NOV02-26 Cycle 2 (avg height 2.31 mm / exact 2.3186; pre-leak 0.29 from 0.0083->0.0159 over 26 min)', t_at, jay);
  insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
  values (gen_random_uuid(), lj, lin, 'same_piece', 'chocolate', ch, 'CH_1079', 93.440);
  -- one row per cell with its faced height: Continue prefills from these
  insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, height)
  select gen_random_uuid(), lj, lin, 'cell_piece', 'block', k.id, k.block_no, bc.cell_no, hts[bc.cell_no]
    from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1100 and bc.deleted_at is null;
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena, returned_by = jay where id = lin;
  perform laser_job_totals(lj, t_at);
  update chocolates set status = 'available', current_weight = 93.440 where id = ch;

  -- ── 3. PJ/0020 back from polish; its 26 blocks to available (not in P1100's cells) ──
  update handovers set status = 'accepted', done_at = t_at, done_by = satya where id = pj20 and status = 'pending_receipt';
  update polish_jobs set status = 'received', received_at = t_at, received_by = deena, returned_by = satya,
         notes = concat_ws(' · ', notes, 'Returned from Polish on 22-12-2026; P1100 moving into Cycle 2 (28 pcs)') where id = pj20;
  update blocks k set status = 'available' from polish_job_pieces pp where pp.job_id = pj20 and pp.piece_id = k.id and k.status = 'at_polish';
  get diagnostics n = row_count; if n <> 26 then raise exception 'returned % PJ/0020 blocks, expected 26', n; end if;

  -- ── 4. the 28 cells: blocks in_batch with the verified heights + Cycle 1 final heights ──
  for r in select bc.id cell_id, bc.cell_no, bc.block_id from batch_cells bc where bc.batch_id = p1100 and bc.deleted_at is null order by bc.cell_no loop
    update blocks set status = 'in_batch', height = hts[r.cell_no] where id = r.block_id;
    insert into cycle_cell_heights(cycle_id, cell_id, final_height) values (c1, r.cell_id, hts[r.cell_no])
    on conflict (cycle_id, cell_id) do update set final_height = excluded.final_height;
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select round(avg((value)::numeric), 4) from jsonb_each_text(batch_now_heights(p1100))) <> 2.3186
     or (select count(*) from jsonb_each_text(batch_now_heights(p1100))) <> 28 then raise exception 'Continue prefill is not 28 heights averaging 2.3186'; end if;
  if batch_weight_now(p1100) <> 93.440 then raise exception 'weight now is %', batch_weight_now(p1100); end if;
  if batch_route(p1100)->>'at' <> 'lab' then raise exception 'P1100 route is %', batch_route(p1100)->>'at'; end if;
  if exists (select 1 from handovers h where h.status = 'pending_receipt' and h.id in (lj, pj20)) then raise exception 'pending handover left'; end if;
  if exists (select 1 from cycles where batch_id = p1100 and cycle_no >= 2) then raise exception 'Cycle 2 appeared'; end if;
  if (select to_jsonb(c)::text from cycles c where id = p1122_cycle) is distinct from p1122_before then raise exception 'P1122 changed'; end if;
end $$;
commit;

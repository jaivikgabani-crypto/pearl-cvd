-- 21-12-2026 cutover: sync Laser + Polish to the live ground-truth lists (owner request, one transaction).
-- Laser: 6 in-house jobs on Jay + Paresh's LJ/0037, LJ/0043 untouched. Polish: 6 jobs on Satyaban (Lots A–F, 131 pcs in DB).
-- No reactor cycle is touched; P1062 is left as it is.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  site  uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  jay   uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  nihar uuid := '9973cd6b-753e-40ad-bea9-1a8da52c194d';   -- active Nihar
  nihar_old uuid := '9beaad9c-fe9c-49de-afad-669737893098';   -- inactive Nihar: the 20-12 jobs were issued to this one
  g03   uuid := '8b9d9116-71cd-44fe-bfc9-2145c2d38ca5';
  white uuid := '013902d1-f9e0-45d7-a6a6-6176396d992f';
  t_at  timestamptz := '2026-12-21 18:30:00+05:30';
  -- batches
  bA uuid := '23719d94-e2cf-4dc5-acd5-651dd282eff2';  -- PE08/P00349 PE08 NOV02-26
  bB uuid := 'ec0749c4-ce05-41a0-8ff3-f8bb415b20fd';  -- P1033 PE22 MAY03-26 (soft-deleted)
  bC uuid := '5b827238-687d-4539-95e0-d4ef99dcb9c7';  -- P1018 PE10 APR03-26
  bD uuid := '0784e812-313d-4ef1-ae8f-b8c8a3e8ea2f';  -- P1071 PE26 DEC01-26
  bE uuid := 'e98ee65d-7bf3-492b-8c58-80b4301b61a3';  -- P1145 PE16 NOV02-26
  bF uuid := 'ce035b00-7000-4696-89ea-b9c3b48c0ca3';  -- P1100 PE09 NOV02-26
  bJ uuid := '73591c2a-de5f-47cc-8a5c-4890a31f99f5';  -- P1079 PE06 DEC01-26
  lj34 uuid; lj47 uuid; in34 uuid := 'db054015-2626-45d3-b6bf-37706470eda6'; in47 uuid := 'ac1824cc-724a-417b-b2e4-e87395d15364';
  oD uuid := gen_random_uuid(); oE uuid := gen_random_uuid();
  pA uuid := gen_random_uuid(); pB uuid := gen_random_uuid(); pC uuid := gen_random_uuid();
  pD uuid := gen_random_uuid(); pE uuid := gen_random_uuid(); pF uuid := gen_random_uuid();
  n int; sn bigint; pid uuid; r record;
  stale text[] := array['PJ/0006','PJ/0007','PJ/0009','PJ/0010','PJ/0011','PJ/0012'];
  inhouse text[] := array['LJ/0044','LJ/0045','LJ/0046','LJ/0048','LJ/0049','LJ/0050'];
  paresh_before text; paresh_after text;
begin
  -- ── guards: the DB is still as found in the 21-12 read-only diff ──
  if (select count(*) from polish_jobs where job_no = any(stale) and status = 'issued') <> 6 then raise exception 'stale polish jobs changed'; end if;
  if (select count(*) from laser_jobs where job_no = any(inhouse || array['LJ/0034','LJ/0047']) and status = 'issued' and issued_to_person in (nihar, nihar_old)) <> 8 then raise exception 'Nihar laser jobs changed'; end if;
  if (select count(*) from laser_job_inputs where id in (in34, in47) and status = 'pending' and vault_status is null) <> 2 then raise exception 'LJ/0034/0047 inputs changed'; end if;
  if (select deleted_at from batches where id = bB) is null then raise exception 'P1033 is no longer deleted'; end if;
  if exists (select 1 from polish_jobs where batch_id in (bA, bB, bC, bD, bE, bF) and status = 'issued') then raise exception 'a lot already has an open polish job'; end if;
  select string_agg(to_jsonb(j)::text, '|' order by job_no) into paresh_before from laser_jobs j where job_no in ('LJ/0037','LJ/0043');
  select id into lj34 from laser_jobs where job_no = 'LJ/0034';
  select id into lj47 from laser_jobs where job_no = 'LJ/0047';

  perform set_config('app.event_note', 'CUTOVER 21-12-2026: Laser/Polish live list sync', true);

  -- ── 1. close the 6 stale polish jobs (the trigger cancels their pending handovers) ──
  update polish_jobs set status = 'cancelled', cancelled_at = now(), cancelled_by = deena,
         cancel_reason = 'CUTOVER_CLEANUP: Not on 21-12-2026 live Polish status list',
         notes = concat_ws(' · ', notes, 'CUTOVER_CLEANUP: Not on 21-12-2026 live Polish status list')
   where job_no = any(stale) and status = 'issued';
  update handovers set status = 'cancelled', done_at = now(), done_by = deena, reason = 'CUTOVER_CLEANUP: Not on 21-12-2026 live Polish status list'
   where id in (select id from polish_jobs where job_no = any(stale)) and status = 'pending_receipt';

  -- ── 2. receive LJ/0034 (Lot D) and LJ/0047 (Lot E) into polish ──
  -- their pending Nihar handovers block the receive, so close them first
  update handovers set status = 'cancelled', done_at = now(), done_by = deena, reason = 'CUTOVER 21-12-2026: received straight into Polish (Nihar on leave)'
   where id in (lj34, lj47) and status = 'pending_receipt';
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, heights, dest, note, at, person_id)
  values (oD, lj34, in34, 'A', 'Slice', 52, 148.86, '[]', 'polish', 'CUTOVER_BACKLOG: 31 blocks sliced to 52 seeds; post-slice weight TBD', t_at, deena),
         (oE, lj47, in47, 'A', null, 31, 69.71, '[]', 'polish', 'CUTOVER_BACKLOG: Moved to Polish on 21-12-2026; post-laser weight TBD', t_at, deena);
  insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
  select gen_random_uuid(), i.job_id, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, i.issue_weight from laser_job_inputs i where i.id in (in34, in47);
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena where id in (in34, in47);
  perform laser_job_totals(lj34, t_at);
  perform laser_job_totals(lj47, t_at);
  update laser_jobs set notes = concat_ws(' · ', notes, 'CUTOVER 21-12-2026: received into Polish') where id in (lj34, lj47);
  update chocolates set status = 'consumed' where chocolate_no in ('CH_1083', 'CH_1100');

  -- ── 3. the 6 live in-house laser jobs: Nihar → Jay, exact processes ──
  update laser_jobs set issued_to_person = jay where job_no = any(inhouse);
  update handovers set to_person = jay where id in (select id from laser_jobs where job_no = any(inhouse)) and status = 'pending_receipt' and to_person in (nihar, nihar_old);
  update laser_jobs set processes = array['Same Ht Facing'] where job_no in ('LJ/0048', 'LJ/0044');
  update laser_jobs set processes = array['Separate'] where job_no in ('LJ/0045', 'LJ/0046');
  update laser_jobs set processes = null, notes = concat_ws(' · ', notes, '21-12-2026 live list: Stock at laser (slicing)') where job_no = 'LJ/0050';
  update chocolates set batch_id = bJ where chocolate_no = 'CH_577' and batch_id is null;
  update laser_jobs set batch_id = coalesce(batch_id, bJ), processes = array['Same Ht Facing'],
         notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG: 36 pcs in CH_577 vs 38 pcs on 21-12 Laser slip') where job_no = 'LJ/0049';

  -- ── 4. the 6 live polish jobs (Satyaban, issued 18:30 by Deenanath) ──
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, status, issued_at, issued_to, issued_by, ghanti_id, laser_output_id, notes) values
   (pA, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bA, site, 1, 1, 'growth', 'issued', t_at, satya, deena, g03, null,
    '20x20 (G03 Shubham) - 8 of 12 pcs issued per 21-12 list - CUTOVER_BACKLOG: verify exact 8 piece IDs (cells 1-8 taken)'),
   (pB, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bB, site, null, 1, 'growth', 'issued', t_at, satya, deena, g03, null,
    'Restored P1033 for 21-12 live Polish (20x20, G03 Shubham)'),
   (pC, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bC, site, 1, 1, 'growth', 'issued', t_at, satya, deena, g03, null,
    '20x20 (G03 Shubham) - CUTOVER_BACKLOG: 7 blocks in P1018 vs 8 pcs on 21-12 Polish list'),
   (pD, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bD, site, 1, 1, 'seed', 'issued', t_at, satya, deena, null, oD,
    'From laser LJ/0034 · PE26 DEC01-26 · A · 52 seeds · CUTOVER_BACKLOG: 52 seeds sliced from 31 blocks of CH_1083 / LJ/0034, individual weights/heights TBD'),
   (pE, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bE, site, 1, 1, 'growth', 'issued', t_at, satya, deena, null, oE,
    'From laser LJ/0047 · PE16 NOV02-26 · A · 31 pcs'),
   (pF, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), bF, site, 1, 1, 'growth', 'issued', t_at, satya, deena, null, null,
    'CUTOVER_BACKLOG: 26-pc Polish split of PE09 NOV02-26 alongside 28-pc Laser split LJ/0048, individual weights/heights TBD');
  update laser_outputs set polish_job_id = pD where id = oD;
  update laser_outputs set polish_job_id = pE where id = oE;

  -- Lot A: cells 1-8 of PE08/P00349 (8 seeds); cells 9-12 stay in_batch
  for r in select bc.* from batch_cells bc where bc.batch_id = bA and bc.deleted_at is null order by bc.cell_no limit 8 loop
    insert into polish_job_pieces(id, job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    select gen_random_uuid(), pA, r.id, r.cell_no, r.piece_type, coalesce(r.seed_id, r.block_id), coalesce(s.seed_no, k.block_no), coalesce(s.height, k.height), 1, 'growth', coalesce(s.status, k.status)
      from (select 1) x left join seeds s on s.id = r.seed_id left join blocks k on k.id = r.block_id;
    update seeds set status = 'at_polish' where id = r.seed_id;
    update blocks set status = 'at_polish' where id = r.block_id;
  end loop;

  -- Lot B: restore P1033 + its 7 blocks, all to polish
  update batches set deleted_at = null, notes = concat_ws(' · ', notes, 'Restored 21-12-2026 for live Polish (PE20/PE22 MAY03-26, 7 pcs)') where id = bB;
  update blocks k set deleted_at = null from batch_cells bc where bc.batch_id = bB and bc.block_id = k.id;
  -- Lots B, C, E: every cell block of the batch
  for r in select bc.*, j.id jid from batch_cells bc join (values (bB, pB), (bC, pC), (bE, pE)) j(bid, id) on j.bid = bc.batch_id
            where bc.deleted_at is null and bc.block_id is not null order by bc.batch_id, bc.cell_no loop
    insert into polish_job_pieces(id, job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    select gen_random_uuid(), r.jid, r.id, r.cell_no, 'block', k.id, k.block_no, k.height, 1, 'growth', k.status from blocks k where k.id = r.block_id;
    update blocks set status = 'at_polish' where id = r.block_id;
  end loop;
  update chocolates set status = 'consumed' where chocolate_no = 'CH_1019';   -- leaves BOX-1 (trigger), as for other polished lots

  -- Lot D: 52 seeds sliced from CH_1083
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: 52 seeds sliced from 31 blocks of CH_1083 / LJ/0034, individual weights/heights TBD', true);
  for n in 1..52 loop
    sn := next_number('barcode_seed'); pid := gen_random_uuid();
    insert into seeds(id, seed_no, barcode, lot_no, site_id, color_id, status, origin, from_batch_id)
    values (pid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE26/DEC01-26', site, white, 'at_polish', 'slice', bD);
    insert into polish_job_pieces(id, job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    values (gen_random_uuid(), pD, null, n, 'seed', pid, 'S' || sn, null, 1, 'seed', 'available');
  end loop;

  -- Lot F: 26 new blocks of PE09 NOV02-26 for polish
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: 26-pc Polish split of PE09 NOV02-26 alongside 28-pc Laser split LJ/0048, individual weights/heights TBD', true);
  for n in 1..26 loop
    sn := next_number('barcode_block'); pid := gen_random_uuid();
    insert into blocks(id, block_no, barcode, site_id, color_id, grow_count, status)
    values (pid, 'B' || sn, '3' || lpad(sn::text, 9, '0'), site, white, 1, 'at_polish');
    insert into polish_job_pieces(id, job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    values (gen_random_uuid(), pF, null, n, 'block', pid, 'B' || sn, null, 1, 'growth', 'available');
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select string_agg((select count(*) from polish_job_pieces where job_id = u.id)::text, ',' order by u.ord) from unnest(array[pA,pB,pC,pD,pE,pF]) with ordinality u(id, ord)) <> '8,7,7,52,31,26'
    then raise exception 'polish piece counts wrong'; end if;
  if (select count(*) from polish_jobs where status = 'issued') <> 6 then raise exception 'open polish jobs <> 6'; end if;
  if (select count(*) from laser_jobs where status in ('issued','partly_received') and deleted_at is null) <> 8 then raise exception 'open laser jobs <> 8'; end if;
  if (select status from laser_jobs where id = lj34) <> 'received' or (select status from laser_jobs where id = lj47) <> 'received' then raise exception 'LJ/0034/0047 not received'; end if;
  if exists (select 1 from handovers where to_person in (nihar, nihar_old) and status = 'pending_receipt') then raise exception 'handover left on Nihar'; end if;
  select string_agg(to_jsonb(j)::text, '|' order by job_no) into paresh_after from laser_jobs j where job_no in ('LJ/0037','LJ/0043');
  if paresh_after is distinct from paresh_before then raise exception 'Paresh jobs changed'; end if;
  if exists (select 1 from cycles where updated_at >= now()) then raise exception 'a cycle was touched'; end if;
end $$;
commit;

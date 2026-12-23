-- 23-12-2026: Laser / Polish live status sync (owner request, one transaction).
-- Old processed jobs closed; only the 23-12 ground-truth jobs stay open: 5 polish (104 pcs) + 5 laser (102 pcs).
-- Runs as Deenanath so every new handover is sent by him. No reactor cycle, no P1062 change.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site  uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  jay   uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  piyu  uuid := '8b19b523-77d6-45e7-af28-bb9a42f45a80';
  satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  p1046 uuid := '635b2b3d-9a59-48dc-a199-20fdd7774095';
  p1003 uuid := '0038ccdd-1835-4cae-a7c0-778b4976094a';
  p1016 uuid := '50843217-4bdd-492d-a069-4d891426a304';
  p1091 uuid := '7bec386f-d8fc-4c97-bcd6-bb9855a8c849';
  p1148 uuid := '39309752-330a-4a49-a4f4-88635565bc9a';
  p1144 uuid := '0e14a04a-7fab-4be2-9aaa-f67476e7658a';
  p1146 uuid := '4b73b146-3df7-4e37-a5b8-2cb5dd4cf423';
  p1059 uuid := '733e91c0-0028-460d-9c02-105f64b5cc6f';
  p1062 uuid := '7bdb2abf-ab14-4a75-8786-d2a98ab63b66';
  t_at  timestamptz := now();
  iss   timestamptz := '2026-12-23 14:00:00+05:30';
  lj37 uuid; lj43 uuid; lj44 uuid; lj45 uuid; lj46 uuid; lj50 uuid; lj51 uuid;
  lj_new3 uuid := gen_random_uuid(); lj_new4 uuid := gen_random_uuid();
  pj1 uuid := gen_random_uuid(); pj2 uuid := gen_random_uuid(); pj3 uuid := gen_random_uuid(); pj4 uuid := gen_random_uuid(); pj5 uuid := gen_random_uuid();
  o46 uuid := gen_random_uuid(); o37 uuid := gen_random_uuid();
  b22407 uuid; sn bigint; nb uuid; r record; n int; w numeric; jno text;
  running_before text; p1062_before text;
begin
  select id into lj37 from laser_jobs where job_no = 'LJ/0037'; select id into lj43 from laser_jobs where job_no = 'LJ/0043';
  select id into lj44 from laser_jobs where job_no = 'LJ/0044'; select id into lj45 from laser_jobs where job_no = 'LJ/0045';
  select id into lj46 from laser_jobs where job_no = 'LJ/0046'; select id into lj50 from laser_jobs where job_no = 'LJ/0050';
  select id into lj51 from laser_jobs where job_no = 'LJ/0051'; select id into b22407 from blocks where block_no = 'B22407';

  -- ── guards: as found in the 23-12 read-only check ──
  if (select count(*) from laser_jobs where status in ('issued','partly_received') and deleted_at is null) <> 7
     or (select count(*) from laser_jobs where id in (lj37,lj43,lj44,lj45,lj46,lj50,lj51) and status = 'issued') <> 7 then raise exception 'open laser jobs changed'; end if;
  if (select count(*) from polish_jobs where status = 'issued' and deleted_at is null) <> 4
     or (select count(*) from polish_jobs where job_no in ('PJ/0015','PJ/0016','PJ/0017','PJ/0019') and status = 'issued') <> 4 then raise exception 'open polish jobs changed'; end if;
  if exists (select 1 from handovers where status = 'pending_receipt') then raise exception 'a handover is pending'; end if;
  if exists (select 1 from laser_job_inputs where job_id in (lj37,lj43,lj44,lj46,lj51) and (status <> 'pending' or vault_status is not null)) then raise exception 'laser inputs changed'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1016 and k.status = 'finished' and bc.held_at_cycle is null) <> 10 then raise exception 'P1016 is not 10 finished'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id in (p1046, p1003, p1148) and k.status = 'in_batch' and bc.held_at_cycle is null) <> 99 then raise exception 'P1046/P1003/P1148 not 41+42+16 in batch'; end if;
  if (select status from chocolates where chocolate_no = 'CH_1004') <> 'available' then raise exception 'CH_1004 changed'; end if;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into running_before from cycles c where c.status = 'running' and c.deleted_at is null;
  select to_jsonb(b)::text into p1062_before from batches b where id = p1062;

  -- ══ 1. close the processed old jobs ══
  perform set_config('app.event_note', 'Returned from polish · 23-12-2026 live status sync', true);
  for r in select pp.piece_type, pp.piece_id, pj.id job_id from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id
            where pj.job_no in ('PJ/0015','PJ/0016','PJ/0017','PJ/0019') loop
    if exists (select 1 from batch_cells bc where bc.batch_id = (select batch_id from polish_jobs where id = r.job_id) and coalesce(bc.block_id, bc.seed_id) = r.piece_id
                and bc.deleted_at is null and bc.released_at is null) then
      if r.piece_type = 'seed' then update seeds set status = 'in_batch' where id = r.piece_id and status = 'at_polish';
      else update blocks set status = 'in_batch' where id = r.piece_id and status = 'at_polish'; end if;
    else
      if r.piece_type = 'seed' then update seeds set status = 'available' where id = r.piece_id and status = 'at_polish';
      else update blocks set status = 'available' where id = r.piece_id and status = 'at_polish'; end if;
    end if;
  end loop;
  update polish_jobs set status = 'received', received_at = t_at, received_by = deena, returned_by = satya,
         acid_status = case when acid_status = 'pending' then 'done' else acid_status end,
         notes = concat_ws(' · ', notes, 'Processed & returned per 23-12-2026 live status sync')
   where job_no in ('PJ/0015','PJ/0016','PJ/0017','PJ/0019');

  perform set_config('app.event_note', 'Back from laser · 23-12-2026 live status sync', true);
  -- LJ/0044: CH_447 back to the lab
  for r in select i.id, i.piece_id, i.issue_weight, ch.total_pieces from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.job_id = lj44 loop
    insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, dest, note, at, person_id)
    values (gen_random_uuid(), lj44, r.id, 'A', 'Same Ht Facing', r.total_pieces, r.issue_weight, 'lab', 'CUTOVER_BACKLOG: Processed per 23-12 sync; post-laser weight TBD', t_at, jay);
    insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (gen_random_uuid(), lj44, r.id, 'same_piece', 'chocolate', r.piece_id, 'CH_447', r.issue_weight);
    update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena, returned_by = jay where id = r.id;
    update chocolates set status = 'available' where id = r.piece_id;
  end loop;
  perform laser_job_totals(lj44, t_at);
  -- LJ/0051: CH_527 back to the lab, CH_1060 stays with Piyush
  for r in select i.id, i.piece_id, i.issue_weight, ch.total_pieces from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.job_id = lj51 and i.piece_no = 'CH_527' loop
    insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, dest, note, at, person_id)
    values (gen_random_uuid(), lj51, r.id, 'A', 'Separate', r.total_pieces, r.issue_weight, 'lab', 'CUTOVER_BACKLOG: CH_527 processed per 23-12 sync; post-laser weight TBD', t_at, piyu);
    insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (gen_random_uuid(), lj51, r.id, 'same_piece', 'chocolate', r.piece_id, 'CH_527', r.issue_weight);
    update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena, returned_by = piyu where id = r.id;
    update chocolates set status = 'available' where id = r.piece_id;
  end loop;
  perform laser_job_totals(lj51, t_at);   -- one input still pending: partly_received, stays on the laser screen
  update laser_jobs set batch_id = p1059, processes = array['Separate'] where id = lj51;

  -- ══ 2. jobs moving on to polish / back to the lab ══
  -- LJ/0046: CH_1047 (41 pcs) -> polish #1
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena, returned_by = jay where job_id = lj46;
  update chocolates set status = 'consumed' where chocolate_no = 'CH_1047';
  update laser_jobs set status = 'received', received_at = t_at, output_weight = 210.53, loss_weight = input_weight - 210.53,
         loss_pct = round((input_weight - 210.53) * 100 / nullif(input_weight, 0), 2) where id = lj46;
  -- LJ/0037: B22407 sliced into 2 -> polish #4
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena where job_id = lj37;
  perform app_event('sliced');
  perform set_config('app.event_note', 'Sliced into 2 pcs at Paresh Laser (LJ/0037) · 23-12-2026 sync', true);
  update blocks set status = 'consumed' where id = b22407;
  perform app_event(null);
  update batch_cells set held_at_cycle = 2, hold_reason = 'Sliced into 2 pcs (LJ/0037)', released_at = t_at, released_to = 'LJ/0037 slice' where batch_id = p1091 and block_id = b22407;
  update laser_jobs set status = 'received', received_at = t_at, output_weight = input_weight, loss_weight = 0, loss_pct = 0 where id = lj37;
  -- LJ/0043: 4 blocks back to the lab
  perform set_config('app.event_note', 'Back from Paresh Laser (LJ/0043) · 23-12-2026 sync', true);
  select sum(issue_weight) into w from laser_job_inputs where job_id = lj43;
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, dest, note, at)
  values (gen_random_uuid(), lj43, (select id from laser_job_inputs where job_id = lj43 order by piece_no limit 1), 'A', 'Slice', 4, w, 'lab',
          'B22408, B22409, B22410, B22412 back to the lab per 23-12 sync; CUTOVER_BACKLOG weights TBD', t_at);
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena where job_id = lj43;
  update blocks set status = 'in_batch' where block_no in ('B22408','B22409','B22410','B22412') and status = 'at_laser';
  get diagnostics n = row_count; if n <> 4 then raise exception 'LJ/0043 returned % blocks', n; end if;
  update laser_jobs set status = 'received', received_at = t_at, output_weight = input_weight, loss_weight = 0, loss_pct = 0 where id = lj43;

  -- ══ 3. the 5 open laser jobs ══
  update laser_jobs set batch_id = p1144, processes = array['Same Ht Facing'] where id = lj45;
  update laser_jobs set batch_id = p1146, processes = array['Separate'] where id = lj50;
  perform set_config('app.event_note', 'Issued to laser · 23-12-2026 live status sync', true);
  -- Laser #4: 9 of P1016's 10 finished blocks (cells 1-9)
  jno := 'LJ/' || lpad(next_number('laser_job')::text, 4, '0');
  insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, issued_by, issued_at, status, processes, batch_id, notes)
  values (lj_new3, jno, site, 'facing', jay, deena, iss, 'issued', array['Slice','Same Ht Facing'], p1016, '9 of 10 reopened blocks of P1016 (10th block in Polish)');
  perform app_event('issued');
  for r in select k.* from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1016 and bc.cell_no <= 9 order by bc.cell_no loop
    insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height, was_finished)
    values (gen_random_uuid(), lj_new3, 'block', r.id, r.block_no, r.weight, r.length, r.width, r.height, true);
    update blocks set status = 'at_laser' where id = r.id;
  end loop;
  update laser_jobs set input_weight = (select sum(issue_weight) from laser_job_inputs where job_id = lj_new3) where id = lj_new3;
  -- Laser #5: B22408 + B22409 of P1091 for facing
  jno := 'LJ/' || lpad(next_number('laser_job')::text, 4, '0');
  insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, issued_by, issued_at, status, processes, batch_id, notes)
  values (lj_new4, jno, site, 'facing', jay, deena, iss, 'issued', array['Same Ht Facing'], p1091, '2 blocks of P1091 for Facing per 23-12 list');
  for r in select * from blocks where block_no in ('B22408','B22409') order by block_no loop
    insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
    values (gen_random_uuid(), lj_new4, 'block', r.id, r.block_no, r.weight, r.length, r.width, r.height);
    update blocks set status = 'at_laser' where id = r.id;
  end loop;
  update laser_jobs set input_weight = (select sum(issue_weight) from laser_job_inputs where job_id = lj_new4) where id = lj_new4;
  perform app_event(null);

  -- ══ 4. the 5 open polish jobs (Satyaban, sent by Deenanath) ══
  perform set_config('app.event_note', 'Sent to polish · 23-12-2026 live status sync', true);
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, notes, laser_output_id) values
    (pj1, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1046, site, 1, 1, 'growth', iss, satya, deena, 'issued', 'PE07 OCT01-26 · 41 pcs from LJ/0046 · 23-12 live list', null);
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, dest, polish_job_id, note, at, person_id)
  values (o46, lj46, (select id from laser_job_inputs where job_id = lj46), 'A', 'Separate', 41, 210.53, 'polish', pj1, 'CUTOVER_BACKLOG: Moved to Polish 23-12; post-laser weight TBD', t_at, jay);
  update polish_jobs set laser_output_id = o46 where id = pj1;
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, notes) values
    (pj2, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1003, site, 1, 1, 'growth', iss, satya, deena, 'issued', 'PE17 SEP01-26 · all 42 pcs · 23-12 live list');
  update chocolates set status = 'consumed' where chocolate_no = 'CH_1004';
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, notes) values
    (pj3, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1016, site, 1, 1, 'growth', iss, satya, deena, 'issued', 'PE26 AUG02-26 · 1 pc (B20345; other 9 at laser) · 23-12 live list');
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, notes) values
    (pj4, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1091, site, 1, 1, 'growth', iss, satya, deena, 'issued', '2 blocks (B22411, B22413) + 2 sliced from B22407 (LJ/0037)');
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, dest, polish_job_id, note, at)
  values (o37, lj37, (select id from laser_job_inputs where job_id = lj37), 'A', 'Slice', 2, (select issue_weight from laser_job_inputs where job_id = lj37), 'polish', pj4,
          'Sliced from B22407 into 2 pcs -> Polish with 2 blocks of P1091; CUTOVER_BACKLOG weights TBD', t_at);
  update polish_jobs set laser_output_id = o37 where id = pj4;
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, notes) values
    (pj5, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1148, site, 1, 1, 'growth', iss, satya, deena, 'issued', 'PE19 DEC02-26 · 16 pcs · 23-12 live list');

  -- batch cells into the polish jobs
  for r in select j.id job_id, bc.id cell_id, bc.cell_no, k.id kid, k.block_no, k.height, k.status from batch_cells bc join blocks k on k.id = bc.block_id
            join (values (pj1, p1046), (pj2, p1003), (pj3, p1016), (pj5, p1148), (pj4, p1091)) j(id, b) on j.b = bc.batch_id
           where bc.held_at_cycle is null and bc.deleted_at is null
             and (bc.batch_id not in (p1016, p1091) or (bc.batch_id = p1016 and bc.cell_no = 10) or (bc.batch_id = p1091 and k.block_no in ('B22411','B22413')))
           order by j.id, bc.cell_no loop
    insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    values (r.job_id, r.cell_id, r.cell_no, 'block', r.kid, r.block_no, r.height, 1, 'growth', r.status);
    update blocks set status = 'at_polish' where id = r.kid;
  end loop;
  -- the 2 slices of B22407
  for i in 1..2 loop
    sn := next_number('barcode_block'); nb := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER_BACKLOG: slice ' || i || ' of B22407 (LJ/0037), weight/height TBD', true);
    insert into blocks(id, block_no, barcode, site_id, parent_block_id, color_id, weight, grow_count, status)
    values (nb, 'B' || sn, '3' || lpad(sn::text, 9, '0'), site, b22407, (select color_id from blocks where id = b22407),
            round((select weight from blocks where id = b22407) / 2, 3), 1, 'at_polish');
    insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
    values (pj4, null, 8 + i, 'block', nb, 'B' || sn, null, 1, 'growth', 'available');
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from laser_jobs where status in ('issued','partly_received') and deleted_at is null) <> 5 then raise exception 'open laser jobs: %', (select count(*) from laser_jobs where status in ('issued','partly_received') and deleted_at is null); end if;
  if (select sum(case when i.piece_type = 'chocolate' then ch.total_pieces else 1 end) from laser_job_inputs i join laser_jobs j on j.id = i.job_id left join chocolates ch on ch.id = i.piece_id
       where j.status in ('issued','partly_received') and j.deleted_at is null and i.status = 'pending') <> 102 then raise exception 'open laser pcs are not 102'; end if;
  if (select count(*) from polish_jobs where status = 'issued' and deleted_at is null) <> 5 then raise exception 'open polish jobs are not 5'; end if;
  if (select count(*) from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id where pj.status = 'issued' and pj.deleted_at is null) <> 104 then raise exception 'open polish pcs are not 104'; end if;
  if exists (select 1 from handovers where status = 'pending_receipt' and from_person is distinct from deena) then raise exception 'a new handover is not from Deenanath'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.status = 'running' and c.deleted_at is null) is distinct from running_before then raise exception 'a running cycle changed'; end if;
  if (select to_jsonb(b)::text from batches b where id = p1062) is distinct from p1062_before then raise exception 'P1062 changed'; end if;
end $$;
commit;

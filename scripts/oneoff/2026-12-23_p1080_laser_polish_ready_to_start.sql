-- 23-12-2026: P1080 (PE27 JUL01-26) — record the done laser + polish after cycle 6 so the batch reads "In lab · polished · Cycle 7 next".
--  · former_nos as the app's objects {no, from_cycle, to_cycle[, at_cycle, at]} (plain strings showed "was undefined (cycle undefined)")
--  · laser LJ (Jayesh, received, Slice + Same Ht Facing): CH_1062 218.55 -> 37 pieces 101.775, as laser_receive_separate does it:
--    chocolate consumed (current 0), cycle 6 output = pieces (output_weight stays 218.55), 37 cell_piece rows
--  · polish PJ (Satyaban, received, acid done): 37 blocks, height before = after (prefill unchanged)
--  · both handovers accepted. Dates are CUTOVER_BACKLOG placeholders (after C6 end, before P1132 started 12-12 10:21).
-- No other batch, running cycle or open job touched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p1080 uuid := '5e803ae3-4778-46b6-9dd6-8e6c36a6aee4';
  site  uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  jay   uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  l_out timestamptz := '2026-12-10 10:00:00+05:30'; l_in timestamptz := '2026-12-11 10:00:00+05:30';
  p_out timestamptz := '2026-12-11 11:00:00+05:30'; p_in timestamptz := '2026-12-12 09:00:00+05:30';
  cyc cycles; ch chocolates; lj uuid := gen_random_uuid(); li uuid := gen_random_uuid(); pj uuid := gen_random_uuid();
  r record; before_h text; ho_pending int; others text; laser_before text; polish_before text;
begin
  select * into cyc from cycles where batch_id = p1080 and deleted_at is null;
  select * into ch from chocolates where chocolate_no = 'CH_1062' and deleted_at is null;

  -- ── guards ──
  if (select count(*) from cycles where batch_id = p1080 and deleted_at is null) <> 1 or cyc.cycle_no <> 6 or cyc.status <> 'completed'
     or cyc.output_type <> 'chocolate' or cyc.output_chocolate_id is distinct from ch.id or coalesce(cyc.is_final, false) then raise exception 'P1080 not at completed C6 -> CH_1062'; end if;
  if ch.status <> 'available' or ch.weight <> 218.55 or ch.current_weight <> 101.775 then raise exception 'CH_1062 changed'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1080 and bc.held_at_cycle is null and k.status = 'in_batch') <> 37 then raise exception 'P1080 not 37 in_batch'; end if;
  if exists (select 1 from laser_job_inputs where piece_id = ch.id and status <> 'cancelled')
     or exists (select 1 from polish_jobs where batch_id = p1080 and status <> 'cancelled') then raise exception 'P1080 already has laser / polish history'; end if;
  select batch_now_heights(p1080)::text into before_h;
  select count(*) into ho_pending from handovers where status = 'pending_receipt';
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into others from cycles c where c.batch_id <> p1080;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ══ 1. former_nos in the app's object format ══
  update batches set former_nos = jsonb_build_array(
      jsonb_build_object('no', 'PE27/JUL01-26', 'from_cycle', 1, 'to_cycle', 6),
      jsonb_build_object('no', 'PE27/P00228', 'from_cycle', 1, 'to_cycle', 3, 'at_cycle', 4, 'at', now()),
      jsonb_build_object('no', 'PE-24-PE27-JULY-01-26-37-PC', 'from_cycle', 1, 'to_cycle', 6))
   where id = p1080;

  -- ══ 2. laser: CH_1062 sliced / faced -> 37 pieces 101.775 ══
  insert into laser_jobs(id, job_no, batch_id, site_id, operation, issued_to_person, issued_by, issued_at, received_at, status, input_weight, processes, notes)
  values (lj, 'LJ/' || lpad(next_number('laser_job')::text, 4, '0'), p1080, site, 'facing', jay, deena, l_out, l_in, 'issued', 218.55, array['Slice','Same Ht Facing'],
          'CUTOVER_BACKLOG: sliced into P1132 37 seeds (63.47 ct) + P1080 SEED-SIDE GROWING 37 pcs (101.775 ct / 2.7454 mm)');
  insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_height, status, received_at, mode, received_by, returned_by)
  values (li, lj, 'chocolate', ch.id, ch.chocolate_no, 218.55, 5.09, 'received', l_in, 'separate', deena, jay);
  for r in select bc.cell_no, bc.block_id, k.block_no, k.weight, k.height from batch_cells bc join blocks k on k.id = bc.block_id
            where bc.batch_id = p1080 and bc.held_at_cycle is null order by bc.cell_no loop
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (lj, li, 'cell_piece', 'block', r.block_id, r.block_no, r.cell_no, r.weight, r.height);
  end loop;
  perform laser_job_totals(lj, l_in);   -- received, output 101.775, loss 116.775 (63.47 of it is P1132's half)
  perform set_config('app.event_note', 'Separated at laser (CUTOVER_BACKLOG): 37 pcs 101.775 ct', true);
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  update cycles set output_type = 'pieces' where id = cyc.id;   -- output_weight stays 218.55; batch_weight_now = 218.55 - laser loss 116.775 = 101.775
  update handovers set status = 'accepted', done_at = l_out, done_by = jay where id = lj;

  -- ══ 3. polish: the 37 pieces, growth side, received, acid done ══
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, status, received_at, received_by, returned_by, acid_status, notes)
  values (pj, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), p1080, site, 6, 1, 'growth', p_out, satya, deena, 'received', p_in, deena, satya, 'done',
          'CUTOVER_BACKLOG: pre-C7 polish completed');
  insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, height_after, sides, side, prev_status)
  select pj, bc.id, bc.cell_no, 'block', k.id, k.block_no, k.height, k.height, 1, 'growth', 'in_batch'
    from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1080 and bc.held_at_cycle is null;
  update handovers set status = 'accepted', done_at = p_out, done_by = satya where id = pj;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select status from laser_jobs where id = lj) <> 'received' or (select output_weight from laser_jobs where id = lj) <> 101.775 then raise exception 'laser job totals off'; end if;
  if (select status from handovers where id = lj) <> 'accepted' or (select status from handovers where id = pj) <> 'accepted' then raise exception 'handover not accepted'; end if;
  if (select count(*) from handovers where status = 'pending_receipt') <> ho_pending then raise exception 'pending handovers changed'; end if;
  if (select count(*) from jsonb_each_text(batch_now_heights(p1080)) a full join jsonb_each_text(before_h::jsonb) b using (key)
       where a.value is null or b.value is null or a.value::numeric <> b.value::numeric) > 0 then raise exception 'prefill heights changed'; end if;
  if batch_weight_now(p1080) <> 101.775 then raise exception 'prefill weight %', batch_weight_now(p1080); end if;
  if (select batch_route(p1080)->>'at') <> 'lab' then raise exception 'not in lab'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1080 and bc.held_at_cycle is null and k.status = 'in_batch') <> 37 then raise exception 'blocks moved'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.batch_id <> p1080) is distinct from others then raise exception 'another cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'open laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'open polish jobs changed'; end if;
end $$;
commit;

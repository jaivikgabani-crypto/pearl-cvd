-- 23-12-2026: make P1080 (PE27 JUL01-26, 37 pcs, seed-side growing) ready for the Continue picker; merge Kodllin duplicate PE27/P00228.
-- Cycle 1 placeholder renumbered to C4 (Kodllin C1-C3) -> next = 5; CH_1062 at 101.775 ct after the slice; 37 measured pieces; 10/80 layout as P1132.
-- Does not start a cycle; running cycles (P1132 on PE24, P1135 on PE27) and open laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p1080 uuid := '5e803ae3-4778-46b6-9dd6-8e6c36a6aee4';
  dup   uuid := '6087db6c-c357-4017-8e8e-fc9cf206e79c';
  main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  L numeric[] := array[6.95,7.01,9.13,7.85,7.96,8.35,6.88,7.31,8.89,6.50,9.12,7.13,7.74,8.40,8.33,7.19,7.19,7.71,7.49,8.17,7.39,8.03,7.56,8.19,7.17,8.57,8.87,7.89,7.96,9.06,7.61,7.99,8.55,7.57,6.70,7.60,8.59];
  W numeric[] := array[6.53,6.91,7.56,7.51,7.26,7.92,6.40,7.28,7.55,6.36,7.27,6.52,7.28,7.73,7.17,6.80,6.80,6.84,6.67,7.69,7.29,7.79,7.24,7.00,6.68,7.92,7.22,7.69,7.68,7.56,7.52,7.82,8.15,7.21,6.62,6.54,8.14];
  H numeric[] := array[2.88,2.80,2.85,2.86,2.82,2.70,2.77,2.80,2.80,2.82,2.77,2.63,2.77,2.74,2.80,2.75,2.77,2.67,2.47,2.63,2.72,2.81,2.74,2.71,2.61,2.36,2.69,2.84,2.80,2.66,2.62,2.71,2.80,2.93,2.79,2.85,2.84];
  CT numeric[] := array[2.335,2.330,3.415,3.000,2.880,3.110,2.135,2.640,3.285,2.075,3.150,2.190,2.700,3.215,2.920,2.380,2.350,2.480,2.200,2.840,2.565,3.155,2.615,2.660,2.300,2.820,3.010,2.955,2.930,3.110,2.645,2.955,3.505,2.810,2.160,2.475,3.475];
  -- 37 cells on the 10/80 grid, same layout as P1132 (its growth-side half)
  RC int[] := array[2,2, 2,3, 2,4, 2,5, 2,6, 2,7, 3,2, 3,3, 3,4, 3,5, 3,6, 3,7, 4,1, 4,2, 4,3, 4,4, 4,5, 4,6, 4,7, 4,8,
                    5,1, 5,2, 5,3, 5,4, 5,5, 5,6, 5,7, 6,2, 6,3, 6,4, 6,5, 6,6, 6,7, 7,3, 7,4, 7,5, 7,6];
  cyc cycles; ch chocolates; ch355 chocolates; r record; n int; i int;
  running_before text; laser_before text; polish_before text;
begin
  select * into cyc from cycles where batch_id = p1080 and deleted_at is null;
  select * into ch from chocolates where chocolate_no = 'CH_1062' and deleted_at is null;
  select * into ch355 from chocolates where chocolate_no = 'CH_355' and deleted_at is null;

  -- ── guards ──
  if (select status from batches where id = p1080 and deleted_at is null) is distinct from 'growing' then raise exception 'P1080 not growing'; end if;
  if (select count(*) from batch_cells where batch_id = p1080 and deleted_at is null and held_at_cycle is null) <> 37 then raise exception 'P1080 not 37 cells'; end if;
  if (select count(*) from cycles where batch_id = p1080 and deleted_at is null) <> 1 or cyc.cycle_no <> 1 or cyc.status <> 'completed'
     or cyc.machine_id <> (select id from machines where code = 'PE24') or cyc.output_chocolate_id is distinct from ch.id or coalesce(cyc.is_final, false) then raise exception 'P1080 cycle not the 09-10 placeholder'; end if;
  if ch.status <> 'available' or ch.batch_id <> p1080 then raise exception 'CH_1062 not available on P1080'; end if;
  if (select status || ':' || kodllin_id || ':' || coalesce(kodllin_batch_code, '') from batches where id = dup and deleted_at is null) is distinct from 'completed:232:GBI/0229' then raise exception 'PE27/P00228 changed'; end if;
  if ch355.status <> 'available' or ch355.batch_id <> dup then raise exception 'CH_355 not available on PE27/P00228'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = dup and k.status = 'available') <> 37 then raise exception 'PE27/P00228 not 37 available blocks'; end if;
  if exists (select 1 from laser_job_inputs li join laser_jobs j on j.id = li.job_id where li.status = 'pending' and li.piece_id in (ch.id, ch355.id))
     or exists (select 1 from polish_jobs where batch_id in (p1080, dup) and status = 'issued') then raise exception 'open job on P1080 / PE27/P00228'; end if;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into running_before from cycles c where c.status = 'running' and c.deleted_at is null;
  select md5(string_agg(to_jsonb(j)::text || coalesce((select string_agg(to_jsonb(li)::text, '' order by li.id) from laser_job_inputs li where li.job_id = j.id), ''), '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text || coalesce((select string_agg(to_jsonb(x)::text, '' order by x.id) from polish_job_pieces x where x.job_id = p.id), ''), '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ══ 1. merge the Kodllin duplicate ══
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: merged into P1080 PE27 JUL01-26', true);
  update chocolates set status = 'consumed' where id = ch355.id;
  update blocks k set status = 'consumed' from batch_cells bc where bc.batch_id = dup and bc.block_id = k.id and k.status = 'available';
  get diagnostics n = row_count; if n <> 37 then raise exception 'consumed % old blocks', n; end if;
  update batches set kodllin_id = null, deleted_at = now(),
         notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG: merged into P1080 PE27 JUL01-26 (23-12-2026); Kodllin id 232 / GBI/0229 moved to P1080')
   where id = dup;
  update batches set kodllin_id = 232, kodllin_batch_code = 'GBI/0229',
         former_nos = '["PE27/JUL01-26", "PE27/P00228", "PE-24-PE27-JULY-01-26-37-PC"]'::jsonb,
         status = 'growing', total_pieces = 37, seed_size = 10, holder_size = 80, recipe_id = main_run,
         notes = 'SEED-SIDE GROWING (37 pcs after slice of 5.09 mm / 218.55 ct CH_1062; growth-side 37 seeds running on PE24 as P1132); merged Kodllin PE27/P00228 (C1-C2 PE27, C3 PE24).'
   where id = p1080;

  -- ══ 2. cycle 4 and CH_1062 ══
  update cycles set cycle_no = 4,
         end_remark = 'CUTOVER_BACKLOG: C1-C2 on PE27 & C3 on PE24 in Kodllin PE27/P00228; C4 ended 09-10 at 218.55 ct / 5.09 mm, then sliced into P1132 63.47 ct + P1080 seed-side 101.775 ct / 2.7454 mm'
   where id = cyc.id;
  perform set_config('app.event_note', 'SEED-SIDE GROWING 37 pcs (post-slice from 218.55 ct)', true);
  update chocolates set status = 'available', total_pieces = 37, weight = 218.55, current_weight = 101.775, height = 2.7454 where id = ch.id;

  -- ══ 3. layout + 37 measured pieces ══
  update batch_cells set row = 100 + cell_no, col = 100 where batch_id = p1080;   -- park, then lay out on the 10/80 grid
  for r in select bc.id cell_id, bc.cell_no, bc.block_id from batch_cells bc where bc.batch_id = p1080 order by bc.cell_no loop
    i := r.cell_no;
    update batch_cells set row = RC[2*i-1], col = RC[2*i] where id = r.cell_id;
    update blocks set length = L[i], width = W[i], height = H[i], weight = CT[i], grow_count = 4 where id = r.block_id;
    insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (cyc.id, r.cell_id, H[i], CT[i]);
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from jsonb_each_text(batch_now_heights(p1080))) <> 37
     or (select sum(value::numeric) from jsonb_each_text(batch_now_heights(p1080))) <> 101.58 then raise exception 'heights off'; end if;
  if batch_weight_now(p1080) <> 101.775 then raise exception 'weight now %', batch_weight_now(p1080); end if;
  if (select batch_route(p1080)->>'at') <> 'lab' then raise exception 'P1080 not in lab'; end if;
  if (select max(cycle_no) from cycles where batch_id = p1080 and status = 'completed' and deleted_at is null) <> 4 then raise exception 'last cycle not 4'; end if;
  if exists (select 1 from batch_cells bc join batches b on b.id = bc.batch_id
              where bc.batch_id = p1080 and sqrt(power((bc.col - 0.5) * 10 - 40, 2) + power((bc.row - 0.5) * 10 - 40, 2)) > 40) then raise exception 'cell outside the 80 holder'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.status = 'running' and c.deleted_at is null) is distinct from running_before then raise exception 'a running cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text || coalesce((select string_agg(to_jsonb(li)::text, '' order by li.id) from laser_job_inputs li where li.job_id = j.id), ''), '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'open laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text || coalesce((select string_agg(to_jsonb(x)::text, '' order by x.id) from polish_job_pieces x where x.job_id = p.id), ''), '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'open polish jobs changed'; end if;
end $$;
commit;

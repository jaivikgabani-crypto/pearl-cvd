-- 22-12-2026: undo the accidental Final on P1120 (PE07 DEC01-26) Cycle 1 so it shows in PE07's Continue picker for Cycle 2.
-- Cycle 2 is NOT created; PE07 machine state, P1138 and every other batch are left alone.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  b_id uuid := '1553dd7c-eacb-487f-9277-60ad7f2ca45b';   -- P1120
  c1   uuid := 'ef844945-baa7-42d9-8352-50379788b19f';   -- Cycle 1
  blk  uuid[] := array['145be5a4-66af-46ae-8ed7-85194c648a55','c8d64215-f179-4f37-8565-8b3b6d9e3238','90fe5446-9473-4c30-bc9d-fedf2201c7d6',
                       'be2ebab0-a7b1-4ff0-b4a1-76978e5d7f9e','61512092-d194-46c9-b630-faa98d6872f4','462026e5-5d7e-4033-a6a9-9d10198b37f6']::uuid[];
  v_note text := 'Un-finalized for Cycle 2 continuation (22-12-2026). CUTOVER_BACKLOG: 0.61 ct loss between C1 output (20.835 ct) and C2 reload weight (20.225 ct) unlogged.';
  n int;
begin
  -- guards: still exactly as found on 22-12
  if (select status from batches where id = b_id) <> 'completed' then raise exception 'P1120 is not completed'; end if;
  if not exists (select 1 from cycles where id = c1 and batch_id = b_id and cycle_no = 1 and is_final and status = 'completed' and output_type = 'pieces' and output_weight = 20.835)
    then raise exception 'Cycle 1 is not as found'; end if;
  if exists (select 1 from cycles where batch_id = b_id and cycle_no >= 2) then raise exception 'a Cycle 2 already exists'; end if;
  if (select count(*) from blocks where id = any(blk) and status = 'finished') <> 6 then raise exception 'the 6 blocks are not all finished'; end if;

  update cycles set is_final = false, end_remark = concat_ws(' · ', end_remark, v_note) where id = c1;
  update batches set status = 'growing' where id = b_id;

  perform set_config('app.event_note', 'Un-finalized P1120 C1 for Cycle 2 continuation (22-12-2026)', true);
  update blocks set status = 'in_batch' where id = any(blk) and status = 'finished';
  get diagnostics n = row_count;
  if n <> 6 then raise exception 'moved % blocks, expected 6', n; end if;
  perform set_config('app.event_note', '', true);

  -- checks before commit
  if (select count(*) from cycle_cell_heights where cycle_id = c1 and final_height is not null) <> 6 then raise exception 'final heights lost'; end if;
  if exists (select 1 from cycles where batch_id = b_id and cycle_no >= 2) then raise exception 'Cycle 2 appeared'; end if;
  if (select state from machine_state where machine_id = 'd5c9aa6c-2f57-4d0c-96d3-2a50e7525a9b') <> 'available' then raise exception 'PE07 state changed'; end if;
end $$;
commit;

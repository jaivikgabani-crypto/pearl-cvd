-- One-off, 31-12-2026 (owner): PKT-2 (B22408/9/10/12, 94.775 ct, PE04 MAY01-26 / P1091) is back from Paresh Laser (LJ/0043)
-- as 17 unfaced seed slices, 81.130 ct (loss 13.645). Records the slicing and issues the 17 seeds to Jayesh for facing.
-- Which slice came from which block is not known: seeds carry the batch and lot (from_block_id empty, no heights,
-- no own weights: one weighed lot of 81.130 ct). Blocks and cells are closed the way B22407 was (LJ/0037).
-- cells.held_ct = each block's share of 81.130 (by issue weight), so P1091 no longer counts the ct that left as seeds.
-- Run first as a dry run: the same block with a raise exception as its last line.
begin;
set transaction isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  j43 uuid := '3d3f7919-e0ba-482c-aa43-52a508005307'; bt uuid := '7bec386f-d8fc-4c97-bcd6-bb9855a8c849'; pkt uuid := '41be3356-7589-4251-bbc3-ffba3980b01c';
  jay uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12'; blk uuid[] := array['4f1a53b4-1af4-406e-96fa-8a92ce9b475a','ef208dfd-8c12-4011-828b-51024b13b3fe','1e4dfbbb-96b2-46a5-951a-490aad5cebc3','08767288-65b7-4d5a-bd2a-9a6a12181db8']::uuid[];
  site uuid; ids uuid[] := '{}'; sid uuid; v bigint; i int; nj uuid := gen_random_uuid(); r jsonb; n int; q text; snap text; snap2 text; wbefore numeric;
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := $q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x where id<>all($1)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x where job_id<>all($1)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all($2)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id<>all($3)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where not (batch_id=$4 and block_id=any($2))),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from handovers x where id<>all($1)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x))$q$;
  execute q into snap using array[j43, nj], blk, ids, bt;

  -- guards
  select site_id into site from laser_jobs where id = j43 and job_no = 'LJ/0043' and status = 'received' and issued_to_party = '15b06cbd-701f-454e-8441-76627efb0008' and input_weight = 94.775 and output_weight = 94.775 for update;
  if site is null then raise exception 'LJ/0043 changed'; end if;
  if (select count(*) from blocks where id = any(blk) and status = 'in_batch' and box_id = pkt) <> 4 or (select sum(weight) from blocks where id = any(blk)) <> 94.775 then raise exception 'the 4 blocks changed'; end if;
  if exists (select 1 from blocks b where b.id = any(blk) and exists (select 1 from laser_job_inputs x where x.piece_id = b.id and x.status = 'pending' and x.deleted_at is null)) then raise exception 'a block is on an open laser job'; end if;
  if (select count(*) from batch_cells where batch_id = bt and block_id = any(blk) and held_at_cycle is null and released_at is null) <> 4 then raise exception 'cells changed'; end if;
  if exists (select 1 from seeds where seed_no between 'S20545' and 'S20561' or barcode between '1000020545' and '1000020561') then raise exception 'S20545-S20561 not free'; end if;
  wbefore := batch_weight_now(bt);

  -- 1. LJ/0043
  update laser_jobs set output_weight = 81.130, loss_weight = 13.645, loss_pct = round(13.645 / 94.775 * 100, 2),
    notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG: Physically returned from Paresh Laser as 17 unfaced seed slices totaling 81.130 ct (from 4 blocks, 94.775 ct; loss 13.645 ct). Seeds S20545-S20561 created 31-12.') where id = j43;

  -- 2. the 4 blocks are used up
  perform app_event('sliced'); perform set_config('app.event_note', 'CUTOVER_BACKLOG: Sliced at Paresh Laser (LJ/0043): 4 blocks -> 17 seeds', true);
  update blocks set status = 'consumed' where id = any(blk);
  perform app_event(null); perform set_config('app.event_note', '', true);
  update weighed_lot_pieces set is_current = false where is_current and piece_id = any(blk);
  update batch_cells c set held_at_cycle = 2, hold_reason = 'Sliced into seeds (LJ/0043)', released_at = now(), released_to = 'LJ/0043 slice', held_ct = s.ct
    from (values (blk[1], 20.776), (blk[2], 19.269), (blk[3], 21.658), (blk[4], 19.427)) s(id, ct) where c.batch_id = bt and c.block_id = s.id;

  -- 3. the 17 seeds, in PKT-2
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: Unfaced slice from Paresh Laser LJ/0043 (PKT-2, 4 blocks 94.775 ct -> 17 seeds 81.130 ct).', true);
  for i in 0..16 loop
    v := next_number('barcode_seed'); if v <> 20545 + i then raise exception 'seed number % instead of %', v, 20545 + i; end if;
    insert into seeds(seed_no, barcode, lot_no, origin, from_batch_id, site_id, grow_count, status, box_id)
    values ('S' || v, '1' || lpad(v::text, 9, '0'), 'PE04/MAY01-26', 'slice', bt, site, 0, 'available', pkt) returning id into sid;
    ids := ids || sid;
  end loop;
  perform set_config('app.event_note', '', true);
  perform weigh_lot('laser_seeds', j43, site, now(), 81.130, ids);

  -- 4. facing issue, through the app's own function (number, seeds at_laser, hand-over to Jayesh)
  r := laser_issue(jsonb_build_object('job_id', nj, 'operation', 'facing', 'person_id', jay, 'party_id', null, 'processes', jsonb_build_array('Same Ht Facing'), 'total_ct', 81.130,
    'notes', 'CUTOVER_BACKLOG: Facing 17 unfaced seeds from PKT-2 / LJ/0043 Paresh Laser (81.130 ct total).',
    'pieces', (select jsonb_agg(jsonb_build_object('piece_id', u.id, 'piece_type', 'seed', 'input_id', gen_random_uuid()) order by u.o) from unnest(ids) with ordinality u(id, o))), now());

  -- assertions
  if (select count(*) from blocks where id = any(blk) and status = 'consumed') <> 4 then raise exception 'CHECK blocks'; end if;
  if (select count(*) from seeds where id = any(ids) and status = 'at_laser' and last_box_id = pkt and height is null and seed_no between 'S20545' and 'S20561') <> 17 then raise exception 'CHECK seeds'; end if;
  if (select ct from pieces_ct(ids)) is distinct from 81.130 then raise exception 'CHECK seed ct %', (select ct from pieces_ct(ids)); end if;
  if (select count(*) from laser_job_inputs where job_id = nj and status = 'pending' and piece_type = 'seed' and from_box_id = pkt) <> 17 then raise exception 'CHECK inputs'; end if;
  if (select count(*) from laser_jobs where id = nj and status = 'issued' and input_weight = 81.130 and target_um is null and batch_id is null and issued_to_person = jay and issued_to_party is null and processes = array['Same Ht Facing']) <> 1 then raise exception 'CHECK new job'; end if;
  if exists (select 1 from seeds group by seed_no having count(*) > 1) or exists (select 1 from laser_jobs group by job_no having count(*) > 1) then raise exception 'CHECK duplicate number'; end if;
  if batch_weight_now(bt) <> wbefore - 13.645 - 81.130 then raise exception 'CHECK P1091 weight % -> %', wbefore, batch_weight_now(bt); end if;
  execute q into snap2 using array[j43, nj], blk, ids, bt;
  if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  -- (dry run line: raise exception here)
end $$;
commit;

-- readback
select j.job_no, j.status, j.input_weight, j.output_weight, j.loss_weight, j.loss_pct, (select name from people where id = j.issued_to_person) operator,
  (select count(*) from laser_job_inputs i where i.job_id = j.id) pcs, (select min(piece_no) || '-' || max(piece_no) from laser_job_inputs i where i.job_id = j.id) pieces,
  (select string_agg(distinct status, ',') from handovers h where h.id = j.id) handover
from laser_jobs j where j.id = '3d3f7919-e0ba-482c-aa43-52a508005307' or j.notes like 'CUTOVER_BACKLOG: Facing 17 unfaced seeds from PKT-2%' order by j.job_no;
select block_no, status from blocks where block_no in ('B22408','B22409','B22410','B22412') order by 1;

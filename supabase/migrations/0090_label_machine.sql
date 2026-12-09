-- 0090 Machine number on every label (owner 09-12-2026): chocolate, block or seed, with the run name.
-- For each piece number / barcode: the machine and run of the cycle it last grew in.
--   chocolate → the cycle that made it · block / seed → the last cycle of the batch it was (last) in ·
--   a seed never grown (sliced / recovered at the laser) → the machine of the block it came from.
create or replace function piece_label_info(p_keys text[]) returns jsonb
language sql stable security definer set search_path = public as $$
  with k as (select distinct unnest(p_keys) as key),
  hit as (
    select k.key, 'chocolate' t, ch.id, ch.origin_cycle_id cyc, null::uuid batch from k join chocolates ch on ch.chocolate_no = k.key or ch.barcode = k.key or ch.short_code = k.key
    union all
    select k.key, 'block', b.id, null, (select bc.batch_id from batch_cells bc join batches bb on bb.id = bc.batch_id where bc.block_id = b.id order by bb.loaded_at desc limit 1)
      from k join blocks b on b.block_no = k.key or b.barcode = k.key or b.short_code = k.key
    union all
    select k.key, 'seed', s.id, null, (select bc.batch_id from batch_cells bc join batches bb on bb.id = bc.batch_id where bc.seed_id = s.id order by bb.loaded_at desc limit 1)
      from k join seeds s on s.seed_no = k.key or s.barcode = k.key or s.short_code = k.key
  ),
  cyc as (
    select h.key, coalesce(h.cyc,
             (select c.id from cycles c where c.batch_id = h.batch and c.deleted_at is null order by c.cycle_no desc limit 1),
             -- a seed from the laser (slice / seed removal): the block it came from
             (select c.id from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id
                join batch_cells bc on bc.block_id = i.piece_id join cycles c on c.batch_id = bc.batch_id and c.deleted_at is null
               where h.t = 'seed' and o.piece_type = 'seed' and o.piece_id = h.id order by c.cycle_no desc limit 1)) cid
    from hit h
  )
  select coalesce(jsonb_object_agg(cyc.key, jsonb_build_object('machine', m.code, 'run', c.run_no)), '{}'::jsonb)
  from cyc join cycles c on c.id = cyc.cid join machines m on m.id = c.machine_id
$$;
revoke all on function piece_label_info(text[]) from public, anon;
grant execute on function piece_label_info(text[]) to authenticated;

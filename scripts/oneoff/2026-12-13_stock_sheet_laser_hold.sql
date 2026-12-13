-- 2026-12-13 owner OK: from "Stock add in App 9-12-2026" (pending for laser), sheet weights and heights, then all into BOX-1 "Hold for laser".
--  a) four pilot runs that ended on the floor but were never ended in the app: cycle ended on the sheet date, chocolate made (not final)
--  b) three lots never in the app: old_chocolate_add (as the 57 of 09-12-2026)
-- No growth figures: the pilot start dates are placeholders. pg_temp.go(true) = dry run (raises with the report, nothing kept).
create or replace function pg_temp.go(dry boolean) returns jsonb language plpgsql as $$
declare me uuid := '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b'; dev uuid; box uuid := '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066';
  j record; c cycles; b batches; cid uuid; ids uuid[] := '{}'; v_end timestamptz; went numeric; r jsonb; rep jsonb := '[]';
begin
  select auth_user_id into dev from devices where label = 'Jaivik''s Iphone' and active;
  if dev is null then raise exception 'NO_DEVICE'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', dev, 'role', 'authenticated')::text, true);
  perform set_config('app.sync_person_id', me::text, true);

  for j in select * from (values
      ('P1065', 'PE08', 164.00::numeric, 2.01::numeric, date '2026-12-10'),
      ('P1074', 'PE11', 296.325, 5.85, date '2026-12-10'),
      ('P1071', 'PE26', 148.86, 3.48, date '2026-12-09'),
      ('P1072', 'PE24', 148.37, 2.63, date '2026-12-11')) v(bno, m, ct, ht, ended) loop
    select cy.* into c from cycles cy join batches x on x.id = cy.batch_id where x.batch_no = j.bno and cy.status = 'running' and cy.deleted_at is null for update;
    if c.id is null then raise exception 'NO_RUNNING_CYCLE %', j.bno; end if;
    if (select code from machines where id = c.machine_id) <> j.m then raise exception 'MACHINE_MISMATCH %', j.bno; end if;
    select * into b from batches where id = c.batch_id;
    v_end := greatest((j.ended + time '18:00') at time zone 'Asia/Kolkata', c.start_at + interval '1 minute');
    went := batch_weight_now(b.id);
    cid := gen_random_uuid();
    insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status)
    values (cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), c.site_id, b.id, c.id, j.ct, j.ct, j.ht, b.total_pieces, 'available');
    update cycles set end_at = v_end, end_entered_at = now(), end_remark = 'Ended on the floor ' || to_char(j.ended, 'DD-MM-YYYY') || '; entered from the stock sheet (owner 13-12-2026)',
           ended_by = me, output_chocolate_id = cid, is_final = false, status = 'completed', output_type = 'chocolate', output_weight = j.ct,
           weight_entering = went, net_weight = j.ct - coalesce(went, 0)
     where id = c.id;
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, b.id, null, null);
    ids := ids || cid;
    rep := rep || to_jsonb(j.m || ' ' || coalesce(c.run_no, '') || ' ' || j.bno || ' ended ' || j.ended || ' → ' || (select coalesce(short_code, chocolate_no) from chocolates where id = cid));
  end loop;

  for j in select * from (values
      ('PE13', 'JUL02-26', 10, 195.47::numeric, 3.61::numeric, date '2026-12-11', 20),
      ('PE11', 'AUG01-26', 27, 306.41, 6.82, date '2026-10-29', 10),
      ('PE02', 'JUN05-26', 26, 255.49, 5.77, date '2026-11-10', 10)) v(m, lot, n, ct, ht, ended, seed) loop
    cid := gen_random_uuid();
    perform old_chocolate_add(jsonb_build_object('chocolate_id', cid, 'machine_code', j.m, 'old_batch', j.lot, 'pieces', j.n, 'weight', j.ct, 'height', j.ht,
      'ended_on', j.ended, 'seed_size', j.seed, 'is_final', false, 'note', 'Stock sheet 9-12-2026 (added 13-12-2026)'), now());
    ids := ids || cid;
    rep := rep || to_jsonb(j.m || ' ' || j.lot || ' old stock → ' || (select coalesce(short_code, chocolate_no) from chocolates where id = cid));
  end loop;

  r := sync_apply_core('box.put', jsonb_build_object('box_id', box, 'chocolate_ids', to_jsonb(ids)), now());
  rep := rep || to_jsonb('BOX-1 Hold for laser: ' || (r->>'in_box') || ' chocolates');
  rep := rep || (select jsonb_agg(jsonb_build_object('no', ch.chocolate_no, 'code', ch.short_code, 'ct', ch.current_weight, 'pcs', ch.total_pieces, 'box', ch.box_id = box, 'status', ch.status) order by ch.created_at)
                 from chocolates ch where ch.id = any(ids));
  if dry then raise exception 'DRYRUN %', rep; end if;
  return rep;
end $$;

-- 0215: a whole box whose lots wait BETWEEN cycles (pieces 'in_batch'). Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bx uuid; bxe uuid; bxr uuid; bxm uuid; bxp uuid; r jsonb; r2 jsonb; pv jsonb; pay jsonb; j uuid; n int; n2 int; txt text; row0 text; who record;
  a record; bb record; c record; d record; e record; f record; g record; mach uuid; loose uuid;
  passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST box send') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  create or replace function pg_temp.send(s uuid, kd text, p jsonb) returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now(), 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.as_person(s uuid) returns void language sql as $f$ select set_config('request.headers', json_build_object('x-person-session', s)::text, true) $f$;


  select id into mach from machines where code = 'PE07';
  -- a lot between cycles: a batch with one completed cycle in separate pieces, n blocks of it in a packet that lies in a box
  create or replace function pg_temp.lot(tag text, n int, vault uuid, site uuid, mach uuid, out bid uuid, out ids uuid[], out pkt uuid) language plpgsql as $f$
  begin
    bid := gen_random_uuid();
    insert into batches(id, batch_no, site_id, status, seed_size, holder_size, loaded_at, total_pieces) values (bid, 'TEST-' || tag, site, 'growing', 10, 80, now() - interval '9 days', n);
    insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, status, start_at, start_entered_at, end_at, end_entered_at, output_type, output_weight)
      values (gen_random_uuid(), bid, mach, site, 1, 'batch', 'completed', now() - interval '8 days', now(), now() - interval '2 days', now(), 'pieces', 10 * n);
    insert into storage_boxes(box_no, site_id, purpose, in_box_id) values ('TEST-' || tag || '-PKT', site, 'packet', vault) returning id into pkt;
    with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, grow_count, status, box_id)
      select 'TEST/' || tag || '/B' || i, '3' || lpad((abs(hashtext(tag)) % 100000)::text, 6, '0') || lpad(i::text, 3, '0'), site, 10, 10, 10, 4, 1, 'in_batch', pkt from generate_series(1, n) i returning id, block_no)
      select array_agg(id order by block_no) into ids from y;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, added_at_cycle)
      select bid, i, 1, i, 'block', ids[i], 4, 1 from generate_series(1, n) i;
  end $f$;
  create or replace function pg_temp.vbox(no text, site uuid) returns uuid language sql as $f$
    insert into storage_boxes(box_no, name, site_id, purpose) values (no, no, site, 'any') returning id $f$;

  bx := pg_temp.vbox('TEST-BX', masma); bxe := pg_temp.vbox('TEST-BXE', masma); bxr := pg_temp.vbox('TEST-BXR', masma); bxm := pg_temp.vbox('TEST-BXM', masma); bxp := pg_temp.vbox('TEST-BXP', masma);
  select * into a from pg_temp.lot('A', 3, bx, masma, mach);
  select * into bb from pg_temp.lot('BB', 2, bx, masma, mach);
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status, box_id) values ('TEST/LOOSE/B1', '3999000001', masma, 7, 10, 10, 4, 'available', bx) returning id into loose;

  -- T1 (failure mid-way comes first, on the same box) a refusal in the 2nd job keeps NOTHING of the 1st
  create or replace function pg_temp.boom() returns trigger language plpgsql as $f$ begin if new.piece_no like 'TEST/BB/%' then raise exception 'SIMULATED_FAILURE'; end if; return new; end $f$;
  create trigger test_boom before insert on laser_job_inputs for each row execute function pg_temp.boom();
  select md5(to_jsonb(s)::text) into row0 from storage_boxes s where id = bx;
  perform pg_temp.as_person(s_sup); pv := box_send_preview(bx, 'laser');
  pay := jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bx, 'to_person', p_las, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000,
           'lot_ct', (select jsonb_object_agg(el->>'key', (el->>'ct')::numeric + 0.5) from jsonb_array_elements(pv->'lots') el),
           'expect', (select jsonb_agg(el->>'id') from jsonb_array_elements(pv->'pieces') el), 'skipped_count', 0);
  r := pg_temp.send(s_sup, 'vault.send', pay);
  if r->>'error' like '%SIMULATED_FAILURE%' and not exists (select 1 from box_sends where box_id = bx)
     and not exists (select 1 from laser_job_inputs where piece_id = any(a.ids || bb.ids || loose))
     and (select count(*) from blocks where id = any(a.ids || bb.ids) and status = 'in_batch') = 5 and (select status from blocks where id = loose) = 'available'
     and (select md5(to_jsonb(s)::text) from storage_boxes s where id = bx) = row0
    then passed := passed + 1; else failed := failed || ('T1 rollback ' || r::text); end if;
  drop trigger test_boom on laser_job_inputs;

  -- T2 whole box: every in_batch piece and the loose one go; one job per batch + one for stock, grouped; weights per lot
  j := (pay->>'job_id')::uuid;
  r := pg_temp.send(s_sup, 'vault.send', pay);
  select count(*), count(distinct batch_id) into n, n2 from box_sends where group_id = j;
  if r->>'status' = 'applied' and (r#>>'{result,moved_count}')::int = 6 and (r#>>'{result,skipped_count}')::int = 0 and n = 3 and n2 = 2
     and (select count(*) from blocks where id = any(a.ids || bb.ids || loose) and status = 'at_laser') = 6
     and (select count(distinct piece_id) from laser_job_inputs where piece_id = any(a.ids || bb.ids || loose) and status = 'pending') = 6
     and (select x.input_weight from laser_jobs x join box_sends s on s.id = x.id where s.group_id = j and x.batch_id = a.bid) = 30.5
     and (select x.input_weight from laser_jobs x join box_sends s on s.id = x.id where s.group_id = j and x.batch_id = bb.bid) = 20.5
     and (select count(*) from handovers h join box_sends s on s.id = h.id where s.group_id = j and h.status = 'pending_receipt') = 3
     and (select count(*) from batch_cells where batch_id in (a.bid, bb.bid)) = 5
    then passed := passed + 1; else failed := failed || ('T2 send ' || r::text || ' ' || n); end if;

  -- T3 the same send again, and a second tap: no job, no second link
  select count(*), (select count(*) from laser_job_inputs) into n, n2 from laser_jobs;
  r := pg_temp.send(s_sup, 'vault.send', pay);
  r2 := pg_temp.send(s_sup, 'vault.send', pay || jsonb_build_object('job_id', gen_random_uuid()) - 'expect' - 'lot_ct');
  if (r#>>'{result,already}')::boolean and (r#>>'{result,moved_count}')::int = 6 and r2->>'error' like 'BOX_ALREADY_SENT%'
     and (select count(*) from laser_jobs) = n and (select count(*) from laser_job_inputs) = n2 and (select count(*) from box_sends where box_id = bx) = 3
    then passed := passed + 1; else failed := failed || ('T3 again ' || r::text || r2::text); end if;

  -- T4 empty box: typed error, box unchanged
  select md5(to_jsonb(s)::text) into row0 from storage_boxes s where id = bxe;
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxe, 'to_person', p_las, 'total_ct', 1, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000));
  if r->>'error' like 'BOX_EMPTY%' and not exists (select 1 from box_sends where box_id = bxe) and (select md5(to_jsonb(s)::text) from storage_boxes s where id = bxe) = row0
    then passed := passed + 1; else failed := failed || ('T4 empty ' || r::text); end if;

  -- T5 every piece in a run that is growing: typed error, nothing moves
  select * into c from pg_temp.lot('C', 2, bxr, masma, mach);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, status, start_at, start_entered_at) values (gen_random_uuid(), c.bid, mach, masma, 2, 'batch', 'running', now() - interval '1 hour', now());
  update blocks set box_id = c.pkt where id = any(c.ids); update storage_boxes set in_box_id = bxr where id = c.pkt;   -- a running lot still written as lying in the box
  pay := jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxr, 'to_person', p_las, 'total_ct', 20, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000);
  r := pg_temp.send(s_sup, 'vault.send', pay);
  if r->>'error' like 'BOX_IN_RUN%' and not exists (select 1 from box_sends where box_id = bxr) and (select count(*) from blocks where id = any(c.ids) and status = 'in_batch') = 2
    then passed := passed + 1; else failed := failed || ('T5 in run ' || r::text); end if;

  -- T6 individual re-add (batch.pieces) is as before: in the run = nothing to do; a NEW piece on a growing run is still refused
  r := pg_temp.send(s_adm, 'batch.pieces', jsonb_build_object('batch_id', c.bid, 'op', 'add', 'piece_type', 'block', 'piece_id', c.ids[1], 'row', 1, 'col', 1));
  r2 := pg_temp.send(s_adm, 'batch.pieces', jsonb_build_object('batch_id', c.bid, 'op', 'add', 'piece_type', 'block', 'piece_id', loose, 'row', 2, 'col', 1));
  if (r#>>'{result,already}')::boolean and (select count(*) from batch_cells where block_id = c.ids[1]) = 1 and r2->>'error' like 'BATCH_IS_GROWING%'
    then passed := passed + 1; else failed := failed || ('T6 re-add ' || r::text || r2::text); end if;

  -- T7 mixed box: what cannot go is counted and named, the rest goes; a stale count is refused
  select * into d from pg_temp.lot('D', 2, bxm, masma, mach);
  select * into e from pg_temp.lot('E', 2, bxm, masma, mach);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, status, start_at, start_entered_at) values (gen_random_uuid(), e.bid, mach, masma, 2, 'batch', 'running', now() - interval '1 hour', now());
  update blocks set box_id = e.pkt where id = any(e.ids); update storage_boxes set in_box_id = bxm where id = e.pkt;   -- a running lot still written as lying in the box
  perform pg_temp.as_person(s_sup); pv := box_send_preview(bxm, 'laser');
  pay := jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxm, 'to_person', p_las, 'total_ct', 20, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000);
  r := pg_temp.send(s_sup, 'vault.send', pay || '{"skipped_count": 0}'::jsonb);
  r2 := pg_temp.send(s_sup, 'vault.send', pay || '{"skipped_count": 2}'::jsonb);
  if (pv->>'count')::int = 2 and jsonb_array_length(pv->'skipped') = 2 and pv#>>'{skipped,0,why}' = 'its run is growing now' and r->>'error' like 'BOX_CHANGED%'
     and (r2#>>'{result,moved_count}')::int = 2 and (r2#>>'{result,skipped_count}')::int = 2 and (select count(*) from blocks where id = any(e.ids) and status = 'in_batch') = 2
    then passed := passed + 1; else failed := failed || ('T7 mixed ' || pv::text || r::text || r2::text); end if;

  -- T8 polish: lots not faced yet stop the whole box; faced ones go, one PJ per batch, on the batch
  select * into f from pg_temp.lot('F', 2, bxp, masma, mach);
  select * into g from pg_temp.lot('G', 2, bxp, masma, mach);
  pay := jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'polish', 'box_id', bxp, 'to_person', p_pol, 'side', 'growth');
  r := pg_temp.send(s_sup, 'vault.send', pay);
  -- both lots faced at the laser after their last cycle (one received job per batch)
  foreach j in array array[f.bid, g.bid] loop
    insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, status, processes, batch_id, issued_at, received_at)
      values (j, 'TEST-LJ-' || left(j::text, 6), masma, 'facing', p_las, 'received', '{Same Ht Facing}', j, now() - interval '1 day', now() - interval '1 day');
    insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, status, received_at)
      select gen_random_uuid(), j, 'block', c2.block_id, (select block_no from blocks where id = c2.block_id), 'received', now() - interval '1 day' from batch_cells c2 where c2.batch_id = j;
  end loop;
  r2 := pg_temp.send(s_sup, 'vault.send', pay);
  select count(*), count(distinct x.batch_id) into n, n2 from box_sends s join polish_jobs x on x.id = s.id where s.group_id = (pay->>'job_id')::uuid;
  if r->>'error' like 'BOX_BLOCKED%' and (r2#>>'{result,moved_count}')::int = 4 and n = 2 and n2 = 2
     and (select count(*) from polish_job_pieces where piece_id = any(f.ids || g.ids) and cell_id is not null) = 4
    then passed := passed + 1; else failed := failed || ('T8 polish ' || r::text || r2::text || ' ' || n); end if;

  -- T9 two lots, one typed total that does not match them: refused, never split by guess
  select * into d from pg_temp.lot('H', 2, bxe, masma, mach);
  select * into e from pg_temp.lot('I', 2, bxe, masma, mach);
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxe, 'to_person', p_las, 'total_ct', 99, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000));
  if r->>'error' like 'WEIGHT_PER_LOT%' and not exists (select 1 from box_sends where box_id = bxe) then passed := passed + 1; else failed := failed || ('T9 weight ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' || ');
end $$;

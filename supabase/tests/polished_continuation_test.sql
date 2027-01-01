-- 0206: the next cycle with pieces left out and added (batch.next), a mix that takes pieces out of waiting batches, and closed batches that let go of
-- their pieces after separation and polish. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; adm uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE04'); m2 uuid := (select id from machines where code = 'PE05'); rid uuid := gen_random_uuid(); rid2 uuid := gen_random_uuid(); mo uuid; mo2 uuid; sd uuid[] := '{}'; x uuid; i int; v int;
  b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); b3 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); n1 uuid := gen_random_uuid(); n2 uuid := gen_random_uuid(); n3 uuid := gen_random_uuid();
  cl uuid; bk uuid; ch uuid; pj uuid := gen_random_uuid(); old uuid; r jsonb; r2 jsonb; j jsonb; hts jsonb; cells jsonb; rs uuid := (select id from closure_reasons where active order by name limit 1);
  ph jsonb := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST next phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Adm', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '400 hours', now() + interval '1 hour'), (s_own, own, dev, now() - interval '400 hours', now() + interval '1 hour'), (s_adm, adm, dev, now() - interval '400 hours', now() + interval '1 hour');
  for i in 1..16 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/NX/' || i, '1999964' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30, 'available') returning id into x; sd := sd || x; end loop;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TNX-1', (select t.id from moly_types t where t.diameter = 80 and t.deleted_at is null order by t.code limit 1), masma, 'available') returning id into mo;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TNX-2', (select t.id from moly_types t where t.diameter = 80 and t.deleted_at is null order by t.code limit 1), masma, 'available') returning id into mo2;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) select q.id, q.m, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed' from (values (rid, m1), (rid2, m2)) q(id, m);
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = case machine_id when m1 then rid else rid2 end where machine_id in (m1, m2);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- two batches of 6, each grown once into separate pieces
  for i in 0..1 loop
    perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
    r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', case i when 0 then b1 else b2 end, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[3,3],"size":10}'::jsonb, 'moly_ids', jsonb_build_array(case i when 0 then mo else mo2 end), 'cells',
      (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 1 + (k - 1) / 3, 'col', 1 + (k - 1) % 3, 'x', ((k - 1) % 3 - 1) * 10.5, 'y', ((k - 1) / 3 - 0.5) * 10.5, 'piece_type', 'seed', 'piece_id', sd[6 * i + k])) from generate_series(1, 6) k)), now() - interval '101 hours');
    if r->>'status' <> 'applied' then raise exception 'load: %', r; end if;
    r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', case i when 0 then c1 else c2 end, 'machine_id', case i when 0 then m1 else m2 end, 'batch_id', case i when 0 then b1 else b2 end, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(case i when 0 then mo else mo2 end)), now() - interval '100 hours');
    if r->>'status' <> 'applied' then raise exception 'start: %', r; end if;
    r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', case i when 0 then c1 else c2 end, 'machine_id', case i when 0 then m1 else m2 end, 'end_at', now() - interval '60 hours', 'reason_id', rs, 'result', 'pieces', 'free_machine', true,
       'layout_version', (select layout_version from batches where id = case i when 0 then b1 else b2 end), 'photos', ph,
       'heights', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 2.0, 'weight', 1.5)) from batch_cells where batch_id = case i when 0 then b1 else b2 end)), now() - interval '60 hours');
    if r->>'status' <> 'applied' then raise exception 'end: %', r; end if;
    for x, v in select coalesce(seed_id, block_id), cell_no from batch_cells where batch_id = case i when 0 then b1 else b2 end loop sd[6 * i + v] := x; end loop;   -- grown: they are blocks now
  end loop;

  -- L piece_parents: nothing is free yet
  select set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true) into r2;
  j := piece_parents();
  if j->'pieces' ? sd[1]::text then failed := failed || 'L0'; else passed := passed + 1; end if;

  -- A same pieces: every piece stays, one save = next cycle
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  v := (select layout_version from batches where id = b1);
  hts := (select jsonb_object_agg(coalesce(seed_id, block_id)::text, 2.01) from batch_cells where batch_id = b1);
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n1, 'batch_id', b1, 'layout_version', v, 'total_weight', 9.1, 'photos', ph, 'heights', hts, 'hold', '[]'::jsonb, 'add', '[]'::jsonb, 'holder_size', 9));
  -- H (0208) a holder Ø smaller than the pieces is refused, a new one replaces the saved one even when no piece moves
  if r->>'error' like 'HOLDER_SIZE_REQUIRED%' and (select holder_size from batches where id = b1) = 80 then passed := passed + 1; else failed := failed || ('H1 ' || r::text); end if;
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n1, 'batch_id', b1, 'layout_version', v, 'total_weight', 9.1, 'photos', ph, 'heights', hts, 'hold', '[]'::jsonb, 'add', '[]'::jsonb, 'holder_size', 85));
  if (select holder_size from batches where id = b1) = 85 then passed := passed + 1; else failed := failed || ('H2 ' || r::text); end if;
  if r->>'status' = 'applied' and (r#>>'{result,pieces}')::int = 6 and (r#>>'{result,cycle}')::int = 2 and (select count(*) from batch_continuations where batch_id = b1) = 1 and (select count(*) from batches where id in (b1, b2)) = 2 and (select count(*) from batch_cells where batch_id = b1) = 6 then passed := passed + 1; else failed := failed || ('A ' || r::text); end if;
  -- D1 sent twice (a new client id, same continuation id): nothing doubles
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n1, 'batch_id', b1, 'layout_version', v, 'total_weight', 9.1, 'photos', ph, 'heights', hts));
  if r->>'status' = 'applied' and (r#>>'{result,already}')::boolean and (select count(*) from batch_cells where batch_id = b1) = 6 and (select count(*) from batch_continuations where batch_id = b1) = 1 then passed := passed + 1; else failed := failed || ('D1 ' || r::text); end if;

  -- cycle 2 of batch 2 has not been started: it takes three of its own, holds one, and gets top-ups
  -- B subset with held pieces: hold two of b1 (OK and REJECT), keep four; heights asked only of the kept
  v := (select layout_version from batches where id = b1);
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n2, 'batch_id', b1, 'layout_version', v, 'total_weight', 6.2, 'photos', ph,
     'heights', (select jsonb_object_agg(coalesce(seed_id, block_id)::text, 2.02) from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = any(sd[3:6])),
     'hold', jsonb_build_array(jsonb_build_object('cell_id', (select id from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = sd[1]), 'reason', 'OK · Height', 'weight', 1.4),
                               jsonb_build_object('cell_id', (select id from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = sd[2]), 'reason', 'REJECT · Crack', 'weight', 1.3)),
     'cells', (select jsonb_agg(jsonb_build_object('piece_id', coalesce(seed_id, block_id), 'row', "row", 'col', col, 'x', (col - 2) * 10.5, 'y', ("row" - 2) * 10.5)) from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = any(sd[3:6])), 'layout', '{"rows":[3,3],"size":10}'::jsonb, 'holder_size', 80));
  if r->>'status' = 'applied' and (r#>>'{result,pieces}')::int = 4 and (r#>>'{result,held}')::int = 2 and (select total_pieces from batches where id = b1) = 4 and (select count(*) from batch_cells where batch_id = b1 and held_at_cycle = 2) = 2 then passed := passed + 1; else failed := failed || ('B ' || r::text); end if;

  -- C majority with top-ups: b2 keeps all 6, two fresh seeds are added: 6 of 8 from b2 -> b2's next cycle
  v := (select layout_version from batches where id = b2);
  hts := (select jsonb_object_agg(coalesce(seed_id, block_id)::text, 2.0) from batch_cells where batch_id = b2) || jsonb_build_object(sd[13]::text, 0.3, sd[14]::text, 0.3);
  cells := (select jsonb_agg(jsonb_build_object('piece_id', q.id, 'row', q.r, 'col', q.c, 'x', (q.c - 2) * 10.5, 'y', (q.r - 2) * 10.5))
              from (select coalesce(seed_id, block_id) id, "row" r, col c from batch_cells where batch_id = b2 union all select sd[13], 3, 1 union all select sd[14], 3, 2) q);
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', n3, 'batch_id', b2, 'layout_version', v, 'total_weight', 11, 'photos', ph, 'heights', hts,
     'add', jsonb_build_array(jsonb_build_object('piece_type', 'seed', 'piece_id', sd[13]), jsonb_build_object('piece_type', 'seed', 'piece_id', sd[14])),
     'cells', cells, 'layout', '{"rows":[3,3,3],"size":10}'::jsonb, 'holder_size', 80));
  j := floor_batch_json(b2);
  if r->>'status' = 'applied' and (r#>>'{result,pieces}')::int = 8 and (r#>>'{result,added}')::int = 2 and (select total_pieces from batches where id = b2) = 8 and (select count(*) from batch_cells where batch_id = b2 and added_at_cycle = 2) = 2
     and (select status from seeds where id = sd[13]) = 'in_batch' and (j#>>'{now_heights}') is not null and (select heights from batch_continuations where id = n3) ? (select cell_no::text from batch_cells where batch_id = b2 and coalesce(seed_id, block_id) = sd[14]) then passed := passed + 1; else failed := failed || ('C ' || r::text || coalesce(j->>'now_heights', '-')); end if;
  -- C2 refused: stale layout; owner reads only; closed batch
  r := pg_temp.push('batch.next', s_op, jsonb_build_object('id', gen_random_uuid(), 'batch_id', b2, 'layout_version', v + 99, 'total_weight', 11, 'photos', ph, 'heights', hts));
  perform set_config('request.headers', json_build_object('x-person-session', s_own)::text, true);
  r2 := pg_temp.push('batch.next', s_own, jsonb_build_object('id', gen_random_uuid(), 'batch_id', b2, 'layout_version', v, 'total_weight', 11, 'photos', ph, 'heights', hts));
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  if r->>'error' like 'LAYOUT_CHANGED%' and r2->>'error' like 'OWNER_READ_ONLY%' and not has_function_privilege('authenticated', 'batch_next(jsonb, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'batch_take(uuid[], timestamptz)', 'execute') and not has_function_privilege('anon', 'piece_parents()', 'execute') then passed := passed + 1; else failed := failed || ('C2 ' || r::text || r2::text); end if;

  -- M <=50% mix -> a new batch (batch.load with take): 2 pieces of b1's held OK box, 2 waiting pieces of b2, 2 fresh. b1 and b2 lose what was taken.
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b3, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[2,2],"size":10}'::jsonb, 'take', jsonb_build_array(sd[7], sd[8]), 'cells',
      jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 1, 'col', 1, 'x', -5, 'y', -5, 'piece_type', 'block', 'piece_id', sd[7], 'start_height', 2.0), jsonb_build_object('cell_no', 2, 'row', 1, 'col', 2, 'x', 5, 'y', -5, 'piece_type', 'block', 'piece_id', sd[8], 'start_height', 2.0),
                        jsonb_build_object('cell_no', 3, 'row', 2, 'col', 1, 'x', -5, 'y', 5, 'piece_type', 'seed', 'piece_id', sd[15]), jsonb_build_object('cell_no', 4, 'row', 2, 'col', 2, 'x', 5, 'y', 5, 'piece_type', 'seed', 'piece_id', sd[16]))));
  if r->>'status' = 'applied' and (select count(*) from batch_cells where batch_id = b3 and held_at_cycle is null) = 4 and (select total_pieces from batches where id = b2) = 6 and (select count(*) from batch_cells where batch_id = b2 and held_at_cycle is null) = 6
     and (select status from blocks where id = sd[7]) = 'in_batch' then passed := passed + 1; else failed := failed || ('M ' || r::text || (select total_pieces from batches where id = b2)); end if;
  -- the pieces held OK on b1 are free again and know where they came from
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'release', 'batch_id', b1, 'cell_id', (select id from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = sd[1]), 'to', 'stock'));
  r := pg_temp.push('hold.release', s_adm, jsonb_build_object('cell_id', (select id from batch_cells where batch_id = b1 and coalesce(seed_id, block_id) = sd[1]), 'to', 'stock'));
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  j := piece_parents();
  if (select status from blocks where id = sd[1]) = 'available' and j#>>array['pieces', sd[1]::text, '0'] = b1::text and j#>>array['batches', b1::text, 'state'] = 'live' then passed := passed + 1; else failed := failed || ('L1 ' || r::text || (select status from blocks where id = sd[1]) || (j)::text); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);

  -- P a closed batch with no Final cycle (as an imported one): its block is separated, goes out to polish, comes back and is in stock
  old := gen_random_uuid();
  insert into batches(id, site_id, batch_no, status, total_pieces, ident_machine_id, ident_run, loaded_at) values (old, masma, 'TEST/CLOSED/1', 'completed', 1, m1, 'TEST 01', now() - interval '900 hours');
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/NX/BK', '1999964900', masma, 1, 10, 10, 0.3, 'consumed') returning id into x;
  insert into blocks(block_no, barcode, site_id, seed_id, seed_separated, weight, length, width, height, status) values ('TEST/BK/1', '1999963001', masma, x, true, 2, 10, 10, 2.5, 'available') returning id into bk;
  insert into batch_cells(batch_id, cell_no, "row", col, piece_type, block_id, start_weight, start_height) values (old, 1, 1, 1, 'block', bk, 2, 2.5) returning id into cl;
  update blocks set status = 'in_batch' where id = bk;   -- what the laser separation did
  set constraints all immediate; set constraints all deferred;
  if (select status from blocks where id = bk) = 'available' then passed := passed + 1; else failed := failed || ('P1 ' || (select status from blocks where id = bk)); end if;
  -- P2 a polish job made from that batch: out while it is away, back in stock when it is received
  insert into polish_jobs(id, site_id, job_no, batch_id, after_cycle, status, side, issued_at) values (pj, masma, 'TEST/PJ/1', old, 1, 'issued', 'both', now());
  insert into polish_job_pieces(job_id, cell_id, piece_type, piece_id, cell_no) values (pj, cl, 'block', bk, 1);
  r := to_jsonb((select status from blocks where id = bk));
  update polish_jobs set status = 'received' where id = pj;
  set constraints all immediate; set constraints all deferred;
  if r#>>'{}' = 'at_polish' and (select status from blocks where id = bk) = 'available' and exists (select 1 from jsonb_array_elements(to_jsonb(array(select id from blocks where id = bk and status = 'available'))) q) then passed := passed + 1; else failed := failed || ('P2 ' || r::text || (select status from blocks where id = bk)); end if;
  -- P3 an open batch keeps its pieces
  update blocks set status = 'in_batch' where id = bk; update batches set status = 'loaded' where id = old;
  set constraints all immediate; set constraints all deferred;
  if closed_batch_release(array[bk]) = 0 then passed := passed + 1; else failed := failed || 'P3'; end if;

  -- H a new batch goes on from a closed one: it keeps the run name, its cycles are linked
  update batches set status = 'completed' where id = old;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, status, start_at, start_entered_at, end_at) values (gen_random_uuid(), old, m1, masma, 1, 'batch', 'completed', now() - interval '800 hours', now() - interval '800 hours', now() - interval '700 hours');
  update blocks set status = 'available' where id = bk; set constraints all immediate; set constraints all deferred;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true); j := piece_parents(); perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  x := gen_random_uuid();
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', x, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[1],"size":10}'::jsonb, 'ident_machine_id', m1, 'ident_run', 'TEST 01', 'history', jsonb_build_array(old), 'history_last', 1,
     'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 1, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'block', 'piece_id', bk, 'start_height', 2.5))));
  if j#>>array['batches', old::text, 'state'] = 'closed' and r->>'status' = 'applied' and exists (select 1 from batch_history_links where batch_id = x and from_batch_id = old) then passed := passed + 1; else failed := failed || ('H ' || r::text || (j->'batches')::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

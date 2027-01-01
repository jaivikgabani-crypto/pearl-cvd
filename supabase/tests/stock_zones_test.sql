-- 0192: stock_zones counts every piece once, so the four zones add up to the factory's stock. Aborts at the end (nothing kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); adm uuid; bat uuid := gen_random_uuid(); b uuid[]; sd uuid; lj uuid := gen_random_uuid(); pj uuid := gen_random_uuid(); aj uuid := gen_random_uuid(); ch uuid;
  a jsonb; z jsonb; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST zones');
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  insert into people(name, role, home_site_id) values ('TEST Zones', 'admin', masma) returning id into adm;
  create or replace function pg_temp.z(p jsonb, n int, k text) returns numeric language sql as $f$ select (e->>k)::numeric from jsonb_array_elements(p->'zones') e where (e->>'zone')::int = n $f$;
  create or replace function pg_temp.d(x jsonb, y jsonb, n int, k text) returns numeric language sql as $f$ select pg_temp.z(y, n, k) - pg_temp.z(x, n, k) $f$;
  a := stock_zones(null);

  -- a batch of 4 blocks of 10 ct standing in the lab; one of them is out at the laser, one at polish
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/Z/B' || g, '39999920' || g, masma, 10, 10, 10, 4, case g when 1 then 'at_laser' when 2 then 'at_polish' else 'in_batch' end from generate_series(1, 4) g returning id, block_no) select array_agg(id order by block_no) into b from y;
  insert into batches(id, batch_no, site_id, loaded_at, status, total_pieces, total_weight) values (bat, 'TEST/Z', masma, now(), 'loaded', 4, 40);
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id) select bat, g, 1, g, 'block', b[g] from generate_series(1, 4) g;
  insert into laser_jobs(id, job_no, site_id, operation, issued_at, status, issued_to_person) values (lj, 'TEST-LJ', masma, 'facing', now(), 'issued', adm);
  insert into laser_job_inputs(job_id, piece_type, piece_id, piece_no, issue_weight) values (lj, 'block', b[1], 'TEST/Z/B1', 10);
  update handovers set status = 'accepted' where id in (lj, pj) or job_id = lj;   -- the laser took it
  insert into polish_jobs(id, job_no, site_id, batch_id, issued_at, status) values (pj, 'TEST-PJ', masma, bat, now(), 'issued');
  insert into polish_job_pieces(job_id, cell_no, piece_type, piece_id, piece_no) values (pj, 2, 'block', b[2], 'TEST/Z/B2');
  update handovers set status = 'accepted' where id = pj or job_id = pj;
  z := stock_zones(null);
  if pg_temp.d(a, z, 2, 'pcs') = 2 and pg_temp.d(a, z, 2, 'ct') = 20 then passed := passed + 1; else failed := failed || format('Z1 floor %s pcs %s ct', pg_temp.d(a, z, 2, 'pcs'), pg_temp.d(a, z, 2, 'ct')); end if;
  if pg_temp.d(a, z, 3, 'pcs') = 1 and pg_temp.d(a, z, 4, 'pcs') = 1 then passed := passed + 1; else failed := failed || format('Z2 laser %s polish %s', pg_temp.d(a, z, 3, 'pcs'), pg_temp.d(a, z, 4, 'pcs')); end if;

  -- a block back from polish: acid boiling still pending and its return not accepted: once, at polish, waiting
  a := z;
  insert into blocks(block_no, barcode, site_id, weight, height, status) values ('TEST/Z/P', '3999992090', masma, 7, 4, 'available') returning id into sd;
  insert into polish_jobs(id, job_no, site_id, issued_at, status, acid_status) values (aj, 'TEST-PJ2', masma, now(), 'received', 'pending');
  insert into polish_job_pieces(job_id, cell_no, piece_type, piece_id, piece_no) values (aj, 1, 'block', sd, 'TEST/Z/P');
  insert into handovers(id, site_id, kind, to_person, sent_at, status, pieces) values (gen_random_uuid(), masma, 'polish_return', adm, now(), 'pending_receipt', jsonb_build_array(jsonb_build_object('type', 'block', 'id', sd, 'no', 'TEST/Z/P')));
  z := stock_zones(null);
  if pg_temp.d(a, z, 4, 'pcs') = 1 and pg_temp.d(a, z, 1, 'pcs') = 0 and pg_temp.d(a, z, 4, 'ct') = 7 then passed := passed + 1; else failed := failed || format('Z3 polish %s vault %s', pg_temp.d(a, z, 4, 'pcs'), pg_temp.d(a, z, 1, 'pcs')); end if;

  -- a chocolate back from the laser whose return is not accepted: once, at the laser
  a := z;
  insert into chocolates(chocolate_no, site_id, total_pieces, weight, status) values ('TEST-CH-Z', masma, 6, 90, 'available') returning id into ch;
  insert into handovers(id, site_id, kind, to_person, sent_at, status, pieces) values (gen_random_uuid(), masma, 'laser_return', adm, now(), 'pending_receipt', jsonb_build_array(jsonb_build_object('type', 'chocolate', 'id', ch)));
  z := stock_zones(null);
  if pg_temp.d(a, z, 3, 'pcs') = 6 and pg_temp.d(a, z, 1, 'pcs') = 0 and pg_temp.d(a, z, 2, 'pcs') = 0 then passed := passed + 1; else failed := failed || format('Z4 laser %s vault %s floor %s', pg_temp.d(a, z, 3, 'pcs'), pg_temp.d(a, z, 1, 'pcs'), pg_temp.d(a, z, 2, 'pcs')); end if;

  -- a finished seed is in the vault, under Final stock
  a := z;
  insert into seeds(seed_no, barcode, site_id, weight, height, status) values ('TEST/Z/S', '1999992000', masma, 2, 1, 'finished');
  z := stock_zones(1);
  if pg_temp.d(a, z, 1, 'pcs') = 1 and exists (select 1 from jsonb_array_elements(z->'items') i where i->>'no' = 'TEST/Z/S' and i->>'sub' = 'Final stock') then passed := passed + 1; else failed := failed || format('Z5 vault %s', pg_temp.d(a, z, 1, 'pcs')); end if;

  -- 0194: a batch piece out with no weight of its own takes the share taken off the floor, marked about: the factory total does not drop
  a := stock_zones(null); bat := gen_random_uuid(); pj := gen_random_uuid();
  with y as (insert into blocks(block_no, barcode, site_id, weight, height, status)
    select 'TEST/Z/N' || g, '39999930' || g, masma, null, 4, case g when 1 then 'at_polish' else 'in_batch' end from generate_series(1, 4) g returning id, block_no) select array_agg(id order by block_no) into b from y;
  insert into batches(id, batch_no, site_id, loaded_at, status, total_pieces, total_weight) values (bat, 'TEST/Z2', masma, now(), 'loaded', 4, 44);
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id) select bat, g, 1, g, 'block', b[g] from generate_series(1, 4) g;
  insert into polish_jobs(id, job_no, site_id, batch_id, issued_at, status) values (pj, 'TEST-PJ3', masma, bat, now(), 'issued');
  insert into polish_job_pieces(job_id, cell_no, piece_type, piece_id, piece_no) values (pj, 1, 'block', b[1], 'TEST/Z/N1');
  update handovers set status = 'accepted' where id = pj or job_id = pj;
  z := stock_zones(4);
  if pg_temp.d(a, z, 2, 'ct') = 33 and pg_temp.d(a, z, 4, 'ct') = 11 and exists (select 1 from jsonb_array_elements(z->'items') i where i->>'no' = 'TEST/Z/N1' and (i->>'ct')::numeric = 11 and (i->>'about')::boolean) then passed := passed + 1; else failed := failed || format('Z6 floor %s polish %s', pg_temp.d(a, z, 2, 'ct'), pg_temp.d(a, z, 4, 'ct')); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

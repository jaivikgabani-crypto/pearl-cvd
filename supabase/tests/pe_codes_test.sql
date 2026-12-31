-- 0158: Pearl Exim codes (read-only lookups). Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return null; exception when others then return sqlerrm; end $$;
-- the serials a lookup gives, in its order
create or replace function pg_temp.nos(j jsonb) returns text language sql as $$ select string_agg(x->>'no', ',' order by o) from jsonb_array_elements(j) with ordinality t(x, o) $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); other uuid; u uuid := gen_random_uuid(); dev uuid; x uuid; s uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}'; g jsonb; e text; before text;
  m24 uuid := (select id from machines where code = 'PE24'); m27 uuid := (select id from machines where code = 'PE27');
  b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); b3 uuid := gen_random_uuid(); b4 uuid := gen_random_uuid(); b5 uuid := gen_random_uuid(); y1 uuid := gen_random_uuid(); y0 uuid := gen_random_uuid(); y2 uuid := gen_random_uuid(); y3 uuid := gen_random_uuid();
  c1 uuid; c2 uuid; k1 uuid; k2 uuid; k3 uuid; k4 uuid; k5 uuid; ks uuid; sd uuid; sx uuid; sh uuid; pk uuid; mc uuid := m24;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST codes phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Codes', 'supervisor', masma) returning id into x;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s, x, dev, now() + interval '1 hour');
  insert into sites(code, name, company_id) values ('TSITE', 'TEST other site', (select company_id from sites where id = masma)) returning id into other;

  -- b1 moved: started on PE27, now on PE24 (run "PE27/JUL91-26"); b2 is PE24's own JUL91; b3 + b4 share one name; b5 has only its Kodllin number
  insert into batches(id, batch_no, site_id, loaded_at, ident_machine_id, ident_run, status) values
    (b1, 'TP1', masma, now(), m27, 'JUL91-26', 'growing'), (b2, 'TP2', masma, now(), m24, 'JUL91-26', 'completed'), (b3, 'TP3', masma, now(), m24, 'DEC91-26', 'completed'),
    (b4, 'TP4', masma, now() - interval '9 days', m24, 'DEC91-26', 'completed'), (b5, 'PE24/P99352', masma, now(), m24, null, 'completed');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, status, is_final) values
    (y0, b1, m27, masma, 5, 'JUL91-26', 'batch', now() - interval '9 days', now(), 'completed', false), (y1, b1, m24, masma, 6, 'PE27/JUL91-26', 'batch', now() - interval '3 days', now(), 'completed', false),
    (y2, b2, m24, masma, 2, 'JUL91-26', 'batch', now() - interval '3 days', now(), 'completed', true), (y3, b3, m24, masma, 1, 'DEC91-26', 'batch', now(), now(), 'completed', false);
  insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, status) values ('CH_99001', 'CH_99001', masma, b1, y1, 'consumed') returning id into c1;
  insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, status) values ('CH_99002', 'CH_99002', masma, b2, y2, 'available') returning id into c2;
  -- seeds: bought 10/10 that measures 8.6; 5-digit; no serial
  insert into seeds(seed_no, site_id, length, width, status, barcode) values ('201226/10/10/0.01-1.20/SC01/PS9_1', masma, 8.6, 8.5, 'in_batch', '1000990123') returning id into sd;
  insert into seeds(seed_no, site_id, length, width, status, barcode) values ('S990140', masma, 7.6, 7.6, 'available', '1000990140') returning id into sx;
  insert into seeds(seed_no, site_id, length, width, status, barcode) values ('201226/15/15/0.01-1.20/SC01/PS9_2', masma, 14.8, 14.8, 'available', null);
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id) values (b1, 7, 1, 7, 'seed', sd);
  -- blocks: k1 grown on that seed in b1 (cell 7), now reloaded in b3 at cell 2; k2 + k3 plates cut from k1; k4 only a cell; k5 Kodllin, no batch, ks Kodllin number with its cell in it
  insert into blocks(block_no, site_id, barcode, chocolate_id, seed_id, status) values ('TP1/B7', masma, '3000099095', c1, sd, 'in_batch') returning id into k1;
  insert into blocks(block_no, site_id, barcode, parent_block_id, seed_id, status) values ('TP1/B7/1', masma, '3000099096', k1, sd, 'available') returning id into k2;
  insert into blocks(block_no, site_id, barcode, parent_block_id, seed_id, status, final_at) values ('TP1/B7/2', masma, '3000099097', k1, sd, 'finished', now()) returning id into k3;
  insert into blocks(block_no, site_id, barcode, status) values ('B99098', masma, '3000099098', 'available') returning id into k4;
  insert into blocks(block_no, site_id, barcode, status) values ('B99099', masma, '3000099099', 'available') returning id into k5;
  insert into blocks(block_no, site_id, barcode, status) values ('OTHER/B1', other, '3000099100', 'available');
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id) values (b3, 2, 1, 2, 'block', k1), (b2, 4, 1, 4, 'block', k4);
  insert into seeds(seed_no, site_id, status, barcode, origin, from_block_id, from_batch_id) values ('S990299', masma, 'available', '1000990299', 'slice', k1, b1) returning id into sh;
  insert into storage_boxes(box_no, name, site_id, purpose, active) values ('PKT-9912', 'TEST packet', masma, 'packet', true) returning id into pk;
  update blocks set box_id = pk where id = k2;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
  before := (select md5(string_agg(t::text, '|' order by id)) from blocks t) || (select md5(string_agg(t::text, '|' order by id)) from batches t);
  set local role authenticated;

  -- T1 a moved batch keeps its first machine, "now on" beside it; its chocolate the same
  g := piece_codes(array['TP1', 'CH_99001']);
  if g->'TP1'->>'machine' = 'PE27' and g->'TP1'->>'run' = 'JUL91-26' and g->'TP1'->>'cycle' = '6' and g->'TP1'->>'now_machine' = 'PE24' and g->'CH_99001'->>'machine' = 'PE27' and g->'CH_99001'->>'cycle' = '6'
    then passed := passed + 1; else failed := failed || ('T1 ' || g::text); end if;

  -- T2 a reloaded block: the batch and cell it was grown in, and where it sits now; plates keep their own number; a block with no chocolate goes by its cell; none at all has no batch
  g := piece_codes(array['B99095', 'B99096', 'TP1/B7/2', '3000099098', 'B99099']);
  if g->'B99095'->>'machine' = 'PE27' and g->'B99095'->>'cell' = '7' and g->'B99095'->'now'->>'batch_no' = 'TP3' and g->'B99095'->'now'->>'cell' = '2' and not g->'B99095' ? 'child'
    and g->'B99096'->>'child' = '1' and g->'B99096'->>'cell' = '7' and not g->'B99096' ? 'now' and g->'TP1/B7/2'->>'child' = '2' and g->'TP1/B7/2'->>'final' = 'true'
    and g->'3000099098'->>'cell' = '4' and g->'3000099098'->>'batch_no' = 'TP2' and g->'B99099'->>'serial' = 'B99099' and not g->'B99099' ? 'machine'
    then passed := passed + 1; else failed := failed || ('T2 ' || g::text); end if;

  -- T3 seeds: 08 / 10 / 20 (as bought first, then nearest), full serial, none without a serial; a harvested seed names its batch and cell
  g := piece_codes(array['S990123', 'S990140', '201226/15/15/0.01-1.20/SC01/PS9_2', 'S990299']);
  if g->'S990123'->>'size' = '10' and g->'S990123'->>'serial' = 'S990123' and g->'S990140'->>'size' = '8' and g->'201226/15/15/0.01-1.20/SC01/PS9_2'->>'size' = '10' and not g->'201226/15/15/0.01-1.20/SC01/PS9_2' ? 'serial'
    and g->'S990299'->>'harvested' = 'true' and g->'S990299'->>'machine' = 'PE27' and g->'S990299'->>'cell' = '7' and not g->'S990123' ? 'harvested' then passed := passed + 1; else failed := failed || ('T3 ' || g::text); end if;

  -- T4 packet: the batch its blocks were grown in
  g := piece_codes(array['PKT-9912']); if g->'PKT-9912'->>'machine' = 'PE27' and (g->'PKT-9912'->>'cycle')::int > 0 and g->'PKT-9912'->>'kind' = 'packet'
     and packet_codes(array[pk])->(pk::text)->>'run' is not null and (packet_codes(array[pk])->(pk::text)->>'cycle')::int = (g->'PKT-9912'->>'cycle')::int /* 0207: a packet of batch pieces says its run and cycle */ then passed := passed + 1; else failed := failed || ('T4 ' || g::text); end if;

  -- T5 every old number still scans to the same piece, first
  e := ''; if scan_lookup('B99095')->>'id' <> k1::text or scan_lookup('3000099095')->>'id' <> k1::text or scan_lookup('CH_99001')->>'id' <> c1::text or scan_lookup('S990140')->>'id' <> sx::text
      or scan_lookup('PE24')->>'type' <> 'machine' or scan_lookup('TP1/B7')->>'id' <> k1::text then e := e || 'old '; end if;
  if scan_lookup('NOTHING-HERE') is not null or scan_lookup('') is not null or scan_lookup('CH · PE27-JUL81') is not null then e := e || 'unknown'; end if;
  if e = '' then passed := passed + 1; else failed := failed || ('T5 ' || e); end if;

  -- T6 new codes scan, spaced or not, with or without the year; the moved batch and PE24's own JUL91 never mix
  e := ''; if scan_lookup('CH · PE27-JUL91 · C6')->>'id' is distinct from c1::text then e := e || 'ch '; end if;
  -- 0176: the batch from PE27 runs on PE24 now, so this name is of two chocolates: a list to choose from; the cycle tells them apart
  if scan_lookup('CH · PE24-JUL91')->>'type' is distinct from 'choose' or pg_temp.nos(scan_lookup('CH · PE24-JUL91')->'options') is distinct from 'CH_99002,CH_99001' then e := e || 'ch24 '; end if;
  if scan_lookup('CH · PE24-JUL91 · C2')->>'id' is distinct from c2::text or scan_lookup('CH · PE24-JUL91 · C6')->>'id' is distinct from c1::text then e := e || 'ch24-cycle '; end if;
  if scan_lookup('FIN · PE24-JUL91 · C2') is not null then e := e || 'fin24 '; end if;
  if scan_lookup('ch pe27-jul91-26')->>'id' is distinct from c1::text then e := e || 'ch-year '; end if;
  if scan_lookup('CH · PE27-JUL91-27') is not null then e := e || 'other year '; end if;
  if scan_lookup('S10-990123')->>'id' is distinct from sd::text or scan_lookup('S08-990140')->>'id' is distinct from sx::text then e := e || 'seed '; end if;
  if scan_lookup('SR10 · PE27-JUL91 · 07')->>'id' is distinct from sh::text then e := e || 'harvested '; end if;
  if scan_lookup('B · PE27-JUL91 · 07/1')->>'id' is distinct from k2::text then e := e || 'plate '; end if;
  if scan_lookup('PK · PE27-JUL91 · C6')->>'id' is distinct from pk::text then e := e || 'packet '; end if;
  if scan_lookup('PE27 · JUL 91 · C6')->>'id' is distinct from b1::text or scan_lookup('PE27 · JUL 91')->>'type' is distinct from 'batch' then e := e || 'batch '; end if;
  if e = '' then passed := passed + 1; else failed := failed || ('T6 ' || e); end if;

  -- T7 a code several share: a list to choose from, never a silent pick
  g := scan_lookup('B · PE27-JUL91 · 07'); e := pg_temp.nos(g->'options');
  if g->>'type' = 'choose' and e = 'TP1/B7,TP1/B7/1,TP1/B7/2' and pg_temp.nos(scan_lookup('PE24 · DEC 91')->'options') = 'TP3,TP4' then passed := passed + 1; else failed := failed || ('T7 ' || coalesce(g::text, 'null')); end if;

  -- T8 Stock search: new codes find; status tabs still apply; old numbers and plain text as before
  e := ''; if pg_temp.nos(stock_search_f('block', 'B · PE27-JUL91 · 07', 'available')->'rows') is distinct from 'TP1/B7/1' then e := e || 'block ' || stock_search_f('block', 'B · PE27-JUL91 · 07', 'available')::text; end if;
  if stock_search_f('block', '22095', 'available')->>'total' <> '0' or stock_search_f('block', 'B99096', 'available')->>'total' <> '1' or stock_search_f('block', '99098', 'available')->>'total' <> '1' then e := e || 'old '; end if;
  if stock_search_f('chocolate', 'CH · PE24-JUL91', 'available')->>'total' <> '1' or stock_search_f('seed', 'S08-990140', 'available')->>'total' <> '1' then e := e || 'kinds '; end if;
  if e = '' then passed := passed + 1; else failed := failed || ('T8 ' || e); end if;

  -- T9 another site's pieces are never named; no sign-in, no codes; the helpers are not callable
  if piece_codes(array['B99100']) = '{}'::jsonb and coalesce(pg_temp.err('select * from pe_batches()'), '') like 'permission denied%' and coalesce(pg_temp.err(format('select * from pe_pieces(%L,%L,%L)', '{}', '{}', '{}')), '') like 'permission denied%'
    then passed := passed + 1; else failed := failed || 'T9'::text; end if;
  set local role anon; if coalesce(pg_temp.err('select piece_codes(array[''TP1''])'), '') like 'permission denied%' and coalesce(pg_temp.err('select pe_lookup(''PE27 JUL91'')'), '') like 'permission denied%' then passed := passed + 1; else failed := failed || 'T10 anon'::text; end if;
  reset role;

  -- T11 nothing was written
  if before = (select md5(string_agg(t::text, '|' order by id)) from blocks t) || (select md5(string_agg(t::text, '|' order by id)) from batches t) then passed := passed + 1; else failed := failed || 'T11 rows changed'::text; end if;

  -- T12 a plate of a plate keeps both numbers ("…/B7/2-2"); a batch whose only run is not a month name goes by its own number
  insert into blocks(block_no, site_id, barcode, parent_block_id, seed_id, status) values ('TP1/B7/2-2', masma, '3000099106', k3, sd, 'available');
  update cycles set run_no = 'EXP' where id = y3; update batches set ident_run = null where id = b3;
  set local role authenticated; g := piece_codes(array['B99106', 'TP3']); reset role;
  if g->'B99106'->>'child' ~ '^2[-/]2$' and g->'B99106'->>'cell' = '7' and g->'TP3'->>'run' = 'TP3' then passed := passed + 1; else failed := failed || ('T12 ' || g::text); end if;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

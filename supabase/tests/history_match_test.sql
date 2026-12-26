-- 0174: matches by the pieces, the preview before linking, the archive by hand, old stock. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
create or replace function pg_temp.wb(b uuid) returns jsonb language sql as 'select z from jsonb_array_elements(history_workbench()) z where z->>''batch_id'' = $1::text';
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; ad uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_ad uuid := gen_random_uuid(); t timestamptz := date_trunc('minute', now()); ok int := 0; failed text[] := '{}'; r jsonb; j jsonb; x text; y text; n int;
  m uuid := (select id from machines where code = 'PE04'); m2 uuid := (select id from machines where code = 'PE05'); b uuid[] := array(select gen_random_uuid() from generate_series(1, 9)); bl uuid[] := array(select gen_random_uuid() from generate_series(1, 4)); kid uuid[] := array(select gen_random_uuid() from generate_series(1, 4)); ch uuid := gen_random_uuid(); ch2 uuid := gen_random_uuid(); harv uuid := gen_random_uuid();
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST match phone') returning devices.id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning people.id into op; insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning people.id into own; insert into people(name, role, home_site_id) values ('TEST Adm', 'admin', masma) returning people.id into ad;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t, t + interval '1 hour'), (s_own, own, dev, t, t + interval '1 hour'), (s_ad, ad, dev, t, t + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_ad);
  -- b1 (cycle 1, PE05) and b2 (cycles 2, 3, and 4 later on, beside the batch that needs them) held the mother blocks; b3 needs 1-4: two of the same blocks and two cut from the others; b4 has the same machine and run name but other pieces
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, loaded_at, ident_machine_id, ident_run, notes) values
    (b[1], 'PE05/T00921', m2, masma, 'batch', 10, 80, 4, 'completed', 990951, t - interval '90 days', m2, 'AUG08-25', 'Original lot: AUG08'), (b[2], 'PE05/T00922', m2, masma, 'batch', 10, 80, 4, 'growing', 990952, t - interval '70 days', m2, 'AUG09-25', null),
    (b[3], 'PE04/T00923', m, masma, 'batch', 10, 80, 4, 'growing', 990953, t - interval '6 days', m, 'SEP09-25', null), (b[4], 'P9924', m, masma, 'batch', 10, 80, 4, 'completed', null, t - interval '60 days', m, 'SEP09-25', null),
    (b[5], 'PE04/T00925', m, masma, 'batch', 10, 80, 5, 'growing', 990955, t - interval '20 days', m, 'OCT08-25', null), (b[6], 'P9926', m, masma, 'batch', 10, 80, 5, 'growing', null, t - interval '20 days', m, 'OCT-OLD', 'Old stock'),
    (b[7], 'PE04/T00927', m, masma, 'batch', 10, 80, 9, 'growing', 990957, t - interval '40 days', m, 'OCT09-25', null), (b[8], 'PE04/T00928', m, masma, 'batch', 10, 80, 3, 'completed', 990958, t - interval '200 days', m, 'JAN08-25', null),
    (b[9], 'P9929', m2, masma, 'batch', 10, 80, 5, 'growing', null, t - interval '10 days', m2, 'NOV08-25', null);
  insert into chocolates(id, chocolate_no, site_id, batch_id, height, weight, status) values (ch, 'CH_T9926', masma, b[6], 3.25, 120.5, 'available'), (ch2, 'CH_T9922', masma, b[2], 2.9, 90, 'consumed');
  insert into blocks(id, block_no, barcode, site_id, status) select bl[i], 'B_T992' || i, 'T992' || i, masma, 'consumed' from generate_series(1, 4) i;
  insert into blocks(id, block_no, barcode, site_id, status, parent_block_id) select kid[i], 'B_T993' || i, 'T993' || i, masma, 'in_batch', bl[i] from generate_series(3, 4) i;
  insert into seeds(id, seed_no, barcode, site_id, status, from_block_id) values (harv, 'S_T9999994', 'T9999994', masma, 'in_batch', bl[1]);
  insert into batch_cells(batch_id, cell_no, "row", col, piece_type, block_id) select z, i, 1, i, 'block', bl[i] from generate_series(1, 4) i, unnest(b[1:2]) z union all select b[3], i, 1, i, 'block', case when i < 3 then bl[i] else kid[i] end from generate_series(1, 4) i;
  insert into batch_cells(batch_id, cell_no, "row", col, piece_type, seed_id) values (b[9], 1, 1, 1, 'seed', harv);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, run_hours, avg_batch_height, avg_growth, status, kodllin_id, weight_entering, output_chocolate_id)
    select gen_random_uuid(), v.bat, coalesce(v.mc, m), masma, v.no, v.run, 'batch', t - v.s * interval '1 day', t, t - v.e * interval '1 day', v.h, v.h0, v.h1, 'completed', v.kod, v.w, v.cho from (values (b[1], m2, 1, 'AUG08-25', 90, 83, 160, 0.4, 1.5, 990961, 60.0, null::uuid), (b[2], m2, 2, 'AUG09-25', 70, 63, 150, 1.5, 2.4, 990962, 90, null), (b[2], m2, 3, 'AUG09-25', 60, 53, 150, 2.3, 3.1, 990963, 110, null), (b[2], m2, 4, 'AUG09-25', 3, 2, 20, 3.1, 3.3, 990964, 115, null),
      (b[4], m, 1, 'SEP09-25', 60, 55, 100, 0.4, 1, null, null, null), (b[5], m, 0, 'OCT08-25', 50, 45, 100, 0.4, 1, 990965, 20, null), (b[5], m, 1, 'OCT08-25', 40, 35, 100, 1, 2, 990966, 40, null), (b[5], m, 2, 'OCT08-25', 30, 20, 100, 2, 3, 990967, 120.51, null),
      (b[6], m, 1, null, 20, 20, null, 3.25, null, null, null, ch), (b[7], m, 0, 'OCT09-25', 40, 38, 50, 0.4, 0.6, 990968, 20, null), (b[7], m, 1, 'OCT09-25', 36, 30, 50, 0.6, 1, 990969, 20, null), (b[7], m, 3, 'OCT09-25', 28, 22, 50, 1, 1.4, 990970, 20, null), (b[8], m, 1, 'JAN08-25', 200, 190, 50, 1, 1.4, 990971, 20, null)) v(bat, mc, no, run, s, e, h, h0, h1, kod, w, cho);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, status, kodllin_id) values (gen_random_uuid(), b[3], m, masma, 5, 'SEP09-25', 'chocolate', t - interval '6 days', t, 'running', 990972);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) values (gen_random_uuid(), b[9], m2, masma, 1, 'batch', t - interval '10 days', t, 'running');

  -- A1 the same pieces and the pieces they were cut from, place by place; a harvested seed does not go back to its mother block
  select string_agg(l.other::text || ':' || l.same || '/' || l.line || array_to_string(l.cells, ','), ' ' order by l.other) into x from history_lines(array[b[3]]) l;
  select string_agg(z::text || ':2/41,2,3,4', ' ' order by z) into y from unnest(b[1:2]) z; select count(*) into n from history_lines(array[b[9]]);
  if x = y and n = 0 then ok := ok + 1; else failed := failed || ('A1 ' || coalesce(x, 'none') || ' n' || n); end if;
  -- A2 to look before linking: both batches with their pieces, only the cycles from before; the one with only the same name comes last and shares nothing; the note is shown
  r := history_match(b[3]); select string_agg(concat_ws(':', c->>'batch_no', c->>'same', c->>'line', c->>'by_name', jsonb_array_length(c->'cycles')), ' ' order by o) into x from jsonb_array_elements(r->'cands') with ordinality v(c, o);
  if x in ('PE05/T00921:2:4:false:1 PE05/T00922:2:4:false:2 P9924:0:0:true:1', 'PE05/T00922:2:4:false:2 PE05/T00921:2:4:false:1 P9924:0:0:true:1') and r->>'seen' = '4' and r->'batch'->>'cells' = '4' and r::text like '%Original lot: AUG08%' then ok := ok + 1; else failed := failed || ('A2 ' || coalesce(x, 'none') || ' seen ' || (r->>'seen')); end if;
  -- A3 any other batch somebody ticks can be looked at too
  r := history_match(b[3], array[b[8]]); if jsonb_array_length(r->'cands') = 1 and r->'cands'->0->>'batch_no' = 'PE04/T00928' and r->'cands'->0->>'line' = '0' then ok := ok + 1; else failed := failed || ('A3 ' || r::text); end if;
  -- A4 the floor without the right sees nothing, and the inner functions are closed
  select string_agg(f, ' ') into x from unnest(array['history_lines(uuid[])', 'history_cands(uuid[])', 'history_archive_save(jsonb,timestamptz)', 'cycle_unsure(cycles)']) f where has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute');
  if x is null and not has_function_privilege('anon', 'public.history_match(uuid,uuid[])', 'execute') and not has_function_privilege('anon', 'public.history_workbench()', 'execute') then ok := ok + 1; else failed := failed || ('A4 ' || coalesce(x, 'anon')); end if;

  -- B1 the workbench offers them with their numbers from before (4 ran beside it, so it is not one); by name only for older phones
  r := pg_temp.wb(b[3]); select string_agg(concat_ws(':', c->>'batch_no', c->>'nos', c->>'line'), ' ' order by c->>'batch_no') into x from jsonb_array_elements(r->'cands') c;
  if r->>'tab' = 'todo' and r->>'missing' = '[1, 2, 3, 4]' and x = 'P9924:[1]:0 PE05/T00921:[1]:4 PE05/T00922:[2, 3]:4' and jsonb_array_length(r->'match') = 1 and r->>'seen' = '4' then ok := ok + 1; else failed := failed || ('B1 ' || coalesce(x, 'none') || (r - 'cands')::text); end if;
  -- B2 cycles 0, 1, 2 are whole and still grow in Kodllin: open; 0, 1, 3 is not: number 2 is missing; a finished one is archived by itself
  if pg_temp.wb(b[5])->>'tab' = 'open' and not (pg_temp.wb(b[5])->>'late')::boolean and pg_temp.wb(b[7])->>'tab' = 'todo' and pg_temp.wb(b[7])->>'missing' = '[2]' and (pg_temp.wb(b[7])->>'late')::boolean and pg_temp.wb(b[8])->>'tab' = 'archived' and pg_temp.wb(b[8])->'archive' is null then ok := ok + 1; else failed := failed || ('B2 ' || concat_ws(' ', pg_temp.wb(b[5])::text, pg_temp.wb(b[7])::text)); end if;
  -- B3 one batch in stock twice is only shown, on both sides
  if pg_temp.wb(b[5])->'twin'->>'batch_no' = 'P9926' and pg_temp.wb(b[6])->'twin'->>'batch_no' = 'PE04/T00925' and (select string_agg(status, ' ') from batches where id in (b[5], b[6])) = 'growing growing' then ok := ok + 1; else failed := failed || ('B3 ' || coalesce(pg_temp.wb(b[5])::text, 'none')); end if;
  -- B4 old stock: the height is the one after the cycle, and nobody checked the number; with the right number the question is gone
  select c into j from jsonb_array_elements(batch_timeline(b[6])->'cycles') c; x := concat_ws(' ', j->>'h_in', j->>'h_out', j->>'unsure', pg_temp.wb(b[6])->>'unsure');
  update cycles set cycle_no = 3 where batch_id = b[6]; select c into j from jsonb_array_elements(batch_timeline(b[6])->'cycles') c; y := concat_ws(' ', j->>'h_out', j->>'unsure', pg_temp.wb(b[6])->>'missing'); update cycles set cycle_no = 1 where batch_id = b[6];
  if replace(x, '3.250', '3.25') = '3.25 true true' and replace(y, '3.250', '3.25') = '3.25 [1, 2]' then ok := ok + 1; else failed := failed || ('B4 ' || x || ' | ' || y); end if;
  -- B5 a batch that grows in Kodllin while its pieces went on in a later batch
  update cycles set start_at = t - interval '15 days' where batch_id = b[9]; insert into batch_cells(batch_id, cell_no, "row", col, piece_type, block_id) select z, i + 10, 3, i, 'block', kid[i] from generate_series(3, 4) i, unnest(array[b[5], b[9]]) z;
  if (select string_agg(concat_ws(':', c->>'batch_no', c->>'same'), ' ' order by c->>'batch_no') from jsonb_array_elements(pg_temp.wb(b[5])->'went') c) = 'P9929:2 PE04/T00923:2' then ok := ok + 1; else failed := failed || ('B5 ' || pg_temp.wb(b[5])::text); end if;

  -- C1 the owner archives two with a reason: only the rows are put away
  select md5(string_agg(z::text, '|' order by z.id)) into x from batches z where id = any(b);
  perform pg_temp.ses(s_own); j := pg_temp.push('history.archive', s_own, jsonb_build_object('batch_ids', jsonb_build_array(b[5], b[7]), 'on', true, 'reason', 'Counted as P9926', 'signed_by', own)); r := pg_temp.wb(b[7]);
  select md5(string_agg(z::text, '|' order by z.id)) into y from batches z where id = any(b);
  if j->>'status' = 'applied' and j->'result'->>'n' = '2' and r->>'tab' = 'archived' and r->'archive'->>'reason' = 'Counted as P9926' and r->'archive'->>'by' = 'TEST Own' and pg_temp.wb(b[5])->>'tab' = 'archived' and x = y then ok := ok + 1; else failed := failed || ('C1 ' || j::text || r::text); end if;
  -- C2 again changes nothing; an Admin takes one back
  perform pg_temp.ses(s_ad); j := pg_temp.push('history.archive', s_ad, jsonb_build_object('batch_ids', jsonb_build_array(b[5], b[7]), 'reason', 'Second time', 'signed_by', ad)); r := pg_temp.push('history.archive', s_ad, jsonb_build_object('batch_ids', jsonb_build_array(b[7]), 'on', false, 'signed_by', ad));
  if j->'result'->>'n' = '0' and r->'result'->>'n' = '1' and pg_temp.wb(b[7])->>'tab' = 'todo' and pg_temp.wb(b[5])->'archive'->>'reason' = 'Counted as P9926' and (select count(*) from history_archives where batch_id = any(b)) = 2 then ok := ok + 1; else failed := failed || ('C2 ' || j::text || r::text); end if;
  -- C3 no reason, nothing ticked, an operator, an operator's PIN on an Admin's phone, writing past the functions
  x := concat_ws(' ', substring(pg_temp.push('history.archive', s_ad, jsonb_build_object('batch_ids', jsonb_build_array(b[7]), 'reason', ' ', 'signed_by', ad))->>'error' from '^[A-Z_]+'), substring(pg_temp.push('history.archive', s_ad, jsonb_build_object('reason', 'abc', 'signed_by', ad))->>'error' from '^[A-Z_]+'),
    substring(pg_temp.push('history.archive', s_ad, jsonb_build_object('batch_ids', jsonb_build_array(b[7]), 'reason', 'abc', 'signed_by', op))->>'error' from '^[A-Z_]+'));
  perform pg_temp.ses(s_op); x := x || ' ' || substring(pg_temp.push('history.archive', s_op, jsonb_build_object('batch_ids', jsonb_build_array(b[7]), 'reason', 'abc', 'signed_by', op))->>'error' from '^[A-Z_]+');
  if x = 'ARCHIVE_REASON ARCHIVE_NONE ADMIN_ONLY NOT_ALLOWED' and not has_table_privilege('authenticated', 'public.history_archives', 'insert') and not has_table_privilege('authenticated', 'public.history_archives', 'update') and not has_table_privilege('anon', 'public.history_archives', 'select') then ok := ok + 1; else failed := failed || ('C3 ' || x); end if;

  -- D1 linking the set: both are joined, 4 is left for the sheet; a date without a time stays a date
  perform pg_temp.ses(s_ad); j := pg_temp.push('history.link', s_ad, jsonb_build_object('batch_id', b[3], 'add', jsonb_build_array(b[1], b[2]), 'signed_by', ad)); x := pg_temp.wb(b[3])->>'missing';
  r := pg_temp.push('history.sheet', s_ad, jsonb_build_object('batch_id', b[3], 'signed_by', ad, 'cycles', jsonb_build_array(jsonb_build_object('no', 4, 'start_at', t - interval '40 days', 'end_at', t - interval '33 days', 'end_day', true, 'h_in', 3.0, 'h_out', 3.6))));
  select concat_ws(' ', c->>'start_day', c->>'end_day', c->>'h_out') into y from jsonb_array_elements(batch_timeline(b[3])->'cycles') c where c->>'no' = '4';
  if x = '[4]' and y = 'false true 3.60' and pg_temp.wb(b[3])->>'tab' = 'linked' and not exists (select 1 from jsonb_array_elements(history_match(b[3])->'cands') c where (c->>'batch_id')::uuid in (b[1], b[2])) and jsonb_array_length(history_match(b[3])->'linked') = 2 then ok := ok + 1; else failed := failed || ('D1 ' || coalesce(x, '') || coalesce(y, '') || j::text || r::text); end if;
  -- D2 a batch is found by any piece number that was in it, old or new
  select string_agg(distinct c->>'batch_no', ' ' order by c->>'batch_no') into x from jsonb_array_elements(history_search(null, 'b_t9921')) c; select string_agg(distinct c->>'batch_no', ' ' order by c->>'batch_no') into y from jsonb_array_elements(history_search(null, 'CH_T9926')) c;
  if x = 'PE04/T00923 PE05/T00921 PE05/T00922' and y = 'P9926' then ok := ok + 1; else failed := failed || ('D2 ' || coalesce(x, 'none') || ' | ' || coalesce(y, 'none')); end if;
  -- D3 without a search the batch with the same pieces stands above the one with only the same name
  update batch_history_links set deleted_at = t where batch_id = b[3]; r := history_search(b[3]);
  if (select max(o) from jsonb_array_elements(r) with ordinality v(c, o) where c->>'batch_no' like 'PE05/T0092_') < (select o from jsonb_array_elements(r) with ordinality v(c, o) where c->>'batch_no' = 'P9924') and r->0->>'line' = '4' then ok := ok + 1; else failed := failed || ('D3 ' || r::text); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;

-- Purchases + Kodllin-format numbering, scrap rules, the piece_events ledger and scan lookup. Aborts at the end (nothing kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid();
  band uuid := (select id from size_bands where label = '10/10/1.21-2.00');
  white uuid := (select id from colors where code = 'WHITE'); t2 uuid := (select id from stress_types where code = 'T2');
  mt moly_types; r jsonb; seq_before bigint; moly_before bigint; s seeds; n int;
  passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST stock phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_op, op, dev, now() + interval '1 hour'), (s_sup, sup, dev, now() + interval '1 hour');
  select last_value into seq_before from number_sequences where kind = 'purchase_no';
  select * into mt from moly_types where code = 'F/80/4/F/0';
  select coalesce(last_value, 0) into moly_before from number_sequences where kind = 'moly_no' and scope = mt.code;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 operator cannot create purchases
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  begin
    r := create_purchase(jsonb_build_object('kind', 'seed', 'site_id', masma, 'purchase_date', '2026-12-01',
           'seeds', jsonb_build_array(jsonb_build_object('size_band_id', band, 'weight', 1.2))));
    failed := failed || 'T1 operator created a purchase';
  exception when others then passed := passed + 1;
  end;

  -- T2 supervisor buys 2 seeds → Kodllin-format numbers, next purchase no, seed barcodes continue
  perform set_config('request.headers', json_build_object('x-person-session', s_sup)::text, true);
  r := create_purchase(jsonb_build_object('kind', 'seed', 'site_id', masma, 'purchase_date', '2026-12-01', 'price_ct', 50,
         'party_id', (select id from parties where name = 'Pearl Exim'),
         'seeds', jsonb_build_array(
            jsonb_build_object('size_band_id', band, 'color_id', white, 'stress_id', t2, 'weight', 1.33, 'length', 11.05, 'width', 9.53, 'height', 1.46),
            jsonb_build_object('size_band_id', band, 'color_id', white, 'stress_id', t2, 'weight', 1.20, 'length', 10.9, 'width', 9.4, 'height', 1.40))));
  if r->>'purchase_no' = 'PUR/011226/' || lpad((seq_before + 1)::text, 4, '0')
     and r->'items'->0->>'no' = '011226/10/10/1.21-2.00/SC01/PS' || (seq_before + 1) || '_1'
     and r->'items'->1->>'no' like '%_2' and (r->'items'->0->>'barcode') ~ '^1\d{9}$'
  then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;
  -- T2b the value is price x carat; 0175: a phone's sign-in cannot read it
  begin perform total_value from purchases where id = (r->>'purchase_id')::uuid; failed := failed || 'T2b price readable'::text; exception when insufficient_privilege then null; end;
  reset role; if (select total_value from purchases where id = (r->>'purchase_id')::uuid) = round(2.53 * 50, 2) then passed := passed + 1; else failed := failed || 'T2b value'::text; end if; set local role authenticated;

  -- T3 the ledger recorded 'purchased' with the supervisor
  select * into s from seeds where seed_no = r->'items'->0->>'no';
  select count(*) into n from piece_events where piece_id = s.id and event_type = 'purchased' and person_id = sup and purchase_id = s.purchase_id;
  if n = 1 then passed := passed + 1; else failed := failed || format('T3 purchased events=%s', n); end if;

  -- T4 moly purchase continues the per-type number
  r := create_purchase(jsonb_build_object('kind', 'moly', 'site_id', masma, 'purchase_date', '2026-12-01', 'moly_type_id', mt.id, 'qty', 2));
  if r->'items'->0->>'no' = mt.code || '/' || lpad((moly_before + 1)::text, 4, '0') and r->'items'->1->>'no' = mt.code || '/' || lpad((moly_before + 2)::text, 4, '0')
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text || ' before ' || moly_before); end if;

  -- T5 scrap needs a reason; operator cannot scrap
  begin perform scrap_piece('seed', s.id, ''); failed := failed || 'T5 scrapped without reason';
  exception when others then passed := passed + 1; end;
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  begin perform scrap_piece('seed', s.id, 'cracked'); failed := failed || 'T5b operator scrapped';
  exception when others then passed := passed + 1; end;

  -- T6 supervisor scraps → ledger 'scrapped' with the reason; undo → 'unscrapped'
  perform set_config('request.headers', json_build_object('x-person-session', s_sup)::text, true);
  perform scrap_piece('seed', s.id, 'Cracked at edge');
  perform scrap_piece('seed', s.id, null, true);
  if (select string_agg(event_type || ':' || coalesce(note, ''), ',' order by id) from piece_events where piece_id = s.id)
     = 'purchased:,scrapped:Cracked at edge,unscrapped:' and (select status from seeds where id = s.id) = 'available'
  then passed := passed + 1; else failed := failed || ('T6 ' || (select string_agg(event_type || ':' || coalesce(note,''), ',' order by id) from piece_events where piece_id = s.id)); end if;

  -- T7 scan by barcode returns the piece with its purchase and events
  r := piece_history(s.barcode);
  if r->>'type' = 'seed' and r->'piece'->>'seed_no' = s.seed_no and jsonb_array_length(r->'events') = 3 and r->'piece'->'purchase'->>'party' = 'Pearl Exim'
  then passed := passed + 1; else failed := failed || ('T7 ' || left(coalesce(r::text, 'null'), 300)); end if;

  -- T8 a Kodllin block can be found by number, with its parent/seed links
  r := piece_history((select block_no from blocks where parent_block_id is not null order by block_no limit 1));
  if r->>'type' = 'block' and r->'piece'->'parent'->>'no' is not null and jsonb_array_length(r->'events') >= 1 then passed := passed + 1;
  else failed := failed || ('T8 ' || left(coalesce(r::text, 'null'), 300)); end if;

  -- T9 stock search + summary see the new seeds
  r := stock_search('seed', s.seed_no, 'all');
  if (r->>'total')::int = 1 and (stock_summary()->'seeds_by_band') @> jsonb_build_array(jsonb_build_object('band', '10/10/1.21-2.00')) then passed := passed + 1;
  else failed := failed || ('T9 ' || left(r::text, 200)); end if;
  reset role;

  -- carat filter: from–to range returns only pieces in the range
  if (select coalesce(bool_and((x->>'weight')::numeric between 5 and 6), true) and count(*) > 0
      from jsonb_array_elements(stock_search_filtered_core('block', '', 'all', null, 5, 6, 200, 0)->'rows') x)
  then passed := passed + 1; else failed := failed || 'carat filter'::text; end if;
  -- purchase blocks: numbered <purchase code>/B1.., block barcodes, size band from height, available
  r := create_purchase(jsonb_build_object('kind', 'block', 'site_id', masma, 'purchase_date', current_date,
         'blocks', '[{"weight": 5.12, "length": 9.8, "width": 9.6, "height": 4.4}, {"weight": 4.9, "height": 4.1}]'::jsonb));
  if jsonb_array_length(r->'items') = 2 and (r->'items'->0->>'no') ~ '^B[1-9]\d*$' and (r->'items'->0->>'barcode') = '3' || lpad(substr(r->'items'->0->>'no', 2), 9, '0')
     and (select status from blocks where block_no = r->'items'->1->>'no') = 'available'
     and (select short_code from blocks where block_no = r->'items'->0->>'no') = r->'items'->0->>'no'
     and (select size_band_id from blocks where block_no = r->'items'->0->>'no') = band_for_height(4.4)
     and (select kind from purchases where id = (r->>'purchase_id')::uuid) = 'block'
  then passed := passed + 1; else failed := failed || ('block purchase ' || r::text); end if;
  -- filter panel: length range + carat range
  if (select coalesce(bool_and((x->>'length')::numeric between 9.7 and 9.9 and (x->>'weight')::numeric between 5 and 5.2), false)
      from jsonb_array_elements(stock_search_f_core('block', '', 'available', null, '{"lmin": 9.7, "lmax": 9.9, "wmin": 5, "wmax": 5.2}'::jsonb, 50, 0)->'rows') x)
  then passed := passed + 1; else failed := failed || 'filter panel'::text; end if;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

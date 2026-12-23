-- Cover photos (0155, owner 23-12-2026): plotting while growing, growth side once a cycle ended, the sheet never while another photo exists.
-- Aborts at the end (nothing is kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); mc uuid := (select id from machines where code = 'PE05');
  b uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); d1 uuid := gen_random_uuid(); ch uuid; r jsonb; n int;
  t timestamptz := now() - interval '10 days'; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST covers');
  insert into batches(id, batch_no, site_id, seed_size, holder_size, loaded_at, status, total_pieces) values (b, 'P99901', masma, 10, 80, t, 'growing', 1), (b2, 'P99902', masma, 10, 80, t, 'growing', 1);
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'plot1', 'taken_at', t)), masma, 'batch', b, 'plotting');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) values (c1, b, mc, masma, 1, 'batch', t, t, 'running');
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'shut1', 'taken_at', t + interval '1 day')), masma, 'cycle', c1, 'shutdown');
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'panel1', 'kind', 'condition', 'taken_at', t + interval '2 days')), masma, 'cycle', c1, 'shutdown');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- T1 growing: the plotting photo, not the newer shutdown / control panel photo
  r := piece_thumbs('{}', '{}', '{}', array[b]);
  if r->>b::text = 'plot1' and r#>>array['_covers', b::text, 'kind'] = 'plotting' then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;

  -- T2 the cycle ends as the app saves it: growth side, seed side, sheet (last): the kinds are kept and the growth side is the cover
  update cycles set status = 'completed', end_at = t + interval '3 days' where id = c1;
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'seed1', 'kind', 'result_seed', 'taken_at', t + interval '3 days'),
    jsonb_build_object('id', gen_random_uuid(), 'path', 'grow1', 'kind', 'result_growth', 'taken_at', t + interval '3 days 1 minute'),
    jsonb_build_object('id', gen_random_uuid(), 'path', 'sheet1', 'kind', 'result_sheet', 'taken_at', t + interval '3 days 2 minutes')), masma, 'cycle', c1, 'result');
  r := piece_thumbs('{}', '{}', '{}', array[b]);
  if r->>b::text = 'grow1' and r#>>array['_covers', b::text, 'cycle_no'] = '1' and result_thumbs(array[b])#>>array[b::text, 'path'] = 'grow1' then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 the next cycle runs: the plotting photo of the new cycle again; the result stays on the batch page
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) values (c2, b, mc, masma, 2, 'batch', t + interval '4 days', t, 'running');
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'plot2', 'taken_at', t + interval '4 days')), masma, 'cycle', c2, 'plotting');
  r := piece_thumbs('{}', '{}', '{}', array[b]);
  if r->>b::text = 'plot2' and result_thumbs(array[b])#>>array[b::text, 'path'] = 'grow1' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 cycle 2 ended with photos from before the slots ('result'): the latest cycle, its earliest photo
  update cycles set status = 'completed', end_at = t + interval '6 days' where id = c2;
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'old_sheet', 'taken_at', t + interval '6 days 1 minute'),
    jsonb_build_object('id', gen_random_uuid(), 'path', 'old_choc', 'taken_at', t + interval '6 days')), masma, 'cycle', c2, 'result');
  r := piece_thumbs('{}', '{}', '{}', array[b]);
  if r->>b::text = 'old_choc' and result_thumbs(array[b])#>>array[b::text, 'path'] = 'old_choc' then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;

  -- T5 the chocolate of cycle 1: its growth side, not the sheet
  insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, status) values ('CH_TEST_COVER', 'CH-TEST-COVER', masma, b, c1, 'available') returning id into ch;
  r := piece_thumbs('{}', '{}', array[ch], '{}');
  if r->>ch::text = 'grow1' and not r ? '_covers' then passed := passed + 1; else failed := failed || ('T5 ' || r::text); end if;

  -- T6 only a sheet: shown rather than nothing; a plotting photo beats it, and so does a seed side
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) values (d1, b2, mc, masma, 1, 'batch', t, t, 'completed');
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'only_sheet', 'kind', 'result_sheet', 'taken_at', t + interval '5 days')), masma, 'cycle', d1, 'result');
  n := (piece_thumbs('{}', '{}', '{}', array[b2])->>b2::text = 'only_sheet')::int;
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'plot_b2', 'taken_at', t)), masma, 'batch', b2, 'plotting');
  n := n + (piece_thumbs('{}', '{}', '{}', array[b2])->>b2::text = 'plot_b2')::int;
  perform floor_add_photos(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'seed_b2', 'kind', 'result_seed', 'taken_at', t)), masma, 'cycle', d1, 'result');
  n := n + (piece_thumbs('{}', '{}', '{}', array[b2])->>b2::text = 'seed_b2')::int;
  if n = 3 then passed := passed + 1; else failed := failed || ('T6 ' || n); end if;

  -- T7 nothing asked, or a batch without photos: an empty answer as before
  if piece_thumbs('{}', '{}', '{}', '{}') = '{}'::jsonb and piece_thumbs('{}', '{}', '{}', array[gen_random_uuid()]) = '{}'::jsonb then passed := passed + 1; else failed := failed || 'T7'::text; end if;

  -- T8 a device of no site sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if piece_thumbs('{}', '{}', '{}', array[b]) = '{}'::jsonb and result_thumbs(array[b]) = '{}'::jsonb then passed := passed + 1; else failed := failed || 'T8'::text; end if;

  raise exception 'TESTS % passed, % failed %', passed, coalesce(array_length(failed, 1), 0), failed;
end $$;

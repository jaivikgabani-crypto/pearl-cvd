-- Block cropper (0161, owner 24-12-2026): who may save block photos, on which pieces, all or nothing. Aborts at the end (nothing is kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); other uuid := (select id from sites where code <> 'MASMA' limit 1);
  u uuid := gen_random_uuid(); dev uuid; opr uuid; las uuid; s_op uuid := gen_random_uuid(); s_la uuid := gen_random_uuid();
  b uuid := gen_random_uuid(); bx uuid := gen_random_uuid(); s1 uuid := gen_random_uuid(); k1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
  t timestamptz := now() - interval '3 days'; good jsonb; n int; msg text; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST crops') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Crop Op', 'operator', masma) returning id into opr;
  insert into people(name, role, home_site_id) values ('TEST Crop none', 'operator', masma) returning id into las;
  insert into person_permissions(person_id, code, allowed) values (las, 'floor.load_batch', false), (las, 'stock.purchase', false);
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, opr, dev, now() - interval '1 hour', now() + interval '1 hour'), (s_la, las, dev, now() - interval '1 hour', now() + interval '1 hour');
  insert into seeds(id, seed_no, site_id) values (s1, 'STEST01', masma), (s2, 'STEST02', masma); insert into blocks(id, block_no, site_id) values (k1, 'BTEST01', masma);
  insert into batches(id, batch_no, site_id, seed_size, holder_size, loaded_at, status, total_pieces) values (b, 'P99911', masma, 10, 80, t, 'growing', 2), (bx, 'P99912', other, 10, 80, t, 'growing', 1);
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, block_id) values (b, 1, 1, 1, 'seed', s1, null), (b, 2, 1, 2, 'block', null, k1);
  good := jsonb_build_array(jsonb_build_object('type', 'seed', 'id', s1, 'photo', jsonb_build_object('id', p1, 'path', 'crop1', 'taken_at', t)),
    jsonb_build_object('type', 'block', 'id', k1, 'photo', jsonb_build_object('id', p2, 'path', 'crop2', 'taken_at', t)));
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- T1 a person without either right is refused
  perform set_config('request.headers', json_build_object('x-person-session', s_la)::text, true);
  begin perform batch_crop_photos(b, good); msg := 'saved'; exception when others then msg := sqlerrm; end;
  if msg like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T1 ' || msg); end if;

  -- T2 an operator saves both pieces: kind piece, the time of the source photo, the batch's site
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  if not can('stock.purchase') and can('floor.load_batch') then passed := passed + 1; else failed := failed || 'T2 rights of an operator'::text; end if;
  n := batch_crop_photos(b, good);
  if n = 2 and (select count(*) from photos where id in (p1, p2) and kind = 'piece' and taken_at = t and site_id = masma) = 2 then passed := passed + 1; else failed := failed || ('T3 ' || n); end if;

  -- T4 sent again after a dropped connection: no second photo
  perform batch_crop_photos(b, good);
  if (select count(*) from photos where entity_id in (s1, k1)) = 2 then passed := passed + 1; else failed := failed || 'T4 twice'::text; end if;

  -- T5 the crop is the piece's cover
  if piece_thumbs(array[s1], array[k1], '{}', '{}') @> jsonb_build_object(s1::text, 'crop1', k1::text, 'crop2') then passed := passed + 1; else failed := failed || 'T5 cover'::text; end if;

  -- T6 one piece of another batch among them: nothing is saved
  begin perform batch_crop_photos(b, jsonb_build_array(jsonb_build_object('type', 'seed', 'id', s1, 'photo', jsonb_build_object('id', gen_random_uuid(), 'path', 'x1')), jsonb_build_object('type', 'seed', 'id', s2, 'photo', jsonb_build_object('id', gen_random_uuid(), 'path', 'x2')))); msg := 'saved';
  exception when others then msg := sqlerrm; end;
  if msg like 'NOT_IN_BATCH%' and not exists (select 1 from photos where storage_path in ('x1', 'x2')) then passed := passed + 1; else failed := failed || ('T6 ' || msg); end if;

  -- T7 a batch of a site this phone does not see
  begin perform batch_crop_photos(bx, good); msg := 'saved'; exception when others then msg := sqlerrm; end;
  if msg like 'NOT_FOUND%' then passed := passed + 1; else failed := failed || ('T7 ' || msg); end if;

  -- T8 a wrong type, an empty list
  begin perform batch_crop_photos(b, jsonb_build_array(jsonb_build_object('type', 'batch', 'id', b, 'photo', '{}'::jsonb))); msg := 'saved'; exception when others then msg := sqlerrm; end;
  if msg like 'BAD_TYPE%' then passed := passed + 1; else failed := failed || ('T8 ' || msg); end if;
  begin perform batch_crop_photos(b, '[]'); msg := 'saved'; exception when others then msg := sqlerrm; end;
  if msg like 'NO_PHOTOS%' then passed := passed + 1; else failed := failed || ('T9 ' || msg); end if;

  -- T10 not open to visitors
  if not has_function_privilege('anon', 'batch_crop_photos(uuid, jsonb)', 'execute') and has_function_privilege('authenticated', 'batch_crop_photos(uuid, jsonb)', 'execute') then passed := passed + 1; else failed := failed || 'T10'::text; end if;

  raise exception 'TESTS % passed, % failed %', passed, coalesce(array_length(failed, 1), 0), failed;
end $$;

-- 0156: the owner's private master packets. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.who(s uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', s)::text, true) $$;
-- the error text of a statement, or null when it worked
create or replace function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return null; exception when others then return sqlerrm; end $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; x uuid; i int; passed int := 0; failed text[] := '{}';
  roles text[] := array['admin','operator','laser','polish','supervisor','viewer']; rl text; s uuid; ss uuid[] := '{}'; own uuid; own2 uuid; s_own uuid := gen_random_uuid(); s_own2 uuid := gen_random_uuid();
  k uuid[] := '{}'; bat uuid := gen_random_uuid(); p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); g jsonb; e text; calls text[]; q text; tbl text; ev int; w numeric[] := array[182.3515, 182.3515, 182.3515, 10.0001, null, 5];
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST packets phone') returning id into dev;
  foreach rl in array roles loop
    s := gen_random_uuid(); insert into people(name, role, home_site_id) values ('TEST ' || rl, rl::app_role, masma) returning id into x;
    insert into person_sessions(id, person_id, device_id, expires_at) values (s, x, dev, now() + interval '1 hour'); ss := ss || s;
  end loop;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner 1', 'admin', masma, true) returning id into own;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner 2', 'admin', masma, true) returning id into own2;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_own, own, dev, now() + interval '1 hour'), (s_own2, own2, dev, now() + interval '1 hour');
  insert into batches(id, batch_no, site_id, loaded_at) values (bat, 'TEST-FB-1', masma, now());
  for i in 1..6 loop
    insert into blocks(block_no, site_id, weight, status) values ('TEST/FB/' || i, masma, w[i], case when i = 6 then 'available' else 'finished' end) returning id into x; k := k || x;
    if i <= 3 then insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id) values (bat, i, 1, i, 'block', x); end if;
  end loop;
  ev := (select count(*) from piece_events where event_type <> 'measured');   -- 'measured' = this test's own weight corrections
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 every other role, and nobody signed in, is refused by every function
  calls := array['select owner_packet_list()', 'select owner_packet_stock()', format('select owner_packet_get(%L)', p1), format('select owner_packet_save(%L)', jsonb_build_object('id', p1)),
    format('select owner_packet_add(%L, %L)', p1, k[1:1]), format('select owner_packet_remove(%L, %L)', p1, k[1:1]), format('select owner_packet_refresh(%L)', p1), format('select owner_packet_status(%L, ''closed'')', p1)];
  e := '';
  foreach s in array ss || gen_random_uuid() loop perform pg_temp.who(s); foreach q in array calls loop if pg_temp.err(q) is distinct from 'NOT_ALLOWED' then e := e || q || ' '; end if; end loop; end loop;
  if e = '' then passed := passed + 1; else failed := failed || ('T1 ' || e); end if;

  -- T2 the owner makes a packet; the same id again makes no second one; the other owner sees it
  perform pg_temp.who(s_own); perform owner_packet_save(jsonb_build_object('id', p1)); perform owner_packet_save(jsonb_build_object('id', p1)); perform owner_packet_save(jsonb_build_object('id', p2, 'title', 'SECOND'));
  perform pg_temp.who(s_own2); g := owner_packet_list();
  if (select count(*) from jsonb_array_elements(g) y where y->>'id' in (p1::text, p2::text)) = 2 and owner_packet_get(p1)->>'title' = 'FINAL BLOCKS' and owner_packet_get(p1)->>'packet_no' ~ '^MP/\d{4}$'
    and owner_packet_get(p1)->>'packet_no' <> owner_packet_get(p2)->>'packet_no' then passed := passed + 1; else failed := failed || ('T2 ' || g::text); end if;

  -- T3 even an owner cannot read or write the tables directly, nor call the helpers
  e := ''; foreach tbl in array array['master_packets', 'master_packet_items', 'master_packet_history'] loop
    if coalesce(pg_temp.err('select * from ' || tbl), '') not like 'permission denied%' or coalesce(pg_temp.err('delete from ' || tbl), '') not like 'permission denied%' then e := e || tbl || ' '; end if; end loop;
  if coalesce(pg_temp.err('select packet_owner()'), '') not like 'permission denied%' or coalesce(pg_temp.err(format('select packet_blocks_now(%L)', k)), '') not like 'permission denied%' then e := e || 'helpers'; end if;
  if e = '' then passed := passed + 1; else failed := failed || ('T3 ' || e); end if;

  -- T4 picker: finished blocks only, with their batch; not the available one
  g := owner_packet_stock();
  if (select count(*) from jsonb_array_elements(g) y where (y->>'block_id')::uuid = any (k)) = 5 and (select y->>'batch_no' from jsonb_array_elements(g) y where y->>'block_id' = k[1]::text) = 'TEST-FB-1'
    then passed := passed + 1; else failed := failed || 'T4 stock'::text; end if;

  -- T5 add, exact total: 3 × 182.3515 = 547.0545 → 547.055 once (each rounded first would give 547.056); adding again adds nothing
  perform owner_packet_add(p1, k[1:3]); perform owner_packet_add(p1, k[1:3]); g := owner_packet_get(p1);
  if g->>'pcs' = '3' and g->>'carats' = '547.055' and g->'items'->0->>'batch_no' = 'TEST-FB-1' then passed := passed + 1; else failed := failed || ('T5 ' || (g - 'history')::text); end if;

  -- T6 a block in one packet cannot go in another (all or nothing), it leaves the picker; a block that is not finished is refused
  e := pg_temp.err(format('select owner_packet_add(%L, %L)', p2, array[k[4], k[1]]));
  if e like 'BLOCK_IN_PACKET TEST/FB/1 (MP/%' and owner_packet_get(p2)->>'pcs' = '0' and pg_temp.err(format('select owner_packet_add(%L, %L)', p2, k[6:6])) = 'BLOCK_NOT_FINISHED'
    and not exists (select 1 from jsonb_array_elements(owner_packet_stock()) y where y->>'block_id' = k[1]::text) then passed := passed + 1; else failed := failed || ('T6 ' || coalesce(e, 'null')); end if;

  -- T7 empty or without a weight: cannot be closed
  e := coalesce(pg_temp.err(format('select owner_packet_status(%L, ''closed'')', p2)), 'ok'); perform owner_packet_add(p2, k[5:5]);
  if e = 'PACKET_EMPTY' and owner_packet_get(p2)->'items'->0->>'flag' = 'no_weight' and pg_temp.err(format('select owner_packet_status(%L, ''closed'')', p2)) = 'WEIGHT_MISSING' then passed := passed + 1; else failed := failed || ('T7 ' || e); end if;

  -- T8 a weight corrected later: flagged, closing refused, "update" takes it
  reset role; update blocks set weight = 182.0000 where id = k[2]; set local role authenticated;
  g := owner_packet_get(p1); e := pg_temp.err(format('select owner_packet_status(%L, ''closed'')', p1));
  perform owner_packet_refresh(p1);
  if g->>'carats' = '547.055' and g->'items'->1->>'flag' = 'changed' and e = 'WEIGHT_CHANGED' and owner_packet_get(p1)->>'carats' = '546.703' then passed := passed + 1; else failed := failed || ('T8 ' || coalesce(e, 'null') || (g - 'history')::text); end if;

  -- T9 closed: frozen (no add, remove, title); a later weight change does not move it; buyer may still be written
  perform owner_packet_status(p1, 'closed'); e := pg_temp.err(format('select owner_packet_save(%L)', jsonb_build_object('id', p1, 'buyer', 'A Buyer'))); reset role; update blocks set weight = 1 where id = k[2]; set local role authenticated;
  if pg_temp.err(format('select owner_packet_add(%L, %L)', p1, k[4:4])) = 'PACKET_NOT_OPEN' and pg_temp.err(format('select owner_packet_remove(%L, %L)', p1, k[1:1])) = 'PACKET_NOT_OPEN'
    and pg_temp.err(format('select owner_packet_refresh(%L)', p1)) = 'PACKET_NOT_OPEN' and pg_temp.err(format('select owner_packet_save(%L)', jsonb_build_object('id', p1, 'title', 'X'))) = 'PACKET_NOT_OPEN'
    and e is null and owner_packet_get(p1)->>'carats' = '546.703' and owner_packet_get(p1)->>'buyer' = 'A Buyer'
    then passed := passed + 1; else failed := failed || 'T9 frozen'::text; end if;

  -- T10 sold: reopening needs a reason; open cannot jump to sold
  perform owner_packet_status(p1, 'sold'); e := pg_temp.err(format('select owner_packet_status(%L, ''open'')', p1));
  if e = 'REASON_REQUIRED' and pg_temp.err(format('select owner_packet_status(%L, ''sold'')', p2)) = 'BAD_PACKET_STEP' then passed := passed + 1; else failed := failed || ('T10 ' || coalesce(e, 'null')); end if;

  -- T11 sold leaves no trace for staff: block status, piece events, audit log all unchanged by the packets
  reset role;
  if (select count(*) from blocks where id = any (k[1:3]) and status = 'finished') = 3 and (select count(*) from piece_events where event_type <> 'measured') = ev
    and not exists (select 1 from audit_log where table_name like 'master_packet%') then passed := passed + 1; else failed := failed || 'T11 trace'::text; end if;
  set local role authenticated;

  -- T12 reopen with a reason, remove a block: it is free again; the private history has every step and who
  perform owner_packet_status(p1, 'open', 'buyer returned it'); perform owner_packet_remove(p1, k[1:1]); g := owner_packet_get(p1);
  if g->>'pcs' = '2' and g->>'sold_at' is null and (select array_agg(h->>'action' order by (h->>'id')::bigint) from jsonb_array_elements(g->'history') h) = array['created','added','weights','closed','edited','sold','reopened','removed']
    and g->'history'->1->'detail'->>'reason' = 'buyer returned it' and g->'history'->0->>'by' = 'TEST Owner 2' and pg_temp.err(format('select owner_packet_add(%L, %L)', p2, k[1:1])) is null
    then passed := passed + 1; else failed := failed || ('T12 ' || (g->'history')::text); end if;

  -- T13 an 'issued' block (OI slip) stays a finished block; a scrapped one is flagged and blocks closing
  reset role; update blocks set status = 'issued' where id = k[2]; update blocks set status = 'scrapped' where id = k[3]; set local role authenticated;
  perform owner_packet_refresh(p1); g := owner_packet_get(p1);
  if g->'items'->0->>'flag' is null and g->'items'->1->>'flag' = 'gone' and pg_temp.err(format('select owner_packet_status(%L, ''closed'')', p1)) = 'BLOCK_NOT_FINISHED' then passed := passed + 1; else failed := failed || ('T13 ' || (g->'items')::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

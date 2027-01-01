-- 0204: two-stage Hold handover and Deenanath audit. 7 held pieces: proposed 4 OK + 3 REJECT, verified 5 OK + 2 REJECT.
-- Who may do which stage, the lock while a lot is with Deenanath, the packets and their Vault boxes, stage 1 kept, sent twice.
-- Aborts at the end (nothing kept).
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; p_op2 uuid; party uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_op2 uuid := gen_random_uuid();
  bx3 uuid; bx4 uuid; bx5 uuid; l jsonb; j uuid; cells uuid[] := '{}'; pcs uuid[] := '{}'; c uuid[]; pz uuid[];
  h1 uuid := gen_random_uuid(); h2 uuid := gen_random_uuid(); h3 uuid := gen_random_uuid(); h4 uuid; okp uuid := gen_random_uuid(); rjp uuid := gen_random_uuid(); r jsonb; r2 jsonb; s1 jsonb; a jsonb; i int; txt text; n int; n2 int; no text;
  passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST process flow') returning id into dev;
  update people set active = false where role = 'admin' and not coalesce(is_owner, false);   -- only TEST Admin is the Lab Office here
  insert into people(name, role, home_site_id) values ('TEST Day', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into people(name, role, home_site_id) values ('TEST Lab 2', 'operator', masma) returning id into p_op2;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op), (s_op2, p_op2)) y(s, p);
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill, box_role) values ('BOX-3', 'Rejection', masma, 'any', false, 'reject'), ('BOX-4', 'OK', masma, 'any', false, 'ok'), ('BOX-5', 'Loading', masma, 'any', false, 'loading') on conflict (box_no) do nothing;
  bx3 := vault_box(masma, 'reject'); bx4 := vault_box(masma, 'ok'); bx5 := vault_box(masma, 'loading');
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);

  create or replace function pg_temp.send(s uuid, kd text, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now() - ago, 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/' || gen_random_uuid() || '.jpg')) $f$;
  -- a batch of 4 seeds grown once: one chocolate, or separate pieces ("res" = pieces)
  create or replace function pg_temp.lot(s uuid, m_code text, tag int, res text, at_ interval default '0') returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/W/' || tag || '/' || g, '19998' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 4) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 4) g)), '298 hours'); o := o || e;
    if res = 'loaded' then return jsonb_build_object('batch', bat, 'seeds', to_jsonb(sd), 'log', o); end if;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2},{"cell_no":4,"final":3.2}]'::jsonb, 'is_final', false, 'photos', pg_temp.photo())
      || case when res = 'pieces' then '{"result":"pieces","pieces_weight":80}'::jsonb else '{"chocolate":{"weight":100,"length":70,"width":70,"height":3.1}}'::jsonb end, at_); o := o || e;
    return jsonb_build_object('batch', bat, 'cycle', cyc, 'choc', (select output_chocolate_id from cycles where id = cyc), 'seeds', to_jsonb(sd), 'log', o);
  end $f$;
  create or replace function pg_temp.at(p uuid) returns uuid language sql as $f$ select coalesce((select box_id from blocks where id = p), (select box_id from seeds where id = p)) $f$;
  create or replace function pg_temp.wait(s uuid) returns jsonb language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); return box_waiting(); end $f$;
  -- four grown batches of 4 pieces, three of each held by the Shift Incharge with a first OK / REJECT
  for i in 1..4 loop
    l := pg_temp.lot(s_sup, (array['PE07', 'PE08', 'PE09', 'PE10'])[i], i, 'pieces'); j := (l->>'batch')::uuid;
    select array_agg(id order by cell_no), array_agg(coalesce(block_id, seed_id) order by cell_no) into c, pz from batch_cells where batch_id = j;
    for n in 1..3 loop
      r := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', j, 'cell_id', c[n], 'reason', case when (cardinality(cells) + n) % 2 = 0 then 'REJECT · crack' else 'OK · thin' end), '2 hours');   -- held before it is verified
      if r->>'status' <> 'applied' then raise exception 'hold: %', r; end if;
    end loop;
    cells := cells || c[1:3]; pcs := pcs || pz[1:3];
  end loop;
  create or replace function pg_temp.split(c uuid[], oks int) returns jsonb language sql as $f$
    select jsonb_agg(jsonb_build_object('cell_id', x.id, 'tag', case when x.o <= oks then 'OK' else 'REJECT' end) order by x.o) from unnest(c) with ordinality x(id, o) $f$;

  -- A1 stage 1: an operator hands over 7, proposing 4 OK + 3 REJECT; the pieces' own decisions are not changed
  select string_agg(coalesce(hold_decision, '-'), ',' order by id) into txt from batch_cells where id = any(cells[1:7]);
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h1, 'ct', 14.2, 'note', 'tray 2', 'pieces', pg_temp.split(cells[1:7], 4)), '1 hour');
  if r->>'status' = 'applied' and (select status = 'pending' and proposed_by = p_op and proposed_ct = 14.2 from hold_handovers where id = h1)
     and (select count(*) filter (where proposed = 'OK') = 4 and count(*) filter (where proposed = 'REJECT') = 3 from hold_handover_pieces where handover_id = h1)
     and txt = (select string_agg(coalesce(hold_decision, '-'), ',' order by id) from batch_cells where id = any(cells[1:7])) then passed := passed + 1; else failed := failed || ('A1 ' || r::text); end if;
  select to_jsonb(h) - array['status', 'verified_by', 'verified_at', 'ok_ct', 'reject_ct', 'verify_note', 'packets'] into s1 from hold_handovers h where id = h1;
  -- A2 sent twice: one record
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h1, 'ct', 14.2, 'pieces', pg_temp.split(cells[1:7], 4)));
  if r->>'status' = 'applied' and (select count(*) from hold_handover_pieces where handover_id = h1) = 7 then passed := passed + 1; else failed := failed || ('A2 ' || r::text); end if;
  -- A3 the same piece cannot be in two handovers
  r := pg_temp.send(s_op2, 'hold.handover', jsonb_build_object('handover_id', gen_random_uuid(), 'ct', 2, 'pieces', pg_temp.split(cells[7:8], 1)));
  if r->>'error' like 'ALREADY_HANDED_OVER%' then passed := passed + 1; else failed := failed || ('A3 ' || r::text); end if;
  -- A4 a role without the right to start a cycle cannot hand over; a total weight is compulsory
  r := pg_temp.send(s_pol, 'hold.handover', jsonb_build_object('handover_id', gen_random_uuid(), 'ct', 2, 'pieces', pg_temp.split(cells[8:8], 1)));
  r2 := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', gen_random_uuid(), 'pieces', pg_temp.split(cells[8:8], 1)));
  if r->>'status' <> 'applied' and r2->>'error' like 'WEIGHT_REQUIRED%' then passed := passed + 1; else failed := failed || ('A4 ' || r::text || r2::text); end if;
  -- A5 stage 2 is not for the floor: operator, Shift Incharge, and an operator carrying an Admin's "signed_by"
  -- 0211: every piece carries a height; the server keeps it for the OK ones only
  a := jsonb_build_object('handover_id', h1, 'pieces', (select jsonb_agg(e || '{"height":2.35}') from jsonb_array_elements(pg_temp.split(cells[1:7], 5)) e), 'ok_ct', 10.1, 'reject_ct', 4, 'ok_packet_id', okp, 'reject_packet_id', rjp);
  r := pg_temp.send(s_op, 'hold.audit', a); r2 := pg_temp.send(s_sup, 'hold.audit', a);
  txt := r->>'error' || ' / ' || (r2->>'error');
  r := pg_temp.send(s_op, 'hold.audit', a || jsonb_build_object('signed_by', p_adm));
  if txt like 'ADMIN_ONLY%/ ADMIN_ONLY%' and r->>'status' <> 'applied' and (select status = 'pending' from hold_handovers where id = h1) then passed := passed + 1; else failed := failed || ('A5 ' || txt || r::text); end if;
  -- A6 while with Deenanath: not released, not decided, not boxed, and not on "To put in box"
  r := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', cells[1]));
  r2 := pg_temp.send(s_adm, 'hold.decide', jsonb_build_object('cell_ids', jsonb_build_array(cells[1]), 'decision', 'REJECT'));
  txt := coalesce(r->>'error', 'released') || ' / ' || coalesce(r2->>'error', 'decided');
  r := pg_temp.send(s_adm, 'box.place', jsonb_build_object('lots', jsonb_build_array(jsonb_build_object('type', 'block', 'id', pcs[1])), 'box_id', bx4, 'signed_by', p_adm));
  if txt like 'WITH_DEENANATH%/ WITH_DEENANATH%' and r->>'status' <> 'applied' and pg_temp.at(pcs[1]) is null
     and not exists (select 1 from jsonb_array_elements(pg_temp.wait(s_adm)->'lots') e where e::text like '%' || cells[1] || '%') then passed := passed + 1; else failed := failed || ('A6 ' || txt || r::text); end if;
  -- A7 every piece needs a verdict, and each group its weight
  r := pg_temp.send(s_adm, 'hold.audit', a || jsonb_build_object('pieces', pg_temp.split(cells[1:6], 5)));
  r2 := pg_temp.send(s_adm, 'hold.audit', a - 'reject_ct');
  if r->>'error' like 'PIECES_DO_NOT_MATCH%' and r2->>'error' like 'WEIGHT_REQUIRED%' and not exists (select 1 from storage_boxes where id in (okp, rjp)) then passed := passed + 1; else failed := failed || ('A7 ' || r::text || r2::text); end if;

  -- H3 a height that cannot be right is refused and nothing is made
  r := pg_temp.send(s_adm, 'hold.audit', a || jsonb_build_object('pieces', (select jsonb_agg(e || '{"height":500}') from jsonb_array_elements(pg_temp.split(cells[1:7], 5)) e)));
  if r->>'error' like 'BAD_HEIGHT%' and not exists (select 1 from storage_boxes where id in (okp, rjp)) and (select status = 'pending' from hold_handovers where id = h1) then passed := passed + 1; else failed := failed || ('H3 ' || r::text); end if;

  -- V1 stage 2: the Admin verifies 5 OK + 2 REJECT; two packets, OK in BOX-4, REJECT in BOX-3, no piece left out
  r := pg_temp.send(s_adm, 'hold.audit', a);
  if r->>'status' = 'applied' and (select box_role from storage_boxes where id = (select in_box_id from storage_boxes where id = okp)) = 'ok'
     and (select box_role from storage_boxes where id = (select in_box_id from storage_boxes where id = rjp)) = 'reject'
     and (select count(*) from blocks where box_id = okp) = 5 and (select count(*) from blocks where box_id = rjp) = 2
     and (select name like 'OK · %(5 pcs)' from storage_boxes where id = okp) and (select name like 'REJECT · %(2 pcs)' from storage_boxes where id = rjp) then passed := passed + 1; else failed := failed || ('V1 ' || r::text); end if;
  -- H4 the verified height is the OK pieces' own now (stock, the held cell, the record); a rejected piece keeps its own
  if (select count(*) from blocks where id = any(pcs[1:5]) and height = 2.35) = 5 and not exists (select 1 from blocks where id = any(pcs[6:7]) and height = 2.35)
     and cell_latest_height(cells[1]) = 2.35 and (select count(*) filter (where final_height = 2.35) = 5 and count(*) filter (where final_height is null) = 2 and count(*) filter (where height = 2.35) = 0 from hold_handover_pieces where handover_id = h1)
    then passed := passed + 1; else failed := failed || ('H4 ' || (select jsonb_agg(to_jsonb(x))::text from hold_handover_pieces x where handover_id = h1)); end if;
  -- V2 stage 1 is as it was; stage 2 is beside it, with the one change
  if s1 = (select to_jsonb(h) - array['status', 'verified_by', 'verified_at', 'ok_ct', 'reject_ct', 'verify_note', 'packets'] from hold_handovers h where id = h1)
     and (select status = 'verified' and verified_by = p_adm and ok_ct = 10.1 and reject_ct = 4 from hold_handovers where id = h1)
     and (select count(*) filter (where proposed = 'OK') = 4 and count(*) filter (where final = 'OK') = 5 and count(*) filter (where final = 'REJECT') = 2 and count(*) filter (where final <> proposed) = 1 from hold_handover_pieces where handover_id = h1)
     and (select count(*) from batch_cells where id = any(cells[1:5]) and hold_decision = 'OK') = 5 and (select count(*) from batch_cells where id = any(cells[6:7]) and hold_decision = 'REJECT') = 2
     and exists (select 1 from piece_events where piece_id = pcs[5] and event_type = 'hold_verified' and note like '%REJECT → OK%') then passed := passed + 1; else failed := failed || ('V2 ' || (select to_jsonb(h)::text from hold_handovers h where id = h1)); end if;
  -- V3 the weights add up: one reading per packet
  if round((select ct from pieces_ct(pcs[1:5])), 3) = 10.1 and round((select ct from pieces_ct(pcs[6:7])), 3) = 4 then passed := passed + 1; else failed := failed || ('V3 ' || (select ct from pieces_ct(pcs[1:5]))::text); end if;
  -- V4 the green tick names both new packets
  select string_agg(box_no, ',') into txt from storage_boxes where id in (okp, rjp);
  if (r->'result'->'created')::text like '%' || (select box_no from storage_boxes where id = okp) || '%' and (r->'result'->'created')::text like '%' || (select box_no from storage_boxes where id = rjp) || '%' then passed := passed + 1; else failed := failed || ('V4 ' || txt || ' ' || r::text); end if;
  -- V5 verified twice (a second phone, new ids): the same answer, nothing new
  select count(*) into n from storage_boxes; select count(*) into n2 from weighed_lots;
  r := pg_temp.send(s_adm, 'hold.audit', a || jsonb_build_object('ok_packet_id', gen_random_uuid(), 'reject_packet_id', gen_random_uuid(), 'ok_ct', 99));
  if r->>'status' = 'applied' and (select count(*) from storage_boxes) = n and (select count(*) from weighed_lots) = n2 and (select ok_ct = 10.1 from hold_handovers where id = h1) then passed := passed + 1; else failed := failed || ('V5 ' || r::text); end if;
  -- V6 the record is never written over, not even by hand
  txt := '';
  begin update hold_handover_pieces set proposed = 'OK' where handover_id = h1; txt := txt || 'proposed '; exception when others then null; end;
  begin update hold_handovers set proposed_ct = 1 where id = h1; txt := txt || 'ct '; exception when others then null; end;
  begin delete from hold_handovers where id = h1; txt := txt || 'delete'; exception when others then null; end;
  if txt = '' then passed := passed + 1; else failed := failed || ('V6 ' || txt); end if;
  -- V7 verified pieces are not handed over again; taking it back is refused; later the Admin may still correct one on /hold
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', gen_random_uuid(), 'ct', 2, 'pieces', pg_temp.split(cells[1:1], 1)));
  r2 := pg_temp.send(s_adm, 'hold.handover_cancel', jsonb_build_object('handover_id', h1, 'reason', 'x'));
  txt := coalesce(r->>'error', '') || ' / ' || coalesce(r2->>'error', '');
  r := pg_temp.send(s_adm, 'hold.decide', jsonb_build_object('cell_ids', jsonb_build_array(cells[1]), 'decision', 'OK'));
  if txt like 'ALREADY_VERIFIED%/ ALREADY_VERIFIED%' and r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('V7 ' || txt || r::text); end if;

  -- V8 back into its batch and held again: it is a new round, handed over again
  r := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', cells[2], 'to', 'batch'));
  r2 := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', (select batch_id from batch_cells where id = cells[2]), 'cell_id', cells[2], 'reason', 'OK · again'));
  txt := coalesce(r->>'error', '') || coalesce(r2->>'error', '');
  h4 := gen_random_uuid();
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h4, 'ct', 2, 'pieces', pg_temp.split(cells[2:2], 1)));
  r2 := pg_temp.send(s_op, 'hold.handover_cancel', jsonb_build_object('handover_id', h4, 'reason', 'test'));
  if txt = '' and r->>'status' = 'applied' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('V8 ' || txt || r::text || r2::text); end if;

  -- C1 taken back before stage 2: only the operator who handed over (or a Shift Incharge / Admin), with a reason; nothing about the pieces changed
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h2, 'ct', 4, 'pieces', pg_temp.split(cells[8:9], 1)));
  if r->>'status' <> 'applied' then raise exception 'h2: %', r; end if;
  r := pg_temp.send(s_op2, 'hold.handover_cancel', jsonb_build_object('handover_id', h2, 'reason', 'mine'));
  r2 := pg_temp.send(s_op, 'hold.handover_cancel', jsonb_build_object('handover_id', h2));
  txt := coalesce(r->>'error', '') || ' / ' || coalesce(r2->>'error', '');
  r := pg_temp.send(s_op, 'hold.handover_cancel', jsonb_build_object('handover_id', h2, 'reason', 'wrong tray'));
  r2 := pg_temp.send(s_adm, 'hold.audit', jsonb_build_object('handover_id', h2, 'pieces', pg_temp.split(cells[8:9], 1), 'ok_ct', 2, 'reject_ct', 2));
  if txt like 'NOT_ALLOWED%/ REASON_REQUIRED%' and r->>'status' = 'applied' and r2->>'error' like 'HANDOVER_CANCELLED%'
     and (select status = 'cancelled' and cancel_reason = 'wrong tray' from hold_handovers where id = h2) and not hold_pending(pcs[8]) then passed := passed + 1; else failed := failed || ('C1 ' || txt || r::text || r2::text); end if;
  -- B1 the Owner verifies, OK to the Loading Box; all OK, so one packet and no reject weight
  r := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h3, 'ct', 4, 'pieces', pg_temp.split(cells[8:9], 2)));
  okp := gen_random_uuid();
  r := pg_temp.send(s_own, 'hold.audit', jsonb_build_object('handover_id', h3, 'pieces', pg_temp.split(cells[8:9], 2), 'ok_ct', 3.9, 'ok_box', 'loading', 'ok_packet_id', okp));
  if r->>'status' = 'applied' and (select in_box_id = bx5 from storage_boxes where id = okp) and (select jsonb_array_length(packets) = 1 and reject_ct is null from hold_handovers where id = h3)
     and (select name like 'OK · % C1 (2 pcs)' from storage_boxes where id = okp) then passed := passed + 1; else failed := failed || ('B1 ' || r::text); end if;
  -- B2 pieces that are one whole packet already keep that packet (and its number); it moves to the box of the verdict
  pz := array[pcs[10], pcs[11]]; rjp := gen_random_uuid();
  r := pg_temp.send(s_adm, 'box.create', jsonb_build_object('box_id', rjp, 'purpose', 'packet', 'site_id', masma, 'name', 'OK · tray', 'block_ids', to_jsonb(pz), 'signed_by', p_adm));
  select box_no into no from storage_boxes where id = rjp;
  h2 := gen_random_uuid();
  r2 := pg_temp.send(s_op, 'hold.handover', jsonb_build_object('handover_id', h2, 'ct', 4, 'pieces', pg_temp.split(cells[10:11], 2)));
  r2 := pg_temp.send(s_adm, 'hold.audit', jsonb_build_object('handover_id', h2, 'pieces', pg_temp.split(cells[10:11], 0), 'reject_ct', 4.1));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and pg_temp.at(pz[1]) = rjp and (select box_no = no and in_box_id = bx3 and name like 'REJECT · %' from storage_boxes where id = rjp) then passed := passed + 1; else failed := failed || ('B2 ' || r::text || r2::text); end if;
  -- H1 kept with stage 1: the cycle a piece was held AFTER (these grew one cycle, so C1, never the next one), its run, machine, height and reason
  if (select count(*) from hold_handover_pieces where handover_id = h1 and (ran->>'cycle')::int = 1 and ran->>'machine' in ('PE07', 'PE08', 'PE09') and height > 0 and proposed_why in ('thin', 'crack')) = 7
    then passed := passed + 1; else failed := failed || ('H1 ' || (select jsonb_agg(to_jsonb(x))::text from hold_handover_pieces x where handover_id = h1)); end if;
  -- H2 a packet's label reads the same from the pieces in it
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  a := hold_packet_tags((select (packets->0->>'box_id')::uuid from hold_handovers where id = h1));
  if jsonb_array_length(a) = 5 and (a->0->'ran'->>'cycle')::int = 1 and a->0->>'why' in ('thin', 'crack') then passed := passed + 1; else failed := failed || ('H2 ' || coalesce(a::text, 'null')); end if;
  -- R1 the tables are closed to the app; only hold_custody() reads them
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  if not has_table_privilege('authenticated', 'hold_handovers', 'select') and not has_table_privilege('authenticated', 'hold_handover_pieces', 'insert')
     and has_function_privilege('authenticated', 'hold_custody()', 'execute') and has_function_privilege('authenticated', 'hold_packet_tags(uuid)', 'execute') and not has_function_privilege('authenticated', 'hold_audit(jsonb, timestamptz)', 'execute')
     and jsonb_array_length(hold_custody()->'handovers') >= 4 and jsonb_array_length(hold_custody()->'free') >= 1 then passed := passed + 1; else failed := failed || ('R1 ' || hold_custody()::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

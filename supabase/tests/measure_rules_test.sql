-- 0184: one measurement standard. Make a batch (checked heights, compulsory total), part of a packet taken (exact or about, blocks and seeds, several packets), own ct of held pieces,
-- Final sizes and the owner issue. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin perform set_config('request.headers', json_build_object('x-person-session', sess)::text, true); set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ph() returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')) $$;
-- a batch of these pieces, heights as given (null = as in stock)
create or replace function pg_temp.load(sess uuid, bat uuid, ids uuid[], x jsonb default '{}', hs numeric[] default null) returns jsonb language sql as $$
  select pg_temp.push('batch.load', sess, jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80, 'heights_checked', true, 'layout', '{"rows":[4,4],"size":10}'::jsonb, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', n, 'row', 1 + (n - 1) / 4, 'col', 1 + (n - 1) % 4, 'x', ((n - 1) % 4 - 1.5) * 10.5, 'y', ((n - 1) / 4 - 0.5) * 10.5,
      'piece_type', case when exists (select 1 from seeds where id = s) then 'seed' else 'block' end, 'piece_id', s, 'start_height', coalesce(hs[n], (select height from seeds where id = s), (select height from blocks where id = s))))
     from unnest(ids) with ordinality q(s, n))) || x, now() - interval '101 hours') $$;
create or replace function pg_temp.left_(no text, ids uuid[], ct numeric) returns jsonb language sql as $$ select jsonb_build_object('packets', jsonb_build_array(jsonb_build_object('box_no', no, 'left_ct', ct, 'left', to_jsonb(ids)))) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; adm uuid; pol uuid; s_op uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); m uuid := (select id from machines where code = 'PE04');
  rid uuid := gen_random_uuid(); rs uuid := (select id from closure_reasons where active order by name limit 1); mo uuid; bx uuid[]; bl uuid[] := '{}'; sd uuid[] := '{}'; b uuid[]; cy uuid := gen_random_uuid(); x uuid; i int; r jsonb; r2 jsonb; w record; j jsonb; k uuid[]; cl uuid; pj uuid := gen_random_uuid();
  iss uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}';
begin
  select array_agg(gen_random_uuid()) into b from generate_series(1, 12); select array_agg(gen_random_uuid()) into bx from generate_series(1, 5);
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST measure phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op; insert into people(name, role, home_site_id) values ('TEST Adm', 'admin', masma) returning id into adm; insert into people(name, role, home_site_id) values ('TEST Pol', 'polish', masma) returning id into pol;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_op, op), (s_adm, adm), (s_pol, pol)) v(s, p);
  for i in 1..5 loop insert into storage_boxes(id, box_no, site_id, purpose, name) values (bx[i], 'PKT-99' || i, masma, 'packet', 'TEST'); end loop;
  -- packet 1: 6 blocks weighed together, 12 ct. packet 2: 3 blocks + 3 seeds, each with its own ct (1.0). packet 3: 4 blocks weighed together, 8 ct. packet 4: 3 blocks, one of unknown ct. packet 5: 4 blocks weighed together 8 ct
  for i in 1..20 loop insert into blocks(block_no, barcode, site_id, weight, length, width, height, status, box_id)
    values ('BTM' || i, '29999' || lpad(i::text, 5, '0'), masma, case when i between 7 and 9 or i in (14, 15) then 1.0 end, 10, 10, 2.00, 'available', bx[case when i < 7 then 1 when i < 10 then 2 when i < 14 then 3 when i < 17 then 4 else 5 end]) returning id into x; bl := bl || x; end loop;
  for i in 1..3 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status, box_id) values ('TEST/MR/' || i, '1999955' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.40, 'available', bx[2]) returning id into x; sd := sd || x; end loop;
  perform weigh_lot('laser', gen_random_uuid(), masma, now(), 12, bl[1:6]); perform weigh_lot('laser', gen_random_uuid(), masma, now(), 8, bl[10:13]); perform weigh_lot('laser', gen_random_uuid(), masma, now(), 8, bl[17:20]);
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TMR-1', (select t.id from moly_types t where t.diameter = 80 and t.deleted_at is null order by t.code limit 1), masma, 'available') returning id into mo;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (rid, m, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- M1 no total, no height or a µm height: refused, and nothing of the batch is kept
  r := pg_temp.load(s_op, b[1], bl[1:2]); r2 := pg_temp.load(s_op, b[1], bl[1:2], '{"total_weight": 4}', array[2.0, 0]); j := pg_temp.load(s_op, b[1], bl[1:2], '{"total_weight": 4}', array[2.0, 2010]);
  if r->>'error' like 'TOTAL_WEIGHT_REQUIRED%' and r2->>'error' like 'HEIGHT_REQUIRED%' and j->>'error' like 'UNIT_MISTAKE%' and not exists (select 1 from batches where id = b[1]) and (select box_id from blocks where id = bl[1]) = bx[1]
    then passed := passed + 1; else failed := failed || ('M1 ' || r::text || r2::text || j::text); end if;
  -- M2 part of a lot weighed together, what stays was weighed: that packet is exact, the taken ct is the difference, the batch has the scale's total
  r := pg_temp.load(s_op, b[1], bl[1:2], '{"total_weight": 4.31, "moly_ids": []}'::jsonb || pg_temp.left_('PKT-991', bl[3:6], 7.7), array[2.0, 2.05]); j := (select sources->0 from batches where id = b[1]);
  select * into w from pieces_ct(bl[3:6]);
  if r->>'status' = 'applied' and w.ct = 7.7 and not w.about and (j->>'took_ct')::numeric = 4.3 and not j ? 'took_about' and (j->>'before_ct')::numeric = 12 and (j->>'left')::int = 4 and (j->>'weighed')::boolean and r #>> '{result,packets,0,box_no}' = 'PKT-991'
     and (select total_weight from batches where id = b[1]) = 4.31 and (select ct = 4.3 and not about from pieces_ct(bl[1:2])) then passed := passed + 1; else failed := failed || ('M2 ' || r::text || w::text); end if;
  -- M3 the packet holds and counts only what lies in it; the cells know the packet they came from; the operator's height is on the batch, the stock height stays
  if packet_brief(bx[1])->>'pcs' = '4' and (packet_brief(bx[1])->>'ct')::numeric = 7.7 and not packet_brief(bx[1]) ? 'about' and (select count(*) from batch_cells where batch_id = b[1] and from_box_id = bx[1]) = 2
     and (select last_box_id from blocks where id = bl[1]) = bx[1] and (select (start_height, stock_height) = (2.05, 2.00) from batch_cells where batch_id = b[1] and block_id = bl[2]) and (select stock_height is null from batch_cells where batch_id = b[1] and block_id = bl[1])
     and (select height from blocks where id = bl[2]) = 2.00 then passed := passed + 1; else failed := failed || ('M3 ' || packet_brief(bx[1])::text); end if;
  -- M4 not weighed: the rest of the lot is "about", never exact
  r := pg_temp.load(s_op, b[2], bl[10:11], '{"total_weight": 4}'); j := (select sources->0 from batches where id = b[2]); select * into w from pieces_ct(bl[12:13]);
  if r->>'status' = 'applied' and w.about and w.ct = 4 and (j->>'left_about')::boolean and (j->>'took_about')::boolean and not j ? 'weighed' and (packet_brief(bx[3])->>'about')::boolean then passed := passed + 1; else failed := failed || ('M4 ' || r::text || w::text); end if;
  -- M5 blocks and seeds in one packet: one reading for all that stays; the pieces keep their own ct in stock
  r := pg_temp.load(s_op, b[3], array[bl[7], sd[1]], '{"total_weight": 2.02}'::jsonb || pg_temp.left_('PKT-992', bl[8:9] || sd[2:3], 3.9)); j := (select sources->0 from batches where id = b[3]);
  if r->>'status' = 'applied' and (packet_brief(bx[2])->>'ct')::numeric = 3.9 and packet_brief(bx[2])->>'pcs' = '4' and not packet_brief(bx[2]) ? 'about' and (j->>'took_ct')::numeric = 2.1 and (select weight from seeds where id = sd[2]) = 1.0
     and (select box_id is null and last_box_id = bx[2] from seeds where id = sd[1]) then passed := passed + 1; else failed := failed || ('M5 ' || r::text || packet_brief(bx[2])::text); end if;
  -- M6 the packet changed meanwhile, or more ct than the whole packet had: the batch is made, the reading is not used
  r := pg_temp.load(s_op, b[4], bl[17:17], '{"total_weight": 2}'::jsonb || pg_temp.left_('PKT-995', bl[18:19], 4)); r2 := pg_temp.load(s_op, b[5], bl[14:14], '{"total_weight": 1}'::jsonb || pg_temp.left_('PKT-994', bl[15:16], 9));
  if r->>'status' = 'applied' and (select sources->0->>'not_used' from batches where id = b[4]) = 'changed' and (packet_brief(bx[5])->>'about')::boolean
     -- packet 4 had a piece of unknown ct, so nothing is known to be too much: the reading counts, the taken ct is the piece's own
     and r2->>'status' = 'applied' and (packet_brief(bx[4])->>'ct')::numeric = 9 and (select (sources->0->>'took_ct')::numeric from batches where id = b[5]) = 1.0 then passed := passed + 1; else failed := failed || ('M6 ' || r::text || r2::text); end if;
  r := pg_temp.load(s_op, b[6], bl[3:3], '{"total_weight": 2}'::jsonb || pg_temp.left_('PKT-991', bl[4:6], 7.7));
  if r->>'status' = 'applied' and (select sources->0->>'not_used' from batches where id = b[6]) = 'too_high' and (packet_brief(bx[1])->>'about')::boolean then passed := passed + 1; else failed := failed || ('M7 ' || r::text); end if;
  -- M8 two packets, both partly taken, each with its own reading; every cell keeps its packet. The same save again changes nothing
  r := pg_temp.load(s_op, b[7], array[bl[4], bl[12]], jsonb_build_object('total_weight', 4, 'packets', (pg_temp.left_('PKT-991', bl[5:6], 3.8)->'packets') || (pg_temp.left_('PKT-993', bl[13:13], 2.1)->'packets')));
  r2 := pg_temp.load(s_op, b[7], array[bl[4], bl[12]], jsonb_build_object('total_weight', 9));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and (select jsonb_array_length(sources) from batches where id = b[7]) = 2 and (packet_brief(bx[1])->>'ct')::numeric = 3.8 and (packet_brief(bx[3])->>'ct')::numeric = 2.1 and not packet_brief(bx[3]) ? 'about'
     and (select array_agg(s.box_no order by c.cell_no) from batch_cells c join storage_boxes s on s.id = c.from_box_id where c.batch_id = b[7]) = array['PKT-991', 'PKT-993'] and (select total_weight from batches where id = b[7]) = 4 then passed := passed + 1; else failed := failed || ('M8 ' || r::text || r2::text); end if;
  -- M9 a phone of before: no flag, no total: saved as before
  r := pg_temp.load(s_op, b[8], bl[8:9], '{"heights_checked": null}');
  if r->>'status' = 'applied' and (select total_weight from batches where id = b[8]) = 2.0 and (select sources->0->>'left' from batches where id = b[8]) = '2' then passed := passed + 1; else failed := failed || ('M9 ' || r::text); end if;

  -- H1 held before cycle 1 with its own ct: the batch weighs that much less; 0 is refused
  insert into batch_molies(batch_id, moly_id, position) values (b[1], mo, 1);
  r := pg_temp.load(s_op, b[9], array[bl[5], bl[6], bl[13], sd[2], sd[3]], '{"total_weight": 8}', array[2.0, 2.1, 2.0, 0.4, 0.4]); if r->>'status' <> 'applied' then raise exception 'setup: %', r; end if;
  insert into batch_molies(batch_id, moly_id, position) values (b[9], mo, 1); cl := (select id from batch_cells where batch_id = b[9] and block_id = bl[13]);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b[9], 'cell_id', cl, 'reason', 'REJECT · Defect', 'weight', 0)); r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b[9], 'cell_id', cl, 'reason', 'REJECT · Defect', 'weight', 2.2));
  if r->>'error' like 'WEIGHT_REQUIRED%' and r2->>'status' = 'applied' and batch_weight_now(b[9]) = 5.8 and (select weight from blocks where id = bl[13]) = 2.2 and piece_lot(bl[13]) is null then passed := passed + 1; else failed := failed || ('H1 ' || r::text || r2::text || coalesce(batch_weight_now(b[9])::text, 'null')); end if;
  -- H2 cycle 1 starts from the height the operator checked
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', cy, 'machine_id', m, 'batch_id', b[9], 'start_at', now() - interval '100 hours', 'photos', pg_temp.ph(), 'moly_ids', jsonb_build_array(mo)), now() - interval '100 hours');
  if r->>'status' = 'applied' and (select h.start_height from cycle_cell_heights h join batch_cells c on c.id = h.cell_id where h.cycle_id = cy and c.block_id = bl[6]) = 2.10 then passed := passed + 1; else failed := failed || ('H2 ' || r::text); end if;
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', cy, 'machine_id', m, 'end_at', now() - interval '60 hours', 'reason_id', rs, 'result', 'pieces', 'pieces_weight', 12, 'free_machine', true, 'photos', pg_temp.ph(), 'layout_version', (select layout_version from batches where id = b[9]),
     'heights', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 3.0)) from batch_cells where batch_id = b[9] and held_at_cycle is null)), now() - interval '60 hours'); if r->>'status' <> 'applied' then raise exception 'end: %', r; end if;
  -- H3 held after a cycle of pieces weighed together: out of the lot, the batch weighs less; put back = as before
  cl := (select id from batch_cells where batch_id = b[9] and held_at_cycle is null order by cell_no limit 1); x := (select block_id from batch_cells where id = cl);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b[9], 'cell_id', cl, 'reason', 'OK · Height', 'weight', 3.5));
  select * into w from pieces_ct(array(select block_id from batch_cells where batch_id = b[9] and held_at_cycle is null));
  if r->>'status' = 'applied' and w.ct = 8.5 and not w.about and batch_weight_now(b[9]) = 8.5 and (select weight from blocks where id = x) = 3.5 then passed := passed + 1; else failed := failed || ('H3 ' || r::text || w::text || batch_weight_now(b[9])); end if;
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'unhold', 'batch_id', b[9], 'cell_id', cl));
  if r->>'status' = 'applied' and batch_weight_now(b[9]) = 12 and (select held_ct is null from batch_cells where id = cl) then passed := passed + 1; else failed := failed || ('H4 ' || r::text || batch_weight_now(b[9])); end if;
  -- H5 polish: the total has the held piece in it, its own ct is taken out of the lot; a corrected total keeps it out
  r := pg_temp.push('polish.issue', s_adm, jsonb_build_object('job_id', pj, 'batch_id', b[9], 'side', 'growth', 'issued_to', pol, 'override_reason', 'test', 'layout_version', (select layout_version from batches where id = b[9])));
  update handovers set status = 'accepted' where id = pj;
  r2 := pg_temp.push('polish.send', s_pol, jsonb_build_object('send_id', b[10], 'job_id', pj, 'layout_version', (select layout_version from batches where id = b[9]), 'total_weight', 11.8, 'photos', pg_temp.ph(), 'rows',
     (select jsonb_agg(case when id = cl then jsonb_build_object('cell_no', cell_no, 'hold', true, 'reason', 'REJECT · chip', 'before', 3.0, 'weight', 3.4) else jsonb_build_object('cell_no', cell_no, 'before', 3.0, 'after', 2.99) end) from batch_cells where batch_id = b[9] and held_at_cycle is null)));
  k := array(select block_id from batch_cells where batch_id = b[9] and held_at_cycle is null); select * into w from pieces_ct(k);
  if r2->>'status' = 'applied' and w.ct = 8.4 and not w.about and (select weight from blocks where id = x) = 3.4 and batch_weight_now(b[9]) = 8.4 then passed := passed + 1; else failed := failed || ('H5 ' || r::text || r2::text || w::text || coalesce(batch_weight_now(b[9])::text, 'null')); end if;
  update polish_sends set weight = 11.9 where id = b[10]; select * into w from pieces_ct(k); if w.ct = 8.5 and not w.about then passed := passed + 1; else failed := failed || ('H6 ' || w::text); end if;
  update polish_jobs set acid_status = 'done' where id = pj; update handovers set status = 'accepted' where job_id = pj or send_id = b[10];
  -- H7 Continue batch: a held piece needs its own ct
  cl := (select id from batch_cells where batch_id = b[9] and held_at_cycle is null order by cell_no limit 1); i := (select cell_no from batch_cells where id = cl); x := (select block_id from batch_cells where id = cl);
  j := jsonb_build_object('id', gen_random_uuid(), 'batch_id', b[9], 'layout_version', (select layout_version from batches where id = b[9]), 'total_weight', 5.5, 'photos', pg_temp.ph(), 'heights', (select jsonb_object_agg(cell_no, 2.99) from batch_cells where batch_id = b[9]));
  r := pg_temp.push('batch.continue', s_op, j || jsonb_build_object('hold', jsonb_build_array(jsonb_build_object('cell_no', i, 'reason', 'OK · Size', 'weight', null)))); r2 := pg_temp.push('batch.continue', s_op, j || jsonb_build_object('hold', jsonb_build_array(jsonb_build_object('cell_no', i, 'reason', 'OK · Size', 'weight', 3))));
  if r->>'error' like 'WEIGHT_REQUIRED%' and r2->>'status' = 'applied' and (select weight from blocks where id = x) = 3 and (select ct from pieces_ct(k)) = 8.5 and batch_weight_now(b[9]) = 5.5 then passed := passed + 1; else failed := failed || ('H7 ' || r::text || r2::text); end if;

  -- F1 Final: own L × W × H and ct for every piece; without them nothing goes to an owner
  k := array(select block_id from batch_cells where batch_id = b[9] and held_at_cycle is null order by cell_no); update blocks set status = 'finished', length = null where id = any(k); i := (select min(cell_no) from batch_cells where batch_id = b[9] and block_id = k[1]);
  r := pg_temp.push('final.details', s_adm, jsonb_build_object('batch_id', b[9], 'layout_version', (select layout_version from batches where id = b[9]), 'rows', jsonb_build_array(jsonb_build_object('cell_no', i, 'grade', 'A'))));
  r2 := pg_temp.push('owner.issue', s_adm, jsonb_build_object('issue_id', gen_random_uuid(), 'owner_name', 'TEST Owner MR', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k[1]))));
  j := pg_temp.push('final.details', s_adm, jsonb_build_object('batch_id', b[9], 'sizes', true, 'layout_version', (select layout_version from batches where id = b[9]), 'rows', jsonb_build_array(jsonb_build_object('cell_no', i, 'grade', 'A', 'length', 10.1, 'width', 9.9, 'height', 2.98))));
  if r->>'status' = 'applied' and r2->>'error' like 'FINAL_SIZE_MISSING%' and j->>'error' like 'SIZE_REQUIRED%' then passed := passed + 1; else failed := failed || ('F1 ' || r::text || r2::text || j::text); end if;
  r := pg_temp.push('final.details', s_adm, jsonb_build_object('batch_id', b[9], 'sizes', true, 'layout_version', (select layout_version from batches where id = b[9]), 'rows', jsonb_build_array(jsonb_build_object('cell_no', i, 'grade', 'A', 'length', 10.1, 'width', 9.9, 'height', 2.98, 'weight', 2.75))));
  r2 := pg_temp.push('owner.issue', s_adm, jsonb_build_object('issue_id', iss, 'owner_name', 'TEST Owner MR', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k[1]))));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and (select (weight, length, width, height) = (2.75, 10.1, 9.9, 2.98) from owner_issue_pieces where issue_id = iss) and (select total_weight from owner_issues where id = iss) = 2.75 then passed := passed + 1; else failed := failed || ('F2 ' || r::text || r2::text); end if;
  -- R1 a phone cannot call the helpers itself
  if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('cell_from_box', 'piece_own_ct', 'packet_rest', 'packet_leave', 'batch_load_measured') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
    then passed := passed + 1; else failed := failed || 'R1 rights'::text; end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

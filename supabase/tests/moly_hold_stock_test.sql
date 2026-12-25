-- 0165: a cycle never starts without a moly, molies only marked in use are free again, no holder-circle rule, holder Ø follows the top moly,
-- held pieces are one thing in the stock list, filter, sliders, totals and on the piece page. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; sup uuid; s_sup uuid := gen_random_uuid(); sd uuid[] := '{}'; bk uuid[]; x uuid; i int; r jsonb; r2 jsonb; h jsonb; t0 jsonb; t1 jsonb;
  m1 uuid := (select id from machines where code = 'PE04'); rid uuid := gen_random_uuid(); b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); mo_ok uuid; mo_kod uuid; mo_busy uuid; mo_scrap uuid;
  rs uuid := (select id from closure_reasons where active order by name limit 1); ph jsonb := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST moly phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'admin', masma) returning id into sup;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_sup, sup, dev, now() - interval '400 hours', now() + interval '1 hour');
  for i in 1..9 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/M/' || i, '1999966' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30, 'available') returning id into x; sd := sd || x; end loop;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TM-ok', (select x.id from moly_types x where x.diameter = 80 and x.deleted_at is null order by x.code limit 1), masma, 'available') returning id into mo_ok;
  insert into molies(moly_no, moly_type_id, site_id, status, kodllin_id) values ('TM-kod', (select x.id from moly_types x where x.diameter = 60 and x.deleted_at is null order by x.code limit 1), masma, 'in_use', 999001) returning id into mo_kod;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TM-busy', (select x.id from moly_types x where x.diameter = 80 and x.deleted_at is null order by x.code limit 1), masma, 'in_use') returning id into mo_busy;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TM-scrap', (select x.id from moly_types x where x.diameter = 80 and x.deleted_at is null order by x.code limit 1), masma, 'scrapped') returning id into mo_scrap;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.headers', json_build_object('x-person-session', s_sup)::text, true);
  t0 := stock_summary()->'totals'->'seeds';

  -- M1 a layout whose corner piece crosses the circle on paper saves (rows + mm, and the old square grid)
  r := pg_temp.push('batch.load', s_sup, jsonb_build_object('batch_id', b1, 'seed_size', 10, 'holder_size', 40, 'layout', '{"rows":[4,3],"size":10}'::jsonb, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 1 + (k - 1) / 4, 'col', 1 + (k - 1) % 4, 'x', ((k - 1) % 4 - 1.5) * 10.5, 'y', ((k - 1) / 4 - 0.5) * 10.5 + 12, 'piece_type', 'seed', 'piece_id', sd[k])) from generate_series(1, 7) k)), now() - interval '101 hours');
  r2 := pg_temp.push('batch.load', s_sup, jsonb_build_object('batch_id', b2, 'seed_size', 10, 'holder_size', 80, 'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 1, 'col', 1, 'piece_type', 'seed', 'piece_id', sd[8])), 'moly_ids', jsonb_build_array(mo_ok)));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('M1 ' || r::text || r2::text); end if;
  update batch_molies set moly_id = mo_busy where batch_id = b2; update molies set status = 'available' where id = mo_ok;   -- mo_busy is on the live batch b2

  -- M2 no moly: refused, typed stacking does not help, an empty pick does not help, nothing is left behind
  r := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_stacking_text', '80*4 F // 60*4'), now() - interval '100 hours');
  r2 := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', '[]'::jsonb, 'moly_stacking_text', 'typed'), now() - interval '100 hours');
  if r->>'error' like 'MOLY_REQUIRED%' and r2->>'error' like 'MOLY_REQUIRED%' and not exists (select 1 from cycles where id = c1) and (select state from machine_state where machine_id = m1) <> 'operational' then passed := passed + 1; else failed := failed || ('M2 ' || r::text || r2::text); end if;

  -- M3 a moly on another live batch and a scrapped one are refused; one only marked in use (Kodllin) is offered with its tag and can be picked
  r := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(mo_busy)), now() - interval '100 hours');
  r2 := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(mo_scrap)), now() - interval '100 hours');
  h := (select jsonb_object_agg(e->>'moly_no', coalesce(e->>'was_used', '-')) from jsonb_array_elements(floor_snapshot()->'molies') e where e->>'moly_no' like 'TM-%');
  if r->>'error' like 'MOLY_NOT_AVAILABLE%' and r2->>'error' like 'MOLY_NOT_AVAILABLE%' and h = '{"TM-ok":"-","TM-kod":"true"}'::jsonb then passed := passed + 1; else failed := failed || ('M3 ' || r::text || r2::text || h::text); end if;
  r := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(mo_kod), 'holder_size', 30), now() - interval '100 hours');   -- 0175: the Ø typed on the form is not the moly's: refused
  if r->>'error' like 'HOLDER_IS_NOT_THE_MOLY%' and not exists (select 1 from cycles where id = c1) then passed := passed + 1; else failed := failed || ('M4a ' || r::text); end if;
  r := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(mo_kod), 'holder_size', 60), now() - interval '100 hours');
  if r->>'status' = 'applied' and (select holder_size from batches where id = b1) = 60 and exists (select 1 from batch_molies where batch_id = b1 and moly_id = mo_kod)
     and not exists (select 1 from jsonb_array_elements(floor_snapshot()->'molies') e where e->>'moly_no' = 'TM-kod') then passed := passed + 1; else failed := failed || ('M4 ' || r::text || (select holder_size from batches where id = b1)::text); end if;

  -- M5 the next cycle keeps the batch's moly; two pieces are held at its start
  r := pg_temp.push('cycle.end', s_sup, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'end_at', now() - interval '60 hours', 'reason_id', rs, 'result', 'pieces', 'free_machine', true, 'photos', ph,
     'heights', (select jsonb_agg(jsonb_build_object('cell_no', k, 'final', 2.0, 'weight', 0.9)) from generate_series(1, 7) k)), now() - interval '60 hours');
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = m1;
  r2 := pg_temp.push('cycle.start', s_sup, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '50 hours', 'photos', ph, 'hold', '[{"cell_no":2,"reason":"OK · Height not suited"},{"cell_no":6,"reason":"Crack"}]'::jsonb), now() - interval '50 hours');
  if r->>'status' = 'applied' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('M5 ' || r::text || r2::text); end if;

  -- the pieces are blocks once they have grown; t0 = the totals with the same pieces before the hold
  select array_agg(block_id order by cell_no) into bk from batch_cells where batch_id = b1; update blocks set block_no = 'TEST/MB/' || array_position(bk, id) where id = any(bk);
  -- H1 the list: on_hold has the two, in_batch has the others, "all" says where, with who = machine and the reason in its own field
  r := stock_search_f('block', 'TEST/MB/', 'on_hold'); r2 := stock_search_f('block', 'TEST/MB/', 'in_batch');
  select e->'where' into h from jsonb_array_elements(stock_search_f('block', 'TEST/MB/', 'all')->'rows') e where e->>'id' = bk[2]::text;
  if (r->>'total')::int = 2 and jsonb_array_length(r->'rows') = 2 and (r2->>'total')::int = 5 and h->>'k' = 'hold' and h->>'who' = 'PE04' and h->>'reason' = 'OK · Height not suited' and h->>'decision' = 'OK' and h->>'at' is not null and h->>'job' is not null
    then passed := passed + 1; else failed := failed || ('H1 ' || (r->>'total') || ' ' || (r2->>'total') || coalesce(h::text, '-')); end if;
  -- H2 a held piece whose batch went to polish is still "on hold", never "at polish"
  update blocks set status = 'at_polish' where id = bk[6];
  if (stock_search_f('block', 'TEST/MB/', 'on_hold')->>'total')::int = 2 and (stock_search_f('block', 'TEST/MB/', 'at_polish')->>'total')::int = 0 and piece_where('block', bk[6], 'at_polish')->>'k' = 'hold' then passed := passed + 1; else failed := failed || 'H2 at polish'::text; end if;
  update blocks set status = 'in_batch' where id = bk[6];
  -- H3 totals and sliders; every block is counted once
  t1 := stock_summary()->'totals'->'blocks'; h := stock_ranges('block', 'on_hold');
  if (t1->>'on_hold')::int = (select count(*) from piece_holds('block') p join blocks k on k.id = p.piece_id where k.status <> 'available') and (select sum(value::int) from jsonb_each_text(t1)) = (select count(*) from blocks where site_id = any(array(select visible_site_ids())))
     and h->'w' is not null and stock_summary()->'totals'->'seeds' = t0 - 'x' || jsonb_build_object('consumed', coalesce((t0->>'consumed')::int, 0) + 7, 'available', (t0->>'available')::int - 8, 'in_batch', coalesce((t0->>'in_batch')::int, 0) + 1) then passed := passed + 1; else failed := failed || ('H3 ' || t0::text || t1::text); end if;
  -- H4 the piece page: hold for the held one, nothing for the other
  r := piece_history('TEST/MB/2'); r2 := piece_history('TEST/MB/1');
  if r #>> '{hold,reason}' = 'OK · Height not suited' and not (r2 ? 'hold') then passed := passed + 1; else failed := failed || ('H4 ' || coalesce(r->'hold', 'null')::text); end if;
  -- H5 released: an ordinary piece again
  r := pg_temp.push('hold.release', s_sup, jsonb_build_object('cell_id', (select id from batch_cells where batch_id = b1 and block_id = bk[2]), 'to', 'stock'));
  if r->>'status' = 'applied' and (stock_search_f('block', 'TEST/MB/', 'on_hold')->>'total')::int = 1 and not (piece_history('TEST/MB/2') ? 'hold') then passed := passed + 1; else failed := failed || ('H5 ' || r::text); end if;
  -- S1 the new helpers are not callable from a phone
  if not has_function_privilege('authenticated', 'piece_holds(text)', 'execute') and not has_function_privilege('authenticated', 'moly_is_free(uuid, uuid)', 'execute') and not has_function_privilege('anon', 'piece_hold(text, uuid)', 'execute') then passed := passed + 1; else failed := failed || 'S1 grants'::text; end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

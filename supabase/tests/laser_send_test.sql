-- 0157: the laser enters its work (ct, height before and after, group photo) and sends it to Polish or the Lab Office Vault; the receiver confirms.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; party uuid; hold uuid;
  p_las uuid; p_las2 uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  c1 jsonb; c2 jsonb; c3 jsonb; c4 jsonb; c5 jsonb; b uuid[]; j uuid; j2 uuid; inp uuid; sid uuid; r jsonb; x jsonb; h handovers; bat uuid; n numeric; pj uuid; k uuid; ids uuid[]; ph jsonb;
  passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST laser send') returning id into dev;
  update people set active = false where role = 'admin' and not coalesce(is_owner, false);   -- only TEST Admin is the Lab Office here
  insert into people(name, role, home_site_id) values ('TEST Day', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/S/B' || lpad(g::text, 2, '0'), '39999970' || lpad(g::text, 2, '0'), masma, 10, 10, 10, 4, 'available' from generate_series(1, 9) g returning id, block_no) select array_agg(id order by block_no) into b from y;
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill) values ('BOX-TEST', 'TEST hold for laser', masma, 'laser', true) returning id into hold;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);

  create or replace function pg_temp.send(s uuid, kd text, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now() - ago, 'person_session_id', s)));
    return o->0; end $f$;
  -- 0179: a lot of the laser goes to polish after a Shift Incharge or an Admin released it: send + release, one answer
  create or replace function pg_temp.send_pol(s uuid, s_app uuid, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb := pg_temp.send(s, 'laser.send', p, ago); e jsonb; begin
    if o->>'status' <> 'applied' then return o; end if;
    e := pg_temp.send(s_app, 'handover.confirm', jsonb_build_object('id', o#>>'{result,gate_id}', 'side', coalesce(p->>'side', 'growth')), ago); if e->>'status' <> 'applied' then return e; end if;
    return jsonb_set(o, '{result}', (e->'result') || (o->'result')); end $f$;
  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/' || gen_random_uuid() || '.jpg')) $f$;
  -- a batch of 3 seeds grown once into one chocolate of 100 ct
  create or replace function pg_temp.choc(s uuid, m_code text, tag int) returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/S/' || tag || '/' || g, '19999' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 3) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 3) g)), '298 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'),
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2}]'::jsonb, 'chocolate', '{"weight":100,"length":70,"width":70,"height":3.1}'::jsonb, 'is_final', false, 'photos', pg_temp.photo()), '100 hours'); o := o || e;
    return jsonb_build_object('batch', bat, 'cycle', cyc, 'choc', (select output_chocolate_id from cycles where id = cyc), 'seeds', to_jsonb(sd), 'log', o);
  end $f$;
  -- issue to the laser and accept it; returns the first input
  create or replace function pg_temp.issue(s_from uuid, s_las uuid, j uuid, typ text, pcs uuid[], procs jsonb, to_p uuid, to_party uuid default null) returns uuid language plpgsql as $f$
  declare e jsonb; begin
    e := pg_temp.send(s_from, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', to_p, 'party_id', to_party, 'processes', procs, 'taken_by', to_p,
      'pieces', (select jsonb_agg(jsonb_build_object('piece_type', typ, 'piece_id', y, 'input_id', gen_random_uuid())) from unnest(pcs) y)), '3 hours');
    if e->>'status' <> 'applied' then raise exception 'issue: %', e; end if;
    if to_party is null then e := pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours'); if e->>'status' <> 'applied' then raise exception 'accept: %', e; end if; end if;
    return (select id from laser_job_inputs where job_id = j order by piece_no limit 1); end $f$;
  create or replace function pg_temp.rows3(extra jsonb default '{}') returns jsonb language sql as $f$ select jsonb_agg(jsonb_build_object('cell_no', g, 'before', 3.0 + (g - 1) * 0.1, 'height', 2.5) || extra) from generate_series(1, 3) g $f$;

  -- S0 results go into the hold box by themselves; only new ones
  c1 := pg_temp.choc(s_adm, 'PE07', 1); c2 := pg_temp.choc(s_adm, 'PE08', 2); c3 := pg_temp.choc(s_adm, 'PE09', 3); c4 := pg_temp.choc(s_adm, 'PE10', 4); c5 := pg_temp.choc(s_adm, 'PE11', 5);
  if (select count(*) from chocolates where id in ((c1->>'choc')::uuid, (c2->>'choc')::uuid, (c3->>'choc')::uuid, (c4->>'choc')::uuid, (c5->>'choc')::uuid) and box_id is not null) = 5 then passed := passed + 1; else failed := failed || ('S0 ' || c1::text); end if;

  -- S1 the laser can no longer issue; the Shift Incharge can
  r := pg_temp.send(s_las, 'laser.issue', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'facing', 'person_id', p_las, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b[1]))));
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('S1 ' || r::text); end if;

  -- ── a chocolate: Separate + facing → Polish, one total weight
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c1->>'choc')::uuid], '["Separate","Same Ht Facing"]', p_las); sid := gen_random_uuid(); bat := (c1->>'batch')::uuid;
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'side', 'growth', 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', (select layout_version from batches where id = bat), 'total_weight', 90, 'rows', pg_temp.rows3())));
  -- S2 who may not: Shift Incharge, admin without a reason, lab operator, polish, owner
  if pg_temp.send(s_sup, 'laser.send', x)->>'error' like 'LASER_ONLY%' and pg_temp.send(s_adm, 'laser.send', x)->>'error' like 'LASER_ONLY%' and pg_temp.send(s_op, 'laser.send', x)->>'error' like 'NOT_ALLOWED%'
     and pg_temp.send(s_pol, 'laser.send', x)->>'status' <> 'applied' and pg_temp.send(s_own, 'laser.send', x || '{"override_reason":"x"}')->>'error' like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || 'S2 roles'::text; end if;
  -- S3 what is always needed: the group photo, the total, height before and after
  if pg_temp.send(s_las, 'laser.send', x || '{"photos":[]}')->>'error' like 'GROUP_PHOTO_REQUIRED%'
     and pg_temp.send(s_las, 'laser.send', x #- '{work,0,total_weight}')->>'error' like 'TOTAL_WEIGHT_REQUIRED%'
     and pg_temp.send(s_las, 'laser.send', x #- '{work,0,rows,1,before}')->>'error' like 'HEIGHT_REQUIRED%before%'
     and pg_temp.send(s_las, 'laser.send', x #- '{work,0,rows,1,height}')->>'error' like 'HEIGHT_REQUIRED%after%'
     and pg_temp.send(s_las, 'laser.send', jsonb_set(x, '{work,0,rows,1,height}', '3.5'))->>'error' like 'HEIGHT_CANNOT_GROW%'
     and pg_temp.send(s_las, 'laser.send', jsonb_set(x, '{work,0,total_weight}', '120'))->>'error' like '%CANNOT_GROW%'
     and pg_temp.send(s_las, 'laser.send', x || jsonb_build_object('to_person', p_op))->>'error' like 'POLISH_PERSON_REQUIRED%' and pg_temp.send(s_las, 'laser.send', x || jsonb_build_object('approver', p_pol))->>'error' like 'APPROVER_REQUIRED%'
     and pg_temp.send(s_las, 'laser.send', x - 'dest')->>'error' like 'WHERE_TO_REQUIRED%'
     and pg_temp.send(s_las, 'laser.send', jsonb_set(x, '{work,0,layout_version}', '99'))->>'error' like 'LAYOUT_CHANGED%'
     and not exists (select 1 from laser_sends where id = sid) then passed := passed + 1; else failed := failed || ('S3 ' || pg_temp.send(s_las, 'laser.send', jsonb_set(x, '{work,0,total_weight}', '120'))::text); end if;
  -- S4 sent and released (0179): one confirmation (polish), batch weight = the total, no 0.00
  r := pg_temp.send_pol(s_las, s_sup, x); pj := (r->'result'->>'polish_job_id')::uuid; select * into h from handovers where id = pj;
  if r->>'status' = 'applied' and h.kind = 'polish' and h.status = 'pending_receipt' and h.to_person = p_pol and h.send_id = sid and (select count(*) from handovers where job_id = j and kind = 'laser_return' and gate = 'polish' and status = 'accepted' and done_by = p_sup) = 1 and (select count(*) from handovers where job_id = j) = 1
     and batch_weight_now(bat) = 90 and (select count(*) from polish_job_pieces where job_id = pj) = 3 and (r->'result'->>'weight')::numeric = 90 then passed := passed + 1; else failed := failed || ('S4 ' || r::text); end if;
  -- S5 the card shows photo, ct in / out, heights before and after, and who entered it
  perform set_config('request.headers', json_build_object('x-person-session', s_pol)::text, true);
  select e into r from jsonb_array_elements(my_handovers()->'pending') e where e->>'id' = pj::text;
  -- 0207: the pieces of a lot sent back carry their id (the receipt marks them OK / REJECT by it)
  if (select count(*) > 0 and bool_and((e->>'id') is not null) from handovers y, jsonb_array_elements(handover_list_pieces(y)) e where y.kind = 'laser_return') then passed := passed + 1; else failed := failed || 'S0207 ids'::text; end if;
  if (r->>'mine')::boolean and (r->'send'->>'weight')::numeric = 90 and (r->'send'->>'weight_in')::numeric = 100 and jsonb_array_length(r->'send'->'photos') = 1 and (r->>'total_ct')::numeric = 90 and r->'send'->>'by' = 'TEST Day'
     and (select count(*) from jsonb_array_elements(r->'send'->'items') e where (e->>'before')::numeric >= 3 and (e->>'after')::numeric = 2.5) = 3 then passed := passed + 1; else failed := failed || ('S5 ' || coalesce(r::text, 'null')); end if;
  -- S6 the same save again changes nothing
  r := pg_temp.send(s_las, 'laser.send', x);
  if (r->'result'->>'already')::boolean and (select count(*) from laser_sends where job_id = j) = 1 and (select count(*) from handovers where send_id = sid and kind = 'polish') = 1 then passed := passed + 1; else failed := failed || ('S6 ' || r::text); end if;

  -- ── S7 polish turns it down → back at the laser, pieces held; corrected and sent to the vault; the next cycle waits for the lab
  r := pg_temp.send(s_pol, 'handover.reject', jsonb_build_object('id', pj, 'reason', 'Height of 2 looks wrong')); select * into h from handovers where send_id = sid and kind = 'laser_return' and gate is null;
  if r->>'status' = 'applied' and h.status = 'rejected' and h.reason = 'Height of 2 looks wrong' and jsonb_array_length(h.pieces) = 3 and (select status from polish_jobs where id = pj) = 'cancelled' then passed := passed + 1; else failed := failed || ('S7 ' || r::text || coalesce(h.status::text, '-')); end if;
  r := pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', bat, 'issued_to', p_pol, 'side', 'growth', 'layout_version', (select layout_version from batches where id = bat)));
  if r->>'status' <> 'applied' then passed := passed + 1; else failed := failed || 'S7b held pieces moved on'::text; end if;
  k := (select id from laser_job_outputs where send_id = sid and cell_no = 2 and piece_type = 'block');
  x := jsonb_build_object('id', h.id, 'dest', 'lab', 'photos', pg_temp.photo(), 'fixes', jsonb_build_array(jsonb_build_object('output_id', k, 'height', 2.45, 'before', 3.1),
         jsonb_build_object('output_id', (select id from laser_job_outputs where send_id = sid and piece_type = 'chocolate'), 'weight', 88)));
  if pg_temp.send(s_sup, 'laser.resend', x)->>'error' like 'LASER_ONLY%' and pg_temp.send(s_las, 'laser.resend', jsonb_set(x, '{fixes,0,height}', '3.4'))->>'error' like 'HEIGHT_CANNOT_GROW%'
     and pg_temp.send(s_las, 'laser.resend', jsonb_set(x, '{fixes,1,weight}', '140'))->>'error' like 'WEIGHT_CANNOT_GROW%' then passed := passed + 1; else failed := failed || 'S8 resend checks'::text; end if;
  r := pg_temp.send(s_las, 'laser.resend', x); select * into h from handovers where id = h.id;
  if r->>'status' = 'applied' and h.status = 'pending_receipt' and h.to_person = p_adm and (select cardinality(photo_ids) from laser_sends where id = sid) = 2 and batch_weight_now(bat) = 88
     and (select height from blocks where id = (select piece_id from laser_job_outputs where id = k)) = 2.45 then passed := passed + 1; else failed := failed || ('S9 ' || r::text || h.status || batch_weight_now(bat)); end if;
  begin perform batch_return_guard(bat); failed := failed || 'S10 the next cycle could start'::text; exception when others then if sqlerrm like 'NOT_ACCEPTED%' or sqlerrm like 'NOT_CONFIRMED%' then passed := passed + 1; else failed := failed || ('S10 ' || sqlerrm); end if; end;
  -- S11 only the Lab Office accepts it, not the Shift Incharge
  if pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', h.id))->>'status' <> 'applied' and pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', h.id))->>'status' = 'applied' then passed := passed + 1; else failed := failed || 'S11 who accepts'::text; end if;
  perform batch_return_guard(bat);

  -- ── S12 a batch made of pieces weighed together carries their weight
  select array_agg(block_id order by cell_no) into ids from batch_cells where batch_id = bat;
  update blocks set status = 'available' where id = any(ids); update batches set status = 'completed' where id = bat; k := gen_random_uuid();
  r := pg_temp.send(s_adm, 'batch.load', jsonb_build_object('batch_id', k, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'block', 'piece_id', ids[g])) from generate_series(1, 3) g)));
  select total_weight into n from batches where id = k;
  if r->>'status' = 'applied' and abs(n - 88) < 0.001 then passed := passed + 1; else failed := failed || ('S12 ' || coalesce(n::text, '-') || r::text); end if;

  -- ── S13 unfaced: not to polish (laser, or admin without a reason); to the vault yes
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Separate"]', p_las); sid := gen_random_uuid(); bat := (c2->>'batch')::uuid;
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', (select layout_version from batches where id = bat), 'total_weight', 92,
      'rows', '[{"cell_no":1,"height":3.0},{"cell_no":2,"height":3.1},{"cell_no":3,"hold":true,"reason":"Crack","weight":20,"height":3.2}]'::jsonb)));
  if pg_temp.send(s_las, 'laser.send', x)->>'error' like 'FACED_ONLY%' and pg_temp.send(s_las, 'laser.send', x || '{"override_reason":"please"}')->>'error' like 'FACED_ONLY%' then passed := passed + 1; else failed := failed || ('S13 ' || pg_temp.send(s_las, 'laser.send', x)::text); end if;
  if pg_temp.send(s_las, 'laser.send', (x || '{"dest":"lab"}') #- '{work,0,rows,2,weight}')->>'error' like 'WEIGHT_REQUIRED (held piece 3%' then passed := passed + 1; else failed := failed || 'S13b held weight'::text; end if;
  -- S14 the admin's exception: logged twice (entered for the laser, unfaced); the held piece goes to the vault, two pieces to polish
  r := pg_temp.send_pol(s_adm, s_sup, x || '{"override_reason":"Owner asked on the phone"}');
  if r->>'status' = 'applied' and (r->'result'->>'to_polish')::int = 2 and (r->'result'->>'to_lab')::int = 1 and (select count(*) from admin_overrides where person_id = p_adm and kind in ('laser_entry', 'polish_unfaced')) = 2
     and batch_weight_now(bat) = 72 and (select status from handovers where send_id = sid and kind = 'laser_return' and gate is null) = 'accepted' then passed := passed + 1; else failed := failed || ('S14 ' || r::text || batch_weight_now(bat)); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_pol)::text, true);
  select e into r from jsonb_array_elements(my_handovers()->'pending') e where e->>'id' = (r->'result'->>'polish_job_id');
  if (r->'send'->>'weight')::numeric = 72 then passed := passed + 1; else failed := failed || ('S14b card ct ' || coalesce(r->>'send', '-')); end if;

  -- ── S15 whole chocolate (Side DLC + facing): vault only
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'chocolate', array[(c3->>'choc')::uuid], '["Side DLC","Same Ht Facing"]', p_las); sid := gen_random_uuid();
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'whole', 'weight', 95, 'before', 3.1, 'height', 2.9)));
  if pg_temp.send(s_las, 'laser.send', x)->>'error' like 'SEPARATE_FIRST%' then passed := passed + 1; else failed := failed || 'S15 whole to polish'::text; end if;
  r := pg_temp.send(s_las, 'laser.send', x || '{"dest":"lab"}'); select * into h from handovers where id = sid;
  if r->>'status' = 'applied' and h.to_person = p_adm and h.pieces->0->>'type' = 'chocolate' and (h.pieces->0->>'before')::numeric = 3.1 and (select status from chocolates where id = (c3->>'choc')::uuid) = 'available' then passed := passed + 1; else failed := failed || ('S15b ' || r::text); end if;
  -- S16 the lab turns it down → the laser corrects → accepted
  perform pg_temp.send(s_adm, 'handover.reject', jsonb_build_object('id', sid, 'reason', 'ct'));
  r := pg_temp.send(s_las, 'laser.resend', jsonb_build_object('id', sid, 'dest', 'lab', 'fixes', jsonb_build_array(jsonb_build_object('output_id', (select id from laser_job_outputs where send_id = sid), 'weight', 94))));
  if r->>'status' = 'applied' and (select current_weight from chocolates where id = (c3->>'choc')::uuid) = 94 and (select loss_weight from laser_jobs where id = j) = 6
     and pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', sid))->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('S16 ' || r::text); end if;

  -- ── S17 Separate + Seed Remove: the seed is weighed and measured, and does not count in the batch
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'chocolate', array[(c4->>'choc')::uuid], '["Separate","Seed Remove","Same Ht Facing"]', p_las); sid := gen_random_uuid(); bat := (c4->>'batch')::uuid;
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', (select layout_version from batches where id = bat), 'rows', pg_temp.rows3('{"weight":28,"seed":{"weight":1,"before":0.8,"height":0.7}}'))));
  if pg_temp.send(s_las, 'laser.send', x #- '{work,0,rows,0,seed}')->>'error' like 'SEED_REQUIRED%' and pg_temp.send(s_las, 'laser.send', x #- '{work,0,rows,0,seed,before}')->>'error' like 'HEIGHT_REQUIRED%' then passed := passed + 1; else failed := failed || 'S17 seed checks'::text; end if;
  r := pg_temp.send(s_las, 'laser.send', x);
  if r->>'status' = 'applied' and batch_weight_now(bat) = 84 and (r->'result'->>'weight')::numeric = 87 and (r->'result'->>'to_polish')::int = 3 and (r->'result'->>'to_lab')::int = 3
     and (select count(*) from laser_job_outputs where send_id = sid and role = 'recovered_seed' and height = 0.7 and height_before = 0.8) = 3 and (select weight from seeds where id = (c4->'seeds'->>0)::uuid) = 1
     and (select jsonb_agg(distinct e->>'type') from handovers y, jsonb_array_elements(y.pieces) e where y.send_id = sid and y.kind = 'laser_return' and y.gate is null) = '["seed"]' then passed := passed + 1; else failed := failed || ('S17b ' || r::text || batch_weight_now(bat)); end if;

  -- ── S18 Slice: every part has ct, before and after; N parts to the vault
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'block', array[b[1]], '["Slice","Same Ht Facing"]', p_las); sid := gen_random_uuid();
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'cut', 'mode', 'slice', 'main', '{"weight":3,"before":1.1,"height":1.0,"length":10,"width":10}'::jsonb,
    'slices', '[{"kind":"seed","weight":2,"before":0.9,"height":0.8,"length":10,"width":10},{"kind":"seed","weight":2,"before":0.9,"height":0.8,"length":10,"width":10},{"kind":"block","weight":2,"before":0.9,"height":0.8,"length":10,"width":10}]'::jsonb)));
  if pg_temp.send(s_las, 'laser.send', x #- '{work,0,slices,1,before}')->>'error' like 'HEIGHT_REQUIRED%' and pg_temp.send(s_las, 'laser.send', x #- '{work,0,slices,1,weight}')->>'error' like 'WEIGHT_REQUIRED%' then passed := passed + 1; else failed := failed || 'S18 slice checks'::text; end if;
  r := pg_temp.send(s_las, 'laser.send', x);
  if r->>'status' = 'applied' and (r->'result'->>'to_lab')::int = 4 and (r->'result'->>'weight')::numeric = 9 and (select count(*) from laser_job_outputs where send_id = sid and height_before is not null) = 4 then passed := passed + 1; else failed := failed || ('S18b ' || r::text); end if;

  -- ── S19 Seed Remove on a block: block AND seed → polish
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/S/M', '1999990001', masma, 1.2, 10, 10, 0.8, 'consumed') returning id into k; update blocks set seed_id = k where id = b[2];
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'block', array[b[2]], '["Seed Remove"]', p_las); sid := gen_random_uuid();
  x := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'side', 'both', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'cut', 'mode', 'seed_removal',
    'main', '{"weight":8,"before":3.2,"height":3.0,"length":10,"width":10}'::jsonb, 'other', '{"weight":1,"before":0.8,"height":0.7,"length":10,"width":10}'::jsonb)));
  r := pg_temp.send(s_las, 'laser.send', x #- '{work,0,other,before}');
  if r->>'error' like 'HEIGHT_REQUIRED (seed of%' then passed := passed + 1; else failed := failed || ('S19 ' || r::text); end if;
  r := pg_temp.send(s_las, 'laser.send', x);
  if r->>'status' = 'applied' and (r->'result'->>'to_polish')::int = 2 and (r->'result'->>'to_lab')::int = 0 then passed := passed + 1; else failed := failed || ('S19b ' || r::text); end if;

  -- ── S20 several blocks in one job: sent in two lots, each with its own confirmation
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'block', array[b[3], b[4]], '["Same Ht Facing"]', p_las); sid := gen_random_uuid(); k := gen_random_uuid();
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'whole', 'weight', 9, 'before', 4, 'height', 3.8))));
  if r->>'status' = 'applied' and (select status from laser_jobs where id = j) = 'partly_received' then passed := passed + 1; else failed := failed || ('S20 ' || r::text); end if;
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', k, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', (select id from laser_job_inputs where job_id = j and piece_id = b[4]), 'kind', 'whole', 'weight', 9.5, 'before', 4, 'height', 3.9))));
  if r->>'status' = 'applied' and (select status from laser_jobs where id = j) = 'received' and (select jsonb_array_length(pieces) from handovers where id = k) = 1 and (select weight_in from laser_sends where id = k) = 10 then passed := passed + 1; else failed := failed || ('S20b ' || r::text); end if;
  -- S21 facing asked but nothing came off is still measured; without facing and nothing off = unfaced
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'block', array[b[5]], '["Side DLC"]', p_las);
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'whole', 'weight', 9, 'height', 4))));
  if r->>'error' like 'FACED_ONLY%' then passed := passed + 1; else failed := failed || ('S21 ' || r::text); end if;

  -- ── S22 outside party: the lab takes it in (photo and heights the same), no second confirmation
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'block', array[b[6]], '["Same Ht Facing"]', null, party); sid := gen_random_uuid();
  r := pg_temp.send(s_sup, 'laser.send', jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'whole', 'weight', 9, 'before', 4, 'height', 3.8))));
  if r->>'status' = 'applied' and not exists (select 1 from handovers where send_id = sid) and (select status from blocks where id = b[6]) = 'available' then passed := passed + 1; else failed := failed || ('S22 ' || r::text); end if;

  -- ── S23 a phone not updated yet: receive as before; the real pieces go to the Lab Office, also when the issuer is unknown
  j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'chocolate', array[(c5->>'choc')::uuid], '["Separate","Same Ht Facing"]', p_las); bat := (c5->>'batch')::uuid; update laser_jobs set issued_by = null where id = j;
  x := jsonb_build_object('job_id', j, 'input_id', inp, 'returned_by', p_las, 'layout_version', (select layout_version from batches where id = bat), 'total_weight', 84, 'rows', pg_temp.rows3());
  if pg_temp.send(s_las, 'laser.receive_separate', x)->>'error' like 'WEIGHT_REQUIRED%' then passed := passed + 1; else failed := failed || 'S23 old weight rule'::text; end if;
  r := pg_temp.send(s_las, 'laser.receive_separate', x || jsonb_build_object('rows', pg_temp.rows3('{"weight":28}'))); select * into h from handovers where job_id = j and kind = 'laser_return';
  if r->>'status' = 'applied' and h.to_person = p_adm and jsonb_array_length(h.pieces) = 3 and h.pieces->0->>'type' = 'block' then passed := passed + 1; else failed := failed || ('S23b ' || r::text); end if;
  -- S24 …and its old "straight to polish" is closed: the lot waits for the Lab Office as before (0179)
  r := pg_temp.send(s_las, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', bat, 'from_laser_job', j, 'issued_to', p_pol, 'side', 'growth', 'layout_version', (select layout_version from batches where id = bat)));
  if r->>'error' like 'APPROVAL_NEEDED%' and (select status from handovers where id = h.id) = 'pending_receipt' then passed := passed + 1; else failed := failed || ('S24 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

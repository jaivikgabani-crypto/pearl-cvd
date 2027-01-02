-- 0212: net height with no final height is empty; chocolate weight and final heights are checked; laser loss days are India days;
-- cylinders received back stay 0–200; the utility Day shift is 08:00–20:00 IST; efficiency only counts the sites a person sees.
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
  -- N1 a final chocolate weight of 0 is refused, a height above 100 mm too; nothing is saved
  l := pg_temp.lot(s_sup, 'PE07', 1, 'loaded'); j := (l->>'batch')::uuid; h1 := gen_random_uuid();
  r := pg_temp.send(s_sup, 'cycle.start', jsonb_build_object('cycle_id', h1, 'machine_id', (select id from machines where code = 'PE07'), 'start_at', now() - interval '200 hours', 'photos', pg_temp.photo()), '200 hours');
  a := jsonb_build_object('cycle_id', h1, 'end_at', now() - interval '1 hour', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true, 'is_final', false, 'photos', pg_temp.photo(), 'heights', '[]'::jsonb);
  r := pg_temp.send(s_sup, 'cycle.end', a || '{"result":"chocolate","chocolate":{"weight":0}}'::jsonb);
  r2 := pg_temp.send(s_sup, 'cycle.end', a || '{"result":"pieces","pieces_weight":5,"heights":[{"cell_no":1,"final":300}]}'::jsonb);
  if r->>'error' like 'BAD_CHOCOLATE_WEIGHT%' and r2->>'error' like 'BAD_HEIGHT%' and (select end_at is null from cycles where id = h1) then passed := passed + 1; else failed := failed || ('N1 ' || r::text || r2::text); end if;
  -- N2 no final height: the net height is empty, not a negative number
  r := pg_temp.send(s_sup, 'cycle.end', a || '{"result":"pieces","pieces_weight":5}'::jsonb);
  if r->>'status' = 'applied' and (select net_height is null and avg_growth_rate is null from cycles where id = h1) then passed := passed + 1; else failed := failed || ('N2 ' || r::text); end if;
  -- U1 08:30 IST is Day, 20:30 IST is Night
  insert into utility_forms(code, name, fields) values ('test_u', 'TEST', '[{"key":"v","label":"V","type":"number"}]') returning id into h2;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  perform utility_add(jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', h2, 'vals', '{"v":"1"}'::jsonb), '2026-12-20 08:30+05:30');
  perform utility_add(jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', h2, 'vals', '{"v":"2"}'::jsonb), '2026-12-20 20:30+05:30');
  select string_agg(shift, ',' order by taken_at) into txt from utility_readings where form_id = h2;
  if txt = 'Day,Night' then passed := passed + 1; else failed := failed || ('U1 ' || coalesce(txt, 'nothing')); end if;
  -- C1 more cylinders back than a line can hold is refused; a normal receive works
  insert into parties(name, kind) values ('TEST Gas', 'gas_supplier') returning id into h3;
  insert into cylinder_types(name) values ('TEST H2') returning id into h4;
  r := pg_temp.send(s_adm, 'cylinder.issue', jsonb_build_object('refill_id', okp, 'party_id', h3, 'lines', jsonb_build_array(jsonb_build_object('cylinder_type_id', h4, 'qty', 3))));
  select id into rjp from cylinder_refill_lines where refill_id = okp;
  r2 := pg_temp.send(s_adm, 'cylinder.receive', jsonb_build_object('refill_id', okp, 'back', jsonb_build_object(rjp::text, -1)));
  r := pg_temp.send(s_adm, 'cylinder.receive', jsonb_build_object('refill_id', okp, 'back', jsonb_build_object(rjp::text, 2)));
  if r2->>'error' like 'BAD_BACK_QTY%' and r->>'status' = 'applied' and (select back_qty = 2 from cylinder_refill_lines where id = rjp) then passed := passed + 1; else failed := failed || ('C1 ' || coalesce(r2::text, '-') || r::text); end if;
  -- L1 a job issued at 01:00 IST on the 20th belongs to the 20th, not the 19th
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  insert into laser_jobs(id, job_no, operation, site_id, issued_at, status, issued_to_party) values (gen_random_uuid(), 'TEST/L/1', 'facing', masma, '2026-12-20 01:00+05:30', 'issued', party);
  if jsonb_path_exists(laser_loss_report_core('2026-12-20', '2026-12-20'), '$.jobs[*] ? (@.job_no == "TEST/L/1")')
     and not jsonb_path_exists(laser_loss_report_core('2026-12-19', '2026-12-19'), '$.jobs[*] ? (@.job_no == "TEST/L/1")') then passed := passed + 1; else failed := failed || 'L1'::text; end if;
  -- E1 both efficiency screens still answer for an Admin
  if station_efficiency('laser', 365)->>'station' = 'laser' and station_efficiency('polish', 365)->>'station' = 'polish' then passed := passed + 1; else failed := failed || 'E1'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

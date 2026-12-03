-- Utilities readings: Kodllin forms present, add a chiller / H2 reading through sync, rights, validation, snapshot, history, admin form. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  op uuid; las uuid; adm uuid; s_op uuid := gen_random_uuid(); s_las uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid();
  r jsonb; passed int := 0; failed text[] := '{}'; chil uuid; h2 uuid; c2 uuid; rid uuid := gen_random_uuid(); fid uuid;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST util phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into las;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_op, op, dev, now() + interval '1 hour'), (s_las, las, dev, now() + interval '1 hour'), (s_adm, adm, dev, now() + interval '1 hour');
  select id into chil from utility_forms where code = 'chiller'; select id into h2 from utility_forms where code = 'h2_generator';
  select id into c2 from utility_units where form_id = chil and name = 'CHILLER-2' and site_id = masma;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 the six Kodllin forms are there; Masma has 3 chillers and 5 tanks
  if (select count(*) from utility_forms where code in ('chiller','h2_generator','gas','ro_water','tank','cylinder')) = 6
     and (select count(*) from utility_units where form_id = chil and site_id = masma) = 3
     and (select count(*) from utility_units uu join utility_forms f on f.id = uu.form_id where f.code = 'tank' and uu.site_id = masma) = 5
  then passed := passed + 1; else failed := failed || 'T1 forms'::text; end if;

  -- T2 operator adds a CHILLER-2 reading; numbers stored as numbers, unknown keys dropped, shift worked out (20:00 IST = Night? no: 20:00 is Day until 21:00)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'utility.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', rid, 'form_id', chil, 'unit_id', c2, 'taken_at', '2026-12-01T20:00:00+05:30', 'remark', 'ok',
           'vals', '{"set_point": "21.0", "tank_temp": "21", "amps": "55.6", "alarm": "NO", "state": "STEADY", "bogus": "x"}'::jsonb))))->0;
  if r->>'status' = 'applied' and (select (vals->>'amps')::numeric from utility_readings where id = rid) = 55.6 and (select jsonb_typeof(vals->'amps') from utility_readings where id = rid) = 'number'
     and not (select vals ? 'bogus' from utility_readings where id = rid) and (select shift from utility_readings where id = rid) = 'Day'
     and (select person_id from utility_readings where id = rid) = op
  then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 laser person has no utilities right → refused
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'utility.add', 'person_session_id', s_las, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', h2, 'vals', '{"lg_220": 6}'::jsonb))))->0;
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 chiller without choosing the chiller → refused; text in a number field → refused; empty → refused
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'utility.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', chil, 'vals', '{"amps": 50}'::jsonb))))->0;
  if r->>'error' like 'CHOOSE_CHILLER%' then passed := passed + 1; else failed := failed || ('T4a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'utility.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', h2, 'vals', '{"lg_220": "six"}'::jsonb))))->0;
  if r->>'error' like 'NOT_A_NUMBER%' then passed := passed + 1; else failed := failed || ('T4b ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'utility.add', 'person_session_id', s_op, 'device_time', now(),
         'payload', jsonb_build_object('reading_id', gen_random_uuid(), 'form_id', h2, 'vals', '{}'::jsonb))))->0;
  if r->>'error' like 'NOTHING_ENTERED%' then passed := passed + 1; else failed := failed || ('T4c ' || r::text); end if;

  -- T5 snapshot gives the forms with units and CHILLER-2's last reading (the test reading is dated 01-12, so a newer real reading may be the last one)
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  r := utility_snapshot();
  if exists (select 1 from jsonb_array_elements(r->'forms') f where f->>'code' = 'chiller' and jsonb_array_length(f->'units') = 3
             and exists (select 1 from jsonb_array_elements(f->'last') l where l->>'unit_id' = c2::text
                           and ((l->'vals'->>'amps')::numeric = 55.6 and l->>'by' = 'TEST Op' or (l->>'taken_at')::timestamptz > '2026-12-01T20:00:00+05:30')))
  then passed := passed + 1; else failed := failed || 'T5 snapshot'::text; end if;

  -- T6 history lists it
  r := utility_history(chil, c2, 400);
  if exists (select 1 from jsonb_array_elements(r) x where x->>'id' = rid::text and x->>'unit' = 'CHILLER-2') then passed := passed + 1; else failed := failed || 'T6 history'::text; end if;

  -- T7 only admin may add a form; admin adds "Compressor" with 2 fields and 2 units → readable in the snapshot
  begin perform utility_form_save('{"name": "Compressor", "fields": [{"key": "pressure", "label": "Pressure", "type": "number"}]}'::jsonb); failed := failed || 'T7a operator could add form'::text;
  exception when others then if sqlerrm like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T7a ' || sqlerrm); end if; end;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  r := utility_form_save('{"name": "Compressor", "unit_label": "Compressor", "every_hours": 8, "units": ["COMP-1", "COMP-2"],
        "fields": [{"key": "pressure", "label": "Pressure", "unit": "bar", "type": "number", "main": true}, {"key": "oil", "label": "Oil level", "type": "select", "options": ["OK", "Low"]}]}'::jsonb);
  fid := (r->>'id')::uuid;
  r := utility_snapshot();
  if exists (select 1 from jsonb_array_elements(r->'forms') f where f->>'id' = fid::text and jsonb_array_length(f->'units') = 2 and (f->>'every_hours')::numeric = 8)
  then passed := passed + 1; else failed := failed || 'T7 admin form'::text; end if;
  reset role;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

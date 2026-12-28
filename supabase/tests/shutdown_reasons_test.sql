-- 0191: Admin → Shutdown reasons. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; p_sup uuid; p_adm uuid; p_own uuid;
  s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); r jsonb; rid uuid; snap jsonb; txt text := ''; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST reasons') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now(), now() + interval '1 day' from (values (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own)) v(s, p);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_sup)::text, true);

  -- R1 the seed is there once
  if (select count(*) from closure_reasons where code = 'DBTASD' and name = 'DB Trip Auto Shut Down' and active) = 1 then passed := passed + 1; else failed := failed || 'R1'; end if;
  -- R2 only an Admin or the Owner
  begin perform closure_reason_save(null, 'TEST Sup reason'); failed := failed || 'R2'; exception when others then if sqlerrm like 'ADMIN_ONLY%' then passed := passed + 1; else failed := failed || ('R2 ' || sqlerrm); end if; end;
  -- R3 add: trimmed, short code optional; R4 the same name in other letters is refused; a name is required
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_adm)::text, true);
  r := closure_reason_save(null, '  TEST   Fan  Stopped ', ''); rid := (r->>'id')::uuid;
  if r->>'name' = 'TEST Fan Stopped' and r->>'code' is null and (r->>'active')::boolean then passed := passed + 1; else failed := failed || ('R3 ' || r::text); end if;
  begin perform closure_reason_save(null, 'test fan stopped'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform closure_reason_save(null, '   '); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform closure_reason_save(rid, 'db trip auto shut down'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1); end;
  if txt = 'REASON_NAME_TAKEN REASON_NAME_REQUIRED REASON_NAME_TAKEN' then passed := passed + 1; else failed := failed || ('R4 ' || txt); end if;
  -- R5 the Owner renames and sets the code; its own name in other letters is fine
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_own)::text, true);
  r := closure_reason_save(rid, 'Test fan stopped', 'TFS');
  if r->>'name' = 'Test fan stopped' and r->>'code' = 'TFS' then passed := passed + 1; else failed := failed || ('R5 ' || r::text); end if;
  -- R6 switched off: not offered, still there for history; on again: offered
  perform closure_reason_save(rid, p_active := false); snap := floor_snapshot();
  if not exists (select 1 from jsonb_array_elements(snap->'reasons') e where e->>'id' = rid::text) and (select name from closure_reasons where id = rid) = 'Test fan stopped'
     and (select code from closure_reasons where id = rid) = 'TFS' then passed := passed + 1; else failed := failed || 'R6'; end if;
  perform closure_reason_save(rid, p_active := true); snap := floor_snapshot();
  if exists (select 1 from jsonb_array_elements(snap->'reasons') e where e->>'id' = rid::text) and position('shutdown_reason''' in pg_get_functiondef('public.floor_snapshot()'::regprocedure)) > 0
     then passed := passed + 1; else failed := failed || 'R7'; end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

-- 0208: Admin → Defect types, and the Run Feed's "it did not clear" rule. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; p_sup uuid; p_adm uuid; p_own uuid;
  s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid();
  r jsonb; k1 text; k2 text; k3 text; who text; txt text := ''; n int; mid uuid; s timestamptz := date_trunc('minute', now()) - interval '4 hours'; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST defects') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select x, p, dev, now(), now() + interval '1 day' from (values (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own)) v(x, p);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- D1 the seed: the eight the app had, the same three serious
  if (select count(*) from defect_types) = 8 and (select string_agg(key, ',' order by sort_order) from defect_types) = 'dots,inclusion,cloud,crack,poly,move,heat,colour'
     and (select string_agg(key, ',' order by key) from defect_types where serious) = 'crack,heat,move' and not exists (select 1 from defect_types where family <> key) then passed := passed + 1; else failed := failed || 'D1'::text; end if;
  -- D2 only an Admin or the Owner; the phone's role cannot write the table
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_sup)::text, true);
  begin perform defect_type_save(null, 'Pinholes'); exception when others then txt := split_part(sqlerrm, ' ', 1); end;
  set local role authenticated;
  select count(*) into n from defect_types;
  begin insert into defect_types(key, family, label) values ('x', 'x', 'x'); txt := txt || ' insert'; exception when insufficient_privilege then null; end;
  begin update defect_types set label = 'x' where key = 'dots'; txt := txt || ' update'; exception when insufficient_privilege then null; end;
  begin delete from defect_types; txt := txt || ' delete'; exception when insufficient_privilege then null; end;
  reset role;
  if txt = 'ADMIN_ONLY' and n = 8 then passed := passed + 1; else failed := failed || ('D2 ' || txt || n); end if;
  -- D3 the Admin adds: trimmed, last, its own family
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_adm)::text, true);
  r := defect_type_save(null, '  Pin   holes ', true); k1 := r->>'key';
  if r->>'label' = 'Pin holes' and r->>'family' = k1 and (r->>'sort_order')::int = 90 and (r->>'serious')::boolean then passed := passed + 1; else failed := failed || ('D3 ' || r::text); end if;
  -- D4 bad input: empty, a sign that splits a remark, the word "and", a name already there
  txt := '';
  foreach who in array array['   ', 'Black & white', 'Top and side', 'a/b', 'A · B', 'CRACK', 'pin holes'] loop
    begin perform defect_type_save(null, who); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end; end loop;
  if txt = 'DEFECT_LABEL_REQUIRED DEFECT_LABEL_SIGN DEFECT_LABEL_SIGN DEFECT_LABEL_SIGN DEFECT_LABEL_SIGN DEFECT_LABEL_TAKEN DEFECT_LABEL_TAKEN ' then passed := passed + 1; else failed := failed || ('D4 ' || txt); end if;
  -- D5 the Owner renames: a new row in the same family, the old one keeps its words
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_own)::text, true);
  k2 := defect_type_save('crack', 'Cracks')->>'key';
  if k2 <> 'crack' and (select label = 'Crack' and not active and replaced_by = k2 from defect_types where key = 'crack')
     and (select label = 'Cracks' and active and serious and family = 'crack' and sort_order = 40 from defect_types where key = k2) then passed := passed + 1; else failed := failed || 'D5'::text; end if;
  -- D6 order and hide change the row in place; a replaced row cannot be edited; the built-in names may keep their "/"
  k3 := defect_type_save(k2, p_serious := false)->>'key';
  r := defect_type_save(k3, p_sort := 5); r := defect_type_save(k3, p_active := false);
  txt := ''; begin perform defect_type_save('crack', p_active := true); exception when others then txt := split_part(sqlerrm, ' ', 1); end;
  perform defect_type_save('poly', p_active := false);
  if r->>'key' = k3 and (r->>'sort_order')::int = 5 and not (r->>'active')::boolean and txt = 'UNKNOWN_DEFECT_TYPE' and (select count(*) from defect_types where replaced_by = k3) = 2
     and defect_type_save('colour', p_serious := true)->>'label' = 'Dull / brown' then passed := passed + 1; else failed := failed || ('D6 ' || txt); end if;
  -- D7 the last type that is on stays on
  update defect_types set active = false where key <> k1 and replaced_by is null;
  txt := ''; begin perform defect_type_save(k1, p_active := false); exception when others then txt := split_part(sqlerrm, ' ', 1); end;
  if txt = 'DEFECT_LAST_ONE' then passed := passed + 1; else failed := failed || ('D7 ' || txt); end if;

  -- ── alerts: one minute of the log per row ──
  insert into machines(code, site_id) values ('ZD01', masma) returning id into mid;
  insert into machine_live_state(machine_id, sample_at) values (mid, now());
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats)
  select mid, s + i * interval '1 minute', 'f', 1, 1, 1, jsonb_build_object(
      'fp_w', jsonb_build_array(5000, 5000, 5000, 1), 'pres_chamber_torr', jsonb_build_array(100, 100, 100, 1),
      'temperature_c', jsonb_build_array(t, t, t, 1), 'rp_w', jsonb_build_array(rp, rp, rp, 1))
    from (select i, case when i between 60 and 67 then 990 when i between 120 and 123 then 990 else 950 end as t,
                 case when i in (90, 98) then 260 when i between 150 and 156 then 300 else 100 end as rp from generate_series(0, 230) i) q;
  -- A1 the temperature that came back after 8 minutes is kept with where it went; the 4 minute one is not there
  select string_agg(to_v::int || '/' || coalesce(peak::int::text, '-') || '/' || round(extract(epoch from ended_at - started_at) / 60), ' ' order by started_at) into txt
    from telemetry_signals(mid) where kind = 'step' and key = 'temp';
  if txt = '950/990/8' then passed := passed + 1; else failed := failed || ('A1 ' || coalesce(txt, 'none')); end if;
  -- A2 two one-minute spikes 8 minutes apart stay two blips; the 7 minute one is one fault of 7 minutes
  select string_agg(round(extract(epoch from ended_at - started_at) / 60)::text, ' ' order by started_at) into txt from telemetry_signals(mid) where kind = 'fault' and key = 'rp';
  if txt = '1 1 7' then passed := passed + 1; else failed := failed || ('A2 ' || coalesce(txt, 'none')); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

-- 0202: Admin → Observations. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; p_sup uuid; p_op uuid; p_adm uuid; p_own uuid;
  s_sup uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid();
  r jsonb; k1 text; k2 text; k3 text; txt text := ''; n int; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST chips') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Operator', 'operator', masma) returning id into p_op;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now(), now() + interval '1 day' from (values (s_sup, p_sup), (s_op, p_op), (s_adm, p_adm), (s_own, p_own)) v(s, p);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);

  -- C1 the seed: 10 + 5 + 4 chips, 3 of them fine
  if (select count(*) from obs_chips) = 19 and (select count(*) from obs_chips where grp = 'pieces') = 10 and (select count(*) from obs_chips where grp = 'plasma') = 5
     and (select string_agg(key, ',' order by key) from obs_chips where tone = 'ok') = 'gas_ok,pieces_ok,plasma_ok' then passed := passed + 1; else failed := failed || 'C1'; end if;
  -- C2 only an Admin or the Owner: not an operator, not a Shift Incharge
  foreach k1 in array array[s_op::text, s_sup::text] loop
    perform set_config('request.headers', jsonb_build_object('x-person-session', k1)::text, true);
    begin perform obs_chip_save(null, 'pieces', 'TEST chip', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
    begin perform obs_chip_save('grit', p_active := false); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  end loop;
  if txt = 'ADMIN_ONLY ADMIN_ONLY ADMIN_ONLY ADMIN_ONLY ' then passed := passed + 1; else failed := failed || ('C2 ' || txt); end if;
  -- C3 the phone's role reads and cannot write the table directly
  begin
    set local role authenticated;
    select count(*) into n from obs_chips;
    begin insert into obs_chips(key, grp, label, tone) values ('x', 'pieces', 'x', 'ok'); failed := failed || 'C3 insert'; exception when insufficient_privilege then null; end;
    begin update obs_chips set label = 'x' where key = 'grit'; failed := failed || 'C3 update'; exception when insufficient_privilege then null; end;
    begin delete from obs_chips where key = 'grit'; failed := failed || 'C3 delete'; exception when insufficient_privilege then null; end;
    reset role;
    if n = 19 then passed := passed + 1; else failed := failed || ('C3 read ' || n); end if;
  end;
  -- C4 the Admin adds: trimmed, placed last in its group
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_adm)::text, true);
  r := obs_chip_save(null, 'plasma', '  Flicker   seen ', 'amber'); k1 := r->>'key';
  if r->>'label' = 'Flicker seen' and (r->>'sort_order')::int = 60 and (r->>'active')::boolean then passed := passed + 1; else failed := failed || ('C4 ' || r::text); end if;
  -- C5 no doubles in one group (any case, switched-off ones too); the same words in another group are fine
  txt := '';
  begin perform obs_chip_save(null, 'pieces', 'GRIT', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  perform obs_chip_save('grit', p_active := false);
  begin perform obs_chip_save(null, 'pieces', 'grit', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform obs_chip_save('dots', p_label := 'Cloudy'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  r := obs_chip_save(null, 'machine', 'Grit', 'amber');
  if txt = 'CHIP_LABEL_TAKEN CHIP_LABEL_TAKEN CHIP_LABEL_TAKEN ' and r->>'grp' = 'machine' then passed := passed + 1; else failed := failed || ('C5 ' || txt); end if;
  -- C6 bad input
  txt := '';
  begin perform obs_chip_save(null, 'pieces', '   ', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform obs_chip_save(null, 'other', 'X', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform obs_chip_save(null, 'pieces', 'X', 'blue'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform obs_chip_save(null, 'pieces', 'A · B', 'amber'); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  begin perform obs_chip_save('nope', p_sort := 1); exception when others then txt := txt || split_part(sqlerrm, ' ', 1) || ' '; end;
  if txt = 'CHIP_LABEL_REQUIRED CHIP_GROUP CHIP_TONE CHIP_LABEL_DOT UNKNOWN_CHIP ' then passed := passed + 1; else failed := failed || ('C6 ' || txt); end if;
  -- C7 the Owner renames: a new key, the old row keeps its words for old readings, the defect link goes on
  perform set_config('request.headers', jsonb_build_object('x-person-session', s_own)::text, true);
  r := obs_chip_save('crack', p_label := 'Crack'); k2 := r->>'key';
  if k2 <> 'crack' and (select label = 'Crack seen' and not active and replaced_by = k2 from obs_chips where key = 'crack')
     and (select label = 'Crack' and active and defect = 'crack' and sort_order = 70 and tone = 'red' from obs_chips where key = k2) then passed := passed + 1; else failed := failed || ('C7 ' || r::text); end if;
  -- C8 renamed again (and back): the chain points at the newest, a replaced row cannot be edited
  k3 := obs_chip_save(k2, p_label := 'Crack seen')->>'key';
  txt := ''; begin perform obs_chip_save('crack', p_active := true); exception when others then txt := split_part(sqlerrm, ' ', 1); end;
  if txt = 'UNKNOWN_CHIP' and (select count(*) from obs_chips where replaced_by = k3) = 2 then passed := passed + 1; else failed := failed || ('C8 ' || txt); end if;
  -- C9 order and on / off change the row in place
  perform obs_chip_save(k1, p_sort := 5); r := obs_chip_save(k1, p_active := false); perform obs_chip_save('grit', p_active := true);
  if r->>'key' = k1 and (r->>'sort_order')::int = 5 and not (r->>'active')::boolean and (select active from obs_chips where key = 'grit') then passed := passed + 1; else failed := failed || ('C9 ' || r::text); end if;
  -- C10 a new fine chip says "nothing wrong" too; the old answers are unchanged
  if not obs_is_okay('Water flow fine') then
    perform obs_chip_save(null, 'machine', 'Water flow fine', 'ok'); perform obs_chip_save(null, 'pieces', 'Shiny', 'ok');
  end if;
  if obs_is_okay('Water flow fine') and obs_is_okay('Pieces shiny · Gas stable') and obs_is_okay('Okay') and obs_is_okay('Pieces clean') and obs_is_okay('Plasma stable') and obs_is_okay(null)
     and not obs_is_okay('Grit') and not obs_is_okay('Plasma dim') and not obs_is_okay('Pieces clean · Crack seen') then passed := passed + 1; else failed := failed || 'C10'; end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;

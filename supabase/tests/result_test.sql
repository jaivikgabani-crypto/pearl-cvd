-- Result sheet (batch_result): a real Kodllin batch read like the paper Result Data sheet. Aborts at the end.
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; las uuid; s_op uuid := gen_random_uuid(); s_las uuid := gen_random_uuid();
  r jsonb; c jsonb; passed int := 0; failed text[] := '{}'; bno text; chno text;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST result phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_op, op, dev, now() + interval '1 hour');
  -- a Kodllin batch with at least 2 completed cycles that have per-cell heights
  select b.batch_no into bno from batches b where b.kodllin_id is not null and b.site_id = masma
    and (select count(*) from cycles c where c.batch_id = b.id and c.status = 'completed' and exists (select 1 from cycle_cell_heights h where h.cycle_id = c.id)) >= 2 order by b.batch_no desc limit 1;
  select ch.chocolate_no into chno from chocolates ch join batches b on b.id = ch.batch_id where b.batch_no = bno limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  set local role authenticated;

  r := batch_result(bno);
  c := r->'cycles'->0;
  -- T1 one column per cycle; main run has start/close, heights, run hours, growth rate = growth Hg / run hrs (µm/h)
  if jsonb_array_length(r->'cycles') >= 2 and r->>'batch_no' = bno and jsonb_array_length(r->'cells') > 0
     and (c->>'avg_initial_hg') is not null and (c->>'avg_final_hg') is not null and (c->>'run_hours') is not null
     and abs((c->>'growth_rate')::numeric - round((c->>'avg_growth_hg')::numeric * 1000 / (c->>'run_hours')::numeric, 2)) <= 0.05
  then passed := passed + 1; else failed := failed || ('T1 ' || left(c::text, 400)); end if;
  -- T2 per-cell final heights for the drawing; run pcs = cells with a final height
  if (select count(*) from jsonb_object_keys(c->'heights')) = (c->>'run_pcs')::int and (c->>'run_pcs')::int > 0 then passed := passed + 1; else failed := failed || 'T2 heights'::text; end if;
  -- T3 the same sheet opens from one of the batch's chocolates
  if chno is null or batch_result(chno)->>'batch_no' = bno then passed := passed + 1; else failed := failed || ('T3 ' || coalesce(chno, '')); end if;
  -- T4 unknown → null
  if batch_result('NOPE/123') is null then passed := passed + 1; else failed := failed || 'T4'::text; end if;
  -- T5 machine history: the batch is listed on its machine with cycles and the last chocolate
  if exists (select 1 from jsonb_array_elements(machine_history((select m.code from batches b join machines m on m.id = b.machine_id where b.batch_no = bno), 100)) x
             where x->>'batch_no' = bno and (x->>'cycles')::int >= 2 and x->'last'->>'chocolate' is not null)
  then passed := passed + 1; else failed := failed || 'T5 machine history'::text; end if;
  reset role;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;

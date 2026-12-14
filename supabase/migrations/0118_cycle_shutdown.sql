-- 0118: End cycle in two steps (owner 14-12-2026). The operator decides to shut down: power and pressure come down, the plasma goes,
-- the chamber reaches ambient. That moment, the reason and a shut-down photo are written now ('cycle.shutdown'); the machine shows
-- "Shut down · waiting for result". When the chamber is lifted and the lot is out, the result (each piece's height, weights, result
-- photos) is entered with the existing 'cycle.end', whose end time is the shut-down time.
alter table cycles add column if not exists shutdown_at timestamptz;
alter table cycles add column if not exists shutdown_reason_id uuid references closure_reasons(id);
alter table cycles add column if not exists shutdown_note text;
alter table cycles add column if not exists shutdown_by uuid references people(id);

create or replace function cycle_shutdown(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles; m machines; v_at timestamptz := coalesce(nullif(p->>'shutdown_at', '')::timestamptz, p_at);
begin
  select * into c from cycles where id = (p->>'cycle_id')::uuid;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  select * into m from machines where id = c.machine_id;
  if c.shutdown_at is not null then return jsonb_build_object('cycle_id', c.id, 'already', true, 'shutdown_at', c.shutdown_at); end if;
  if c.status <> 'running' then raise exception 'CYCLE_NOT_RUNNING'; end if;
  if nullif(p->>'reason_id', '') is null then raise exception 'REASON_REQUIRED (why was it shut down?)'; end if;
  if v_at < c.start_at then raise exception 'SHUTDOWN_BEFORE_START'; end if;
  if v_at > now() + interval '5 minutes' then raise exception 'SHUTDOWN_IN_FUTURE'; end if;
  update cycles set shutdown_at = v_at, shutdown_reason_id = (p->>'reason_id')::uuid, shutdown_note = nullif(trim(p->>'note'), ''), shutdown_by = current_person_id()
   where id = c.id;
  perform floor_add_photos(p->'photos', m.site_id, 'cycle', c.id, 'shutdown');
  return jsonb_build_object('cycle_id', c.id, 'machine', m.code, 'shutdown_at', v_at);
end $$;
revoke all on function cycle_shutdown(jsonb, timestamptz) from public, anon, authenticated;

-- the rest of these three functions is as live; only the lines below are added
do $$ declare d text; n text; begin
  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('cycle.shutdown' in d) = 0 then
    n := replace(d, 'when ''cycle.end'' then ''floor.end_cycle''', 'when ''cycle.end'' then ''floor.end_cycle'' when ''cycle.shutdown'' then ''floor.end_cycle''');
    if n = d then raise exception 'sync_required_permission: cycle.end line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_apply_core(text, jsonb, timestamptz)'::regprocedure);
  if position('cycle.shutdown' in d) = 0 then
    n := replace(d, '  if p_kind = ''defect.report'' then return defect_report(p, p_at); end if;',
      '  if p_kind = ''defect.report'' then return defect_report(p, p_at); end if;' || chr(10) || '  if p_kind = ''cycle.shutdown'' then return cycle_shutdown(p, p_at); end if;');
    if n = d then raise exception 'sync_apply_core: defect.report line not found'; end if; execute n; end if;

  d := pg_get_functiondef('floor_snapshot'::regproc);
  if position('shutdown_at' in d) = 0 then
    n := replace(d, '''start_at'', c.start_at, ''input_type'', c.input_type,',
      '''start_at'', c.start_at, ''input_type'', c.input_type, ''shutdown_at'', c.shutdown_at, ''shutdown_reason_id'', c.shutdown_reason_id, ''shutdown_note'', c.shutdown_note,');
    if n = d then raise exception 'floor_snapshot: cycle line not found'; end if; execute n; end if;
end $$;

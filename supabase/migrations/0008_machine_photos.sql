-- Pearl CVD · Phase 2 · machine photo sets (front, left top/bottom, right top/bottom, back top)
create or replace function floor_machine_photos(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; n int;
begin
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'NO_PHOTOS'; end if;
  n := floor_add_photos(p->'photos', m.site_id, 'machine', m.id, 'machine');
  return jsonb_build_object('photos', n);
end $$;
revoke all on function floor_machine_photos(jsonb, timestamptz) from public, anon, authenticated;

create or replace function sync_push(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; it jsonb; prev sync_inbox; out jsonb := '[]'::jsonb; res jsonb; st text; err text; pid uuid; at timestamptz;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prev from sync_inbox where client_id = (it->>'client_id')::uuid;
    if prev.client_id is not null then
      out := out || jsonb_build_array(jsonb_build_object('client_id', prev.client_id, 'status', prev.status, 'result', prev.result, 'error', prev.error, 'replay', true));
      continue;
    end if;
    st := 'applied'; err := null; res := null;
    at := coalesce((it->>'device_time')::timestamptz, now());
    begin
      if it->>'kind' = 'person_session.open_offline' then
        if not exists (select 1 from people p where p.id = (it->'payload'->>'person_id')::uuid and p.active
                       and (p.home_site_id = d.site_id or p.role = 'admin'
                            or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))) then
          raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE';
        end if;
        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)
        values ((it->'payload'->>'session_id')::uuid, (it->'payload'->>'person_id')::uuid, d.id, at, at + interval '12 hours', true)
        on conflict (id) do nothing;
        res := jsonb_build_object('session_id', it->'payload'->>'session_id');
      elsif it->>'kind' = 'ping' then
        res := jsonb_build_object('pong', now());
      else
        -- every floor action needs the person who did it (a session of THIS device, valid at the time it happened)
        select s.person_id into pid from person_sessions s join people p on p.id = s.person_id
         where s.id = nullif(it->>'person_session_id','')::uuid and s.device_id = d.id and p.active
           and at between s.started_at - interval '5 minutes' and s.expires_at + interval '1 hour';
        if pid is null then raise exception 'NO_VALID_PERSON_SESSION'; end if;
        perform set_config('app.sync_person_id', pid::text, true);
        res := case it->>'kind'
          when 'checklist.start' then floor_checklist_start(it->'payload', at)
          when 'checklist.step'  then floor_checklist_step(it->'payload', at)
          when 'batch.load'      then floor_batch_load(it->'payload', at)
          when 'cycle.start'     then floor_cycle_start(it->'payload', at)
          when 'reading.add'     then floor_reading_add(it->'payload', at)
          when 'cycle.end'       then floor_cycle_end(it->'payload', at)
          when 'machine.down'    then floor_machine_down(it->'payload', at)
          when 'machine.up'      then floor_machine_up(it->'payload', at)
          when 'machine.photos'  then floor_machine_photos(it->'payload', at)
          else null end;
        if res is null then raise exception 'UNKNOWN_KIND %', it->>'kind'; end if;
        perform set_config('app.sync_person_id', '', true);
      end if;
    exception when others then
      st := 'conflict'; err := sqlerrm;
      perform set_config('app.sync_person_id', '', true);
    end;
    insert into sync_inbox(client_id, device_id, person_session_id, kind, payload, device_time, status, error, result)
    values ((it->>'client_id')::uuid, d.id, nullif(it->>'person_session_id','')::uuid, it->>'kind',
            coalesce(it->'payload','{}'::jsonb), at, st, err, res);
    out := out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', st, 'result', res, 'error', err));
  end loop;
  return out;
end $$;


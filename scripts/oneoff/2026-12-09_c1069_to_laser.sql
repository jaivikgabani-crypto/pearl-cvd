-- 2026-12-09 owner: C1069 (PE22) is at the laser, not in the laser box: seed remove, separate, slice, DLC remove → LJ/0022 Nihar
create or replace function pg_temp.go(dry boolean) returns jsonb language plpgsql as $$
declare me uuid := '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b'; nihar uuid; dev uuid; c chocolates; r jsonb; out jsonb;
begin
  select * into c from chocolates where short_code = 'C1069' and deleted_at is null;
  select id into nihar from people where name = 'Nihar' and role = 'laser' and deleted_at is null;
  select auth_user_id into dev from devices where label = 'Office PC 1' and active;
  if c.id is null or nihar is null or dev is null then raise exception 'MISSING'; end if;
  if c.status <> 'available' then raise exception 'C1069 is %', c.status; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', dev, 'role', 'authenticated')::text, true);
  perform set_config('app.sync_person_id', me::text, true);
  r := sync_apply_core('laser.issue', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'facing', 'person_id', nihar,
        'processes', jsonb_build_array('Seed Remove', 'Separate', 'Slice', 'Side DLC'),
        'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', c.id)),
        'notes', 'At the laser on 09-12-2026 (was in the laser box): seed remove, separate, slice, DLC remove (owner)'), now());
  select jsonb_build_object('job', r->>'job_no', 'choc', (select jsonb_build_object('status', status, 'box', box_id, 'last_box', last_box_id) from chocolates where id = c.id),
     'job_row', (select jsonb_build_object('person', p.name, 'processes', j.processes, 'status', j.status) from laser_jobs j left join people p on p.id = j.issued_to_person where j.id = (r->>'job_id')::uuid),
     'box2_now', (select jsonb_agg(short_code order by short_code) from chocolates where box_id = '7d6420bd-5833-4fb5-b013-ec9d87ae205a')) into out;
  if dry then raise exception 'DRYRUN %', out; end if;
  return out;
end $$;

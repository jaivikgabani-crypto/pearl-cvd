-- 2026-12-09 pilot reset on prod (owner OK 'deploy'): keep Jaivik Gabani as owner, Office PC 1 = his personal Owner device, all other people and devices switched off (history kept).
create or replace function pg_temp.reset(dry boolean) returns jsonb language plpgsql as $$
declare me uuid := '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b'; pc uuid := '38e825f5-8e6c-49c2-b3b5-6d82173b7962'; r jsonb;
begin
  update people set active = false, updated_at = now() where id <> me and active and deleted_at is null;
  update devices set active = false where id <> pc and active;
  update devices set mode = 'personal', area = 'owner', person_id = me, roles = '{}' where id = pc;
  update person_sessions set ended_at = now() where ended_at is null and person_id <> me;
  update person_sessions set ended_at = now() where ended_at is null and device_id <> pc;
  select jsonb_build_object(
    'people', (select jsonb_agg(jsonb_build_object('name',name,'active',active) order by name) from people where deleted_at is null),
    'devices', (select jsonb_agg(jsonb_build_object('label',label,'active',active,'mode',mode,'area',area,'person',person_id) order by label) from devices),
    'open_sessions', (select jsonb_agg(p.name||' @ '||d.label) from person_sessions s join people p on p.id=s.person_id join devices d on d.id=s.device_id where s.ended_at is null)) into r;
  if dry then raise exception 'DRYRUN %', r; end if;
  return r;
end $$;

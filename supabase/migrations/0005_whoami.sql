-- Who is calling: device, its site, and the acting person (if a valid person session header is sent).
create or replace function whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'device', (select jsonb_build_object('id', d.id, 'label', d.label, 'site_id', d.site_id) from devices d where d.id = (current_device()).id),
    'person', (select jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role) from people p where p.id = current_person_id()))
$$;
revoke all on function whoami() from public, anon;
grant execute on function whoami() to authenticated;

-- 2026-12-13 owner: "only add 5 new one to box": C1086 (PE11 AUG01-26) and C1087 (PE02 JUN05-26) out of BOX-1 Hold for laser.
create or replace function pg_temp.go(dry boolean) returns jsonb language plpgsql as $$
declare me uuid := '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b'; dev uuid; ids uuid[]; r jsonb; out jsonb;
begin
  select auth_user_id into dev from devices where label = 'Jaivik''s Iphone' and active;
  perform set_config('request.jwt.claims', json_build_object('sub', dev, 'role', 'authenticated')::text, true);
  perform set_config('app.sync_person_id', me::text, true);
  select array_agg(id) into ids from chocolates where short_code in ('C1086', 'C1087') and deleted_at is null;
  if coalesce(array_length(ids, 1), 0) <> 2 then raise exception 'NOT_FOUND'; end if;
  r := sync_apply_core('box.take', jsonb_build_object('chocolate_ids', to_jsonb(ids)), now());
  update chocolates set last_box_id = null where id = any(ids);
  select jsonb_build_object('taken', r, 'box1', (select count(*) from chocolates where box_id = '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066'),
    'new5_in_box', (select jsonb_agg(short_code order by short_code) from chocolates where box_id = '7b0c5e10-66aa-4c1e-9b0d-1a5e00000066' and short_code in ('C1081','C1082','C1083','C1084','C1085')),
    'two', (select jsonb_agg(jsonb_build_object('c', short_code, 'box', box_id, 'status', status)) from chocolates where id = any(ids))) into out;
  if dry then raise exception 'DRYRUN %', out; end if;
  return out;
end $$;

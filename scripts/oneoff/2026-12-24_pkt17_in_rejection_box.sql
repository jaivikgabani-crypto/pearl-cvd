-- 24-12-2026 (owner): PKT-17 (17 held blocks of PE08/P00344) is kept in the Rejection box. No such box existed, so it is made first.
-- box_create (purpose 'any', no auto-fill) + box_edit in_box_id, as the Boxes screen does. Blocks stay on hold, not scrapped. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare pkt uuid := 'fcd75876-9c61-4129-b0e0-4962abd83b5d'; bx uuid := 'a4b07e4e-bcb3-45e9-b5f0-6b55b72ef2d3'; before text;
begin
  if exists (select 1 from storage_boxes where name ~* 'reject') then raise exception 'a rejection box already exists'; end if;
  if (select in_box_id from storage_boxes where id = pkt) is not null or (select count(*) from blocks where box_id = pkt) <> 17 then raise exception 'PKT-17 changed'; end if;
  select md5(string_agg(to_jsonb(k)::text, '' order by k.id)) into before from blocks k where k.box_id = pkt;
  perform box_create(jsonb_build_object('box_id', bx, 'name', 'Rejection box', 'purpose', 'any', 'auto_fill', false, 'site_id', (select site_id from storage_boxes where id = pkt)), now());
  perform box_edit(jsonb_build_object('box_id', pkt, 'in_box_id', bx), now());
  if (select in_box_id from storage_boxes where id = pkt) is distinct from bx then raise exception 'PKT-17 is not in the box'; end if;
  if (select md5(string_agg(to_jsonb(k)::text, '' order by k.id)) from blocks k where k.box_id = pkt) is distinct from before then raise exception 'a block changed'; end if;
end $$;
commit;

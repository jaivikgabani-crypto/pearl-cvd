-- 24-12-2026: the 17 held blocks of PE08/P00344 (B23378-B23394) in one new packet, so /labels?pkt=<id> prints all their labels.
-- Uses box_create (purpose 'packet'), as Boxes -> new packet does; only blocks.box_id changes. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p344 uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561'; pkt uuid := 'fcd75876-9c61-4129-b0e0-4962abd83b5d';
  ids jsonb; before text; cells text;
begin
  select jsonb_agg(k.id order by bc.cell_no) into ids from batch_cells bc join blocks k on k.id = bc.block_id
   where bc.batch_id = p344 and bc.held_at_cycle is not null and bc.released_at is null and k.box_id is null and k.status = 'in_batch' and k.short_code between 'B23378' and 'B23394';
  if coalesce(jsonb_array_length(ids), 0) <> 17 then raise exception 'not 17 held blocks without a packet'; end if;
  select md5(string_agg((to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id')::text, '' order by k.id)) into before from blocks k where ids ? k.id::text;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into cells from batch_cells c where c.batch_id = p344;
  perform box_create(jsonb_build_object('box_id', pkt, 'name', 'PK · PE08-NOV01 · 17 held', 'purpose', 'packet', 'block_ids', ids, 'note', 'Held pieces B23378-B23394 · 38.570 ct · 24-12-2026',
    'site_id', (select site_id from batches where id = p344)), now());
  if (select count(*) || '/' || sum(weight) from blocks where box_id = pkt)::text not like '17/38.57%' then raise exception 'packet is not 17 pcs / 38.570 ct'; end if;
  if (select md5(string_agg((to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id')::text, '' order by k.id)) from blocks k where ids ? k.id::text) is distinct from before then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from batch_cells c where c.batch_id = p344) is distinct from cells then raise exception 'a cell changed'; end if;
end $$;
commit;

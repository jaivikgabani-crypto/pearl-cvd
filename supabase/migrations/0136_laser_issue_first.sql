-- Laser issue order in Stock (owner 20-12-2026): BOX-2 "Laser box (lab)" is in the Lab Office vault (half-lasered lots, or lots
-- sent back when no laser machine was free) and is issued FIRST, before BOX-1 "Hold for laser". stock_zones (0132) listed every
-- available chocolate under Lab Floor "Post-cycle result & PE15": chocolates (and packet blocks) in BOX-2 / BOX-1 now show in zone 1
-- (Lab Office Vault) as "BOX-2 · Laser box (Lab — issue first)" listed first, then "BOX-1 · Hold for laser". The box is renamed to match.
-- Edits the live function text in three exact places and stops if it has changed. Re-runnable (skips when already applied).
do $m$
declare d text := pg_get_functiondef('stock_zones(integer)'::regprocedure); n text;
begin
  if position('BOX-2 · Laser box (Lab — issue first)' in d) > 0 then return; end if;
  n := replace(d, $q$    union all select 2, 'Post-cycle result & PE15', 'chocolate', c.id, c.chocolate_no, coalesce(c.current_weight, c.weight), c.height, null from chocolates c
      where c.status = 'available'$q$, $q$    union all select case when bx.box_no in ('BOX-1', 'BOX-2') then 1 else 2 end,
      case bx.box_no when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser' else 'Post-cycle result & PE15' end,
      'chocolate', c.id, c.chocolate_no, coalesce(c.current_weight, c.weight), c.height, null from chocolates c left join storage_boxes bx on bx.id = c.box_id
      where c.status = 'available'$q$); if n = d then raise exception '0136: stock_zones changed (part 1)'; end if; d := n;
  n := replace(d, $q$    union all select 1, 'Final stock', 'block', b.id, b.block_no, b.weight, b.height, null from blocks b$q$, $q$    union all select 1, case (select x.box_no from storage_boxes p join storage_boxes x on x.id = p.in_box_id where p.id = b.box_id)
      when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser' else 'Final stock' end,
      'block', b.id, b.block_no, b.weight, b.height, (select box_no from storage_boxes where id = b.box_id) from blocks b$q$); if n = d then raise exception '0136: stock_zones changed (part 2)'; end if; d := n;
  n := replace(d, $q$order by sub) from subs$q$, $q$order by (sub like 'BOX-2%') desc, sub) from subs$q$); if n = d then raise exception '0136: stock_zones changed (part 3)'; end if; d := n;
  execute d;
end $m$;
update storage_boxes set name = 'Laser box (Lab — issue first)' where box_no = 'BOX-2' and purpose = 'laser' and name = 'Laser box (lab)';

-- stock_zones (owner 20-12-2026, pre-launch): chocolates counted as 1 "pc" each while their full weight was summed
-- ("144 pcs · 24,515.15 ct"). Now pcs = the pieces inside (chocolates.total_pieces) and each sub / zone also says how many
-- chocolates (ch). Unboxed available chocolates with no shut down / end in the last 14 days (old history, mostly Kodllin) leave
-- Lab Floor "Post-cycle result & PE15" for Lab Office Vault "Older chocolates (not boxed)", so Lab Floor shows only lots that are
-- waiting on PE15 / the result now. Edits the live function text in exact places, stops if it has changed. Re-runnable.
do $m$
declare d text := pg_get_functiondef('stock_zones(integer)'::regprocedure); n text;
begin
  if position('Older chocolates (not boxed)' in d) > 0 then return; end if;
  n := replace(d, $q$    union all select case when bx.box_no in ('BOX-1', 'BOX-2') then 1 else 2 end,
      case bx.box_no when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser' else 'Post-cycle result & PE15' end,
      'chocolate', c.id, c.chocolate_no, coalesce(c.current_weight, c.weight), c.height, null from chocolates c left join storage_boxes bx on bx.id = c.box_id
      where c.status = 'available'$q$, $q$    union all select case when bx.box_no in ('BOX-1', 'BOX-2') or (c.box_id is null and not coalesce(rc.recent, false)) then 1 else 2 end,
      case bx.box_no when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser'
        else case when c.box_id is null and not coalesce(rc.recent, false) then 'Older chocolates (not boxed)' else 'Post-cycle result & PE15' end end,
      'chocolate', c.id, c.chocolate_no, coalesce(c.current_weight, c.weight), c.height, null from chocolates c left join storage_boxes bx on bx.id = c.box_id
      left join lateral (select max(coalesce(cy.shutdown_at, cy.end_at)) > now() - interval '14 days' recent from cycles cy where cy.output_chocolate_id = c.id) rc on true
      where c.status = 'available'$q$); if n = d then raise exception '0138: stock_zones changed (part 1)'; end if; d := n;
  n := replace(d, $q$case when it.t = 'batch' then coalesce((select total_pieces from batches where id = it.id), 0) else 1 end n from items it),
  subs as (select z, sub, sum(n)::int pcs, round(coalesce(sum(ct), 0), 2) ct from counted group by z, sub)$q$,
    $q$case when it.t = 'batch' then coalesce((select total_pieces from batches where id = it.id), 0)
    when it.t = 'chocolate' then coalesce((select total_pieces from chocolates where id = it.id), 0) else 1 end n from items it),
  subs as (select z, sub, sum(n)::int pcs, count(*) filter (where t = 'chocolate')::int ch, round(coalesce(sum(ct), 0), 2) ct from counted group by z, sub)$q$);
  if n = d then raise exception '0138: stock_zones changed (part 2)'; end if; d := n;
  n := replace(d, $q$'pcs', coalesce((select sum(pcs) from subs where subs.z = zn.z), 0),$q$,
    $q$'pcs', coalesce((select sum(pcs) from subs where subs.z = zn.z), 0), 'ch', coalesce((select sum(ch) from subs where subs.z = zn.z), 0),$q$);
  if n = d then raise exception '0138: stock_zones changed (part 3)'; end if; d := n;
  n := replace(d, $q$jsonb_build_object('sub', sub, 'pcs', pcs, 'ct', ct)$q$, $q$jsonb_build_object('sub', sub, 'pcs', pcs, 'ch', ch, 'ct', ct)$q$);
  if n = d then raise exception '0138: stock_zones changed (part 4)'; end if; d := n;
  execute d;
end $m$;

-- stock_zones (owner 21-12-2026, pre-launch): Lab Floor "Growing in reactors" read 3,469 pcs · 21,760.56 ct because every batch with
-- batches.status = 'growing' was counted, and 'growing' also means "between cycles" (by design). 116 of 133 such batches had no open
-- cycle (audit 21-12-2026: P1003–P1014, PE10/P00346 …); their batch_weight_now() is their last chocolate's weight, and that chocolate is
-- listed again as a chocolate (P1004 = CH_1005, 182.54 ct), so the weight was counted twice.
-- Now: "Growing in reactors" = a batch with an active open cycle (status 'running', end_at null, not deleted). A growing batch with no
-- open cycle whose last cycle made a chocolate is left out (the chocolate stands for it); one with no such chocolate (no cycle yet, or a
-- cycle ended without a chocolate) shows as "Between cycles (no open run)" so it is not lost. No row is changed.
-- Edits the live function text in exact places, stops if it has changed. Re-runnable.
do $m$
declare d text := pg_get_functiondef('stock_zones(integer)'::regprocedure); n text;
begin
  if position('Between cycles (no open run)' in d) > 0 then return; end if;
  n := replace(d, $q$    union all select 2, case when b.status = 'growing' then 'Growing in reactors' else 'Layout / Loading' end, 'batch', b.id, b.batch_no,
      case when b.status = 'growing' then batch_weight_now(b.id) else b.total_weight end, null, (select code from machines where id = b.machine_id)
      from batches b where b.status in ('loaded', 'growing') and b.deleted_at is null and b.site_id in (select sid from sites)$q$,
    $q$    union all select 2, case when b.status <> 'growing' then 'Layout / Loading' when oc.open then 'Growing in reactors' else 'Between cycles (no open run)' end,
      'batch', b.id, b.batch_no, case when b.status = 'growing' then batch_weight_now(b.id) else b.total_weight end, null, (select code from machines where id = b.machine_id)
      from batches b
      left join lateral (select exists (select 1 from cycles cy where cy.batch_id = b.id and cy.status = 'running' and cy.end_at is null and cy.deleted_at is null) open,
        (select cy.output_chocolate_id from cycles cy where cy.batch_id = b.id and cy.deleted_at is null and cy.end_at is not null
          order by cy.end_at desc limit 1) last_ch) oc on true
      where b.status in ('loaded', 'growing') and b.deleted_at is null and b.site_id in (select sid from sites)
        and (b.status <> 'growing' or oc.open or oc.last_ch is null)$q$);
  if n = d then raise exception '0140: stock_zones changed (zone 2)'; end if;
  execute n;
end $m$;

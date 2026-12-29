-- 0192 (28-12-2026): /stock shows only the four custody zones, so their sum must be the factory's stock: every piece once.
-- Before: a batch's piece out at the laser or polish was counted in the batch too; a piece back from polish was counted in the pending return
-- and in acid boiling (or again in the vault); finished seeds were in no zone. Now the most exact line wins: pending return, then laser / polish,
-- then the hold box, then the vault; a batch counts only the pieces that are not listed by themselves. No row is changed. Re-runnable.
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0192: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

select pg_temp.patch('public.stock_zones(integer)', '/* 0192 seeds */', $q$    union all select 1, 'Reserved for Laser',$q$,
$q$    union all select 1, 'Final stock', 'seed', s.id, s.seed_no, piece_ct('seed', s.id) /* 0192 seeds */, s.height, (select box_no from storage_boxes where id = s.box_id) from seeds s
      where s.status = 'finished' and s.deleted_at is null and s.site_id in (select sid from sites)
    union all select 1, 'Reserved for Laser',$q$);

select pg_temp.patch('public.stock_zones(integer)', '/* 0192 once */',
$q$  counted as (select it.*, case when it.t = 'batch' then coalesce((select total_pieces from batches where id = it.id), 0)
    when it.t = 'chocolate' then coalesce((select total_pieces from chocolates where id = it.id), 0) else 1 end n from items it),$q$,
$q$  one as (select distinct on (id) * from items /* 0192 once */ order by id, (sub like 'Return%') desc, (z in (3, 4)) desc, (sub = 'Hold box') desc, z, sub),
  apart as (select bc.batch_id, count(*)::int n, sum(coalesce(o.ct, b.total_weight / nullif(b.total_pieces, 0), 0)) ct
            from one o join batch_cells bc on coalesce(bc.seed_id, bc.block_id) = o.id and bc.held_at_cycle is null and bc.deleted_at is null
            join batches b on b.id = bc.batch_id join one ob on ob.id = b.id and ob.t = 'batch' where o.t <> 'batch' group by bc.batch_id),
  counted as (select it.z, it.sub, it.t, it.id, it.no, case when a.n > 0 then greatest(it.ct - a.ct, 0) else it.ct end ct, it.h, it.note,
      case when it.t = 'batch' then coalesce((select total_pieces from batches where id = it.id), 0) - coalesce(a.n, 0)
      when it.t = 'chocolate' then coalesce((select total_pieces from chocolates where id = it.id), 0) else 1 end n
    from one it left join apart a on a.batch_id = it.id where it.t <> 'batch' or a.n is null or a.n < (select total_pieces from batches where id = it.id)),$q$);

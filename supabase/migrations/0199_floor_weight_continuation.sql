-- 0199: floor_batch_json().weight_now takes the saved same-batch continuation weight first, like batch_weight_now() has since 0131
-- (owner 29-12-2026: PE13 P1155 still showed 55.730 ct on the floor screens after its C2 weight was saved as 55.455). One value, read only.
-- Also: PE25/P00208 (JUN01-26, ready for C4) is an imported batch; with a machine set and no cycle in 30 days floor_snapshot hides it, so
-- its machine is cleared (a cycle start sets it again). Safe to run twice.
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0199: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

select pg_temp.patch('public.floor_batch_json(uuid)', '0199 continuation',
  'a function call per batch cost ~1 ms each on prod */ coalesce((select case when',
  'a function call per batch cost ~1 ms each on prod */ coalesce(/* 0199 continuation */ (select k.total_weight from batch_continuation(b.id) k), (select case when');

update public.batches set machine_id = null
 where id = '4a92d962-ee1a-4b4b-a2a5-93e60d64e4ff' and batch_no = 'PE25/P00208' and machine_id is not null
   and not exists (select 1 from public.cycles c where c.batch_id = batches.id and c.status = 'running');

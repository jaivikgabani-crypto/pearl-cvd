-- 0188 (owner 28-12-2026): an Admin (never the owner) corrects the shut-down time before the Result is saved. admin_override already did the edit
-- (reason, old and new value in admin_overrides); added here:
--  · it may not be before the latest Resume methane, and only while the cycle waits for its Result (after that: Edit result, which recomputes it all)
--  · the floor list says who last edited it, so the receipt can say "edited by Admin"
-- The frozen deposition hours follow by themselves: trigger cycle_segments_sync moves the end of the shut-down segment in the same save.
-- Functions only, no table or row changes. Safe to run again. Run it before the app of this PR.
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0188: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.admin_override(jsonb, timestamptz)', '/* 0188 */', $q$    update cycles set shutdown_at = v_new, end_at = case when end_at is not null then v_new else end_at end where id = c.id;$q$,
$q$    if c.status <> 'running' then raise exception 'RESULT_SAVED (the result is saved: correct the end time with Edit result)'; end if;   /* 0188 */
    if exists (select 1 from cycle_segments g where g.cycle_id = c.id and g.deleted_at is null and g.seq > 1 and g.start_at >= v_new) then raise exception 'SHUTDOWN_BEFORE_RESUME (it must be after the last Resume methane)'; end if;
    update cycles set shutdown_at = v_new where id = c.id;$q$);

select pg_temp.patch('public.floor_snapshot()', '''shutdown_edit''', $q$'shutdown_note', c.shutdown_note, $q$,
$q$'shutdown_note', c.shutdown_note, 'shutdown_edit', (select jsonb_build_object('at', o.at, 'by', pe.name) from admin_overrides o left join people pe on pe.id = o.person_id where o.cycle_id = c.id and o.kind = 'shutdown_at' and (o.new_value #>> '{}')::timestamptz = c.shutdown_at order by o.at desc limit 1), $q$);

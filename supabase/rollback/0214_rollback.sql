-- Rollback of 0214: the whole-box send goes away. Jobs already issued by it are ordinary laser / polish jobs and stay.
-- Adding a piece that is already in the run is refused again (the two patched blocks are cut out of batch_pieces / batch_next).
-- box_sends (who sent which box) is KEPT; drop it by hand only if the record is not wanted.
begin;
do $$ declare d text; begin
  d := pg_get_functiondef('public.sync_apply(text,jsonb,timestamptz)'::regprocedure);
  execute replace(d, E'  if p_kind = ''vault.send'' then return box_send(p, p_at); end if;   -- 0214: a whole box to the laser or to polish\n', '');
  d := pg_get_functiondef('public.sync_required_permission(text)'::regprocedure);
  execute replace(d, $q$when 'vault.send' then '*' $q$, '');
  d := pg_get_functiondef('public.batch_pieces(jsonb,timestamptz)'::regprocedure);
  execute regexp_replace(d, '  if op = ''add'' then   -- 0214 already in the run.*?\n  end if;\n', '');
  d := pg_get_functiondef('public.batch_next(jsonb,timestamptz)'::regprocedure);
  execute regexp_replace(d, '  adds := coalesce\(\(select jsonb_agg\(y\).*?''\[\]''::jsonb\);\n', '');
end $$;
drop function if exists public.box_send(jsonb, timestamptz), public.box_send_preview(uuid, text), public.box_send_boxes(uuid), public.box_send_history(uuid), public.box_send_plan(uuid, text);
delete from public._migrations where name = '0214_box_send.sql';
commit;

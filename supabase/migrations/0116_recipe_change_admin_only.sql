-- Owner 14-12-2026: changing the recipe of a running machine is not the operator's or supervisor's right: admin and owner only.
-- recipe.change now needs admin.manage (admins always have it) instead of floor.start_cycle. Applied to the live database on 14-12-2026
-- by replacing that one line of sync_required_permission; the rest of the function is as in 0114.
do $$ declare d text := pg_get_functiondef('sync_required_permission(text)'::regprocedure); n text; begin
  n := replace(d, 'when ''recipe.change'' then ''floor.start_cycle''', 'when ''recipe.change'' then ''admin.manage''');
  if n <> d then execute n; end if;
end $$;

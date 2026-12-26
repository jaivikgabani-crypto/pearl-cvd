-- Empty the app's part of the sandbox database, object by object. Never `drop schema public cascade`: Neon keeps the
-- Data API's extension (pg_session_jwt, which brings auth.uid()) in public, and it would go with the schema.
drop schema if exists pre_import, storage cascade;
do $$
declare r record; own text := 'not exists (select 1 from pg_depend d where d.objid = %s and d.deptype = ''e'')';
begin
  for r in execute format($q$select c.oid, c.oid::regclass as name, case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end as kind
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f') and $q$ || format(own, 'c.oid') || $q$ order by c.relkind in ('v', 'm') desc, c.relkind = 'S'$q$) loop
    if exists (select 1 from pg_class where oid = r.oid) then execute format('drop %s if exists %s cascade', r.kind, r.name); end if;
  end loop;
  for r in execute 'select p.oid, p.oid::regprocedure as name from pg_proc p where p.pronamespace = ''public''::regnamespace and ' || format(own, 'p.oid') loop
    if exists (select 1 from pg_proc where oid = r.oid) then execute format('drop routine if exists %s cascade', r.name); end if;
  end loop;
  for r in execute 'select t.oid, t.oid::regtype as name from pg_type t where t.typnamespace = ''public''::regnamespace and t.typtype in (''e'', ''d'', ''r'', ''c'') and t.typrelid = 0 and ' || format(own, 't.oid') loop
    if exists (select 1 from pg_type where oid = r.oid) then execute format('drop type if exists %s cascade', r.name); end if;
  end loop;
end $$;

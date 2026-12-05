-- Pearl CVD · speed (05-12-2026): stock lists took 4–15 s (blocks 7.6 s, "all" 15 s) and the database stops a call at 8 s,
-- so Stock sometimes showed "0 found" / no counts. Cause: `site_id in (select visible_site_ids())` ran the site check once
-- PER ROW (~3 ms each × thousands of pieces). `site_id = any(array(select visible_site_ids()))` runs it once per call
-- (blocks 7.6 s → 0.04 s). Same result, so backward compatible. Rewrites every function that uses the slow form.
-- New functions: write `= any(array(select visible_site_ids()))`, not `in (select visible_site_ids())`.
do $$
declare f record; d text;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%in (select visible_site_ids())%'
  loop
    d := replace(pg_get_functiondef(f.oid), 'not in (select visible_site_ids())', '<> all(array(select visible_site_ids()))');   -- same null rules as not in
    d := replace(d, 'in (select visible_site_ids())', '= any(array(select visible_site_ids()))');
    execute d;   -- create or replace keeps owner and grants
  end loop;
end $$;

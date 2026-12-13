#!/usr/bin/env bash
# Copy the app's database from Supabase to Neon (owner 13-12-2026: database moves to Neon Launch; Supabase keeps only login
# until the new login is built). Run by the "Copy database to Neon" GitHub workflow; locally only against test databases.
#   SOURCE_DB_URL  Supabase (Session pooler) — only READ here: pg_dump, row counts
#   TARGET_DB_URL  Neon (direct, not pooled) — must be empty unless REPLACE=yes (then the copied schemas are dropped first)
# Keeps everything as it is: tables, data, functions, triggers, security rules and permissions. Ends by comparing the exact
# row count of every table on both sides and fails if any differ.
set -euo pipefail
: "${SOURCE_DB_URL:?SOURCE_DB_URL missing}" "${TARGET_DB_URL:?TARGET_DB_URL missing}"
PG=${PG_BIN:-/usr/lib/postgresql/18/bin}   # Neon project runs Postgres 18; its tools also read Supabase (17)
psql_t() { "$PG/psql" "$1" -v ON_ERROR_STOP=1 -qAtX -c "$2"; }

# Both databases must answer before anything is written (13-12-2026: a "Direct connection" Supabase string is not reachable
# from GitHub; the "Session pooler" one is)
psql_t "$SOURCE_DB_URL" "select 1" > /dev/null || { echo "Cannot reach Supabase: SUPABASE_DB_URL must be the Session pooler string (…pooler.supabase.com:5432)"; exit 1; }
psql_t "$TARGET_DB_URL" "select 1" > /dev/null || { echo "Cannot reach Neon: check NEON_DATABASE_URL (Neon → Connect, pooling off)"; exit 1; }

# schemas the app owns (pre_import only exists on some databases)
SCHEMAS=(public)
[ "$(psql_t "$SOURCE_DB_URL" "select count(*) from pg_namespace where nspname='pre_import'")" = 1 ] && SCHEMAS+=(pre_import)
echo "Schemas to copy: ${SCHEMAS[*]}"

existing=$(psql_t "$TARGET_DB_URL" "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','pre_import')")
if [ "$existing" != 0 ]; then
  if [ "${REPLACE:-}" = yes ]; then
    echo "Neon already has $existing tables: REPLACE=yes, dropping the copied schemas on Neon only"
    for s in "${SCHEMAS[@]}"; do psql_t "$TARGET_DB_URL" "drop schema if exists $s cascade"; done
    psql_t "$TARGET_DB_URL" "create schema if not exists public"
  else
    echo "Neon already has $existing tables. Nothing changed. Run again with 'replace' ticked to overwrite the Neon copy."; exit 1
  fi
fi

# What Supabase provides that Neon does not: the roles the permissions name, pgcrypto in the "extensions" schema
# (PIN checks call crypt()), and auth.uid() (the signed-in device; Supabase's own definition, read from the login token).
"$PG/psql" "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -qX <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
-- Neon's Data API (pg_session_jwt) brings its own auth.uid(), same meaning: never replace it. Only a database without the
-- Data API (a local test) gets this stand-in.
do $$ begin
  if to_regprocedure('auth.uid()') is null then
    execute $f$create function auth.uid() returns uuid language sql stable as $b$
      select nullif(coalesce(current_setting('request.jwt.claim.sub', true),
                             (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid
    $b$
    $f$;
  end if;
end $$;
SQL

args=(); for s in "${SCHEMAS[@]}"; do args+=(-n "$s"); done
echo "Reading Supabase…"
"$PG/pg_dump" "$SOURCE_DB_URL" -Fc --no-owner "${args[@]}" -f pearl-neon.dump
echo "Writing Neon…"
# public already exists on Neon: skip its CREATE SCHEMA line. Leave out what only names Supabase's own admin roles
# (supabase_admin, postgres): their "default permissions" and grants to the owner, who has every right on Neon anyway.
# Every other permission, including the many revokes, is kept as it is. One transaction: all or nothing.
"$PG/pg_restore" --list pearl-neon.dump | grep -v ' SCHEMA - public ' | grep -v ' DEFAULT ACL ' > restore.list
"$PG/pg_restore" --no-owner -L restore.list -f restore.sql pearl-neon.dump
grep -vE '^GRANT .* TO postgres;$' restore.sql > restore-neon.sql
echo "Left out $(( $(wc -l < restore.sql) - $(wc -l < restore-neon.sql) )) grant lines that name the Supabase admin role"
"$PG/psql" "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -qX --single-transaction -f restore-neon.sql > /dev/null
# switch night: the pause on Supabase (scripts/switch_pause.sql) came along in the copy; Neon must take saves
psql_t "$TARGET_DB_URL" "drop function if exists public._switch_pause() cascade"

# Exact row counts, every table, both sides
count_sql="select coalesce(string_agg(format('select %L t, count(*) n from %I.%I', n.nspname||'.'||c.relname, n.nspname, c.relname), ' union all '
  order by n.nspname, c.relname), 'select null::text t, 0 n where false') from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ($(printf "'%s'," "${SCHEMAS[@]}" | sed 's/,$//'))"
counts() { local q; q=$(psql_t "$1" "$count_sql"); psql_t "$1" "select t || ' ' || n from ($q) x order by t collate \"C\""; }
counts "$SOURCE_DB_URL" > rows-supabase.txt
counts "$TARGET_DB_URL" > rows-neon.txt
tables=$(wc -l < rows-supabase.txt); rows=$(awk '{s+=$2} END {print s+0}' rows-supabase.txt)
if diff -u rows-supabase.txt rows-neon.txt > rows-diff.txt; then
  echo "MATCH: $tables tables, $rows rows, every table has the same row count on Supabase and Neon"
else
  echo "MISMATCH (table, Supabase count / Neon count):"; cat rows-diff.txt; exit 1
fi
# note: while the app still writes to Supabase, counts can differ by the rows saved during the copy; the final copy runs
# with saving paused (see docs/neon-migration.md)

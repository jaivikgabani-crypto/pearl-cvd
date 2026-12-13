-- Switch night (owner 13-12-2026): pause saving on Supabase while the final copy to Neon runs.
-- Every app request (it carries a login, request.jwt.claims) that tries to change a public table fails as a whole,
-- so phones keep their saves in the outbox (as when offline) and send them to Neon after the switch.
-- `devices` stays writable (the app marks "last seen" on every screen). The copy itself (pg_dump) only reads.
-- Undo: drop function public._switch_pause() cascade;  (neon_copy.sh drops it on Neon after the copy)
set client_min_messages = warning;
create or replace function public._switch_pause() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then
    raise exception 'MOVING_TO_NEW_SERVER: saving is paused for a few minutes, your work is kept on this phone';
  end if;
  return null;
end $$;
do $$ declare t record; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r','p') and c.relname <> 'devices' and not c.relispartition loop
    execute format('drop trigger if exists zz_switch_pause on public.%I', t.relname);
    execute format('create trigger zz_switch_pause before insert or update or delete on public.%I for each statement execute function public._switch_pause()', t.relname);
  end loop;
end $$;
select count(*) || ' tables paused' from pg_trigger where tgname = 'zz_switch_pause';

-- 28-12-2026 (owner): new closure reason "DB Trip Auto Shut Down"
insert into public.closure_reasons (code, name)
values ('DBTASD', 'DB Trip Auto Shut Down')
on conflict (name) do update set active = true;

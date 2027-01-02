-- One-off, 02-01-2027 (owner): PE13 P1155 C3: the 01:03, 02:45 and 07:43 readings had plenum set and actual the wrong way round; now set 25 / actual 24.87 like 04:54.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  c3 uuid := 'c3a1155e-0102-4027-8103-5a0e13dec026'; three uuid[] := array['c42e948c-7bb1-4871-be83-08f510e1f3a3','401e41f5-3f41-432a-a667-04e151f43791','5da6e625-f46f-4cde-887b-340b8f536efd']::uuid[]; n int; snap text; snap2 text;
begin
  set local lock_timeout = '10s';
  select md5(string_agg(to_jsonb(x)::text,'' order by id)) into snap from readings x where id<>all(three);
  update readings set plenum_set=25, plenum=24.87 where id=any(three) and cycle_id=c3 and plenum=25 and plenum_set=24.87 and deleted_at is null
    and taken_at in ('2027-01-02 01:03+05:30','2027-01-02 02:45+05:30','2027-01-02 07:43+05:30');
  get diagnostics n = row_count; if n<>3 then raise exception 'plenum swap updated %', n; end if;
  select md5(string_agg(to_jsonb(x)::text,'' order by id)) into snap2 from readings x where id<>all(three);
  if snap is distinct from snap2 then raise exception 'CHECK another reading changed'; end if;
  if (select count(*) from readings where cycle_id=c3 and source='from_sheet' and deleted_at is null and plenum_set=25 and plenum=24.87)<>4 then raise exception 'CHECK all 4'; end if;
end $$;
commit;

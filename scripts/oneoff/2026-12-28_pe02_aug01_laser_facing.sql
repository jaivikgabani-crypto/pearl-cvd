-- 28-12-2026 (owner): the 15 pcs of PE02 AUG01-26 (P1089, LJ/0063) are at laser for facing; their seed was removed before.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);
do $$
declare n int;
begin
  update laser_jobs set processes=array['Same Ht Facing'], notes=concat_ws(' · ',notes,'for facing, seed already removed before')
   where job_no='LJ/0063' and status='issued' and processes is null and batch_id='b39f8167-1323-41d7-8424-aad5e45c4b52';
  get diagnostics n = row_count; if n<>1 then raise exception 'LJ/0063 changed'; end if;
end $$;
commit;

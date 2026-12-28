-- 28-12-2026 (owner): a lot that is under both laser and polish counts as polish only. P1016 (PE26 AUG02-26): sheet of 28-12 has all 10 at polish,
-- the app had 9 at laser (LJ/0052) + 1 at polish (PJ/0023). LJ/0052 is cancelled, the 9 go to polish on a new job. No laser weight or height is known, none is made up.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare lj uuid; bid uuid := '50843217-4bdd-492d-a069-4d891426a304'; pj uuid := gen_random_uuid();
begin
  select id into lj from laser_jobs where job_no='LJ/0052' and status='issued' and batch_id=bid;
  if lj is null or (select count(*) from laser_job_inputs where job_id=lj and status='pending')<>9 then raise exception 'LJ/0052 changed'; end if;
  perform laser_cancel(jsonb_build_object('job_id',lj,'reason','Owner 28-12-2026: all 10 pcs are at polish, keep in polish only'), now());
  perform polish_issue(jsonb_build_object('job_id',pj,'batch_id',bid,'cells','[1,2,3,4,5,6,7,8,9]'::jsonb,'side','growth','issued_to','891cdda8-5913-4bc7-a318-7a1471e432ba',
    'notes','PE26 AUG02-26 · 9 pcs from LJ/0052 · floor sheet 28-12-2026: all 10 at polish · laser result not recorded, weigh at polish'), now());
  if (select count(distinct x.piece_id) from polish_job_pieces x join polish_jobs p on p.id=x.job_id where p.batch_id=bid and p.status='issued' and p.deleted_at is null)<>10
     or exists (select 1 from laser_job_inputs where job_id=lj and status='pending') or (select status from laser_jobs where id=lj)<>'cancelled' or batch_route(bid)->>'at'<>'polish'
     or exists (select 1 from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=bid and k.status='at_laser') then raise exception 'not all 10 at polish'; end if;
end $$;
commit;

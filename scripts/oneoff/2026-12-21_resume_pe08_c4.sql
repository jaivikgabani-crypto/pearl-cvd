-- 21-12-2026 PE08/P00344 Cycle 4: resume methane at the time Sharad actually started it
-- (18:50 IST, when he picked P1121 by mistake; his 18:59 reading on C4 says "Jast start").
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);
select sync_apply_core('cycle.resume',
  jsonb_build_object('cycle_id','b9136c43-4a94-48cd-9876-de556f2ae803','at','2026-12-21 18:50:05+05:30',
                     'note','Methane started 18:50 IST (logged on P1121 by mistake, corrected 21-12-2026)'),
  now());
update cycle_stages set cycle_id = 'b9136c43-4a94-48cd-9876-de556f2ae803'
 where id in ('d8e9a607-f287-4041-b157-de5c213c3ae7','76d3a779-d2ea-420a-9bde-f0249a8c96c4') and cycle_id is null;
commit;

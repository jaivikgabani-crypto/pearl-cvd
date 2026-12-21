-- 21-12-2026 one-off (owner): PE20/P00304 (PE09 / JUN01-26) is really on Cycle 8 per the paper main sheet.
-- Cycles 4-7 ran but were never entered (backlog). Add them as zero-length completed placeholders at C3's end
-- (no weights, no hours) so the next Start is Cycle 8. Move the continuation from after_cycle 3 to 7.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$ begin
  if exists (select 1 from cycles where batch_id = 'fc40b532-b299-45c6-87a4-e9a037f5889b' and (cycle_no > 3 or status = 'running') and deleted_at is null)
    then raise exception 'P00304 already has cycles after 3 or a running cycle'; end if;
end $$;

insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at,
                   status, output_type, run_hours, start_remark, end_remark, started_by_name, ended_by_name)
select gen_random_uuid(), c.batch_id, c.machine_id, c.site_id, n, c.run_no, 'batch', c.end_at, now(), c.end_at, now(),
       'completed', 'pieces', 0, 'CUTOVER_BACKLOG 21-12-2026: cycle ran, not entered (paper sheet shows Cycle 8 next)',
       'CUTOVER_BACKLOG placeholder: no weights/hours recorded', 'backlog', 'backlog'
  from cycles c cross join generate_series(4, 7) n
 where c.batch_id = 'fc40b532-b299-45c6-87a4-e9a037f5889b' and c.cycle_no = 3 and c.deleted_at is null;

update batch_continuations set after_cycle = 7
 where batch_id = 'fc40b532-b299-45c6-87a4-e9a037f5889b' and after_cycle = 3;

update batches set notes = concat_ws(' · ', notes, 'Cycles 4-7 backlog placeholders added 21-12-2026; next is Cycle 8')
 where id = 'fc40b532-b299-45c6-87a4-e9a037f5889b';
commit;

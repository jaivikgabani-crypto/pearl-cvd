-- 0152 (23-12-2026): the machine page asked about 15 questions in three rounds, so the run story came 1.5 s after the page (owner's screen
-- recording). run_pages() gives every machine's current run in one answer, asked once when the Machines board is ready, so a machine opens
-- complete; the page still refreshes itself. Read only, runs with the caller's own rights (security invoker, same row rules as the single
-- reads in OwnerMachine.tsx fetchCore, whose names it keeps). Safe to run twice.
create or replace function public.run_pages() returns jsonb language sql stable security invoker set search_path = public as $$
  with cy as materialized (
    select m.id mid, x.*, row_number() over (partition by m.id order by (x.status = 'running') desc, x.rn) pick
      from machines m cross join lateral (
        select c.id, c.batch_id, c.cycle_no, c.run_no, c.kodllin_job_no, c.status, c.start_at, c.end_at, c.run_hours, c.avg_growth_rate, c.net_height, c.end_reason_id,
               c.avg_batch_height, c.started_by_name, c.weight_entering, c.output_weight, c.shutdown_at, c.shutdown_reason_id, c.shutdown_note, c.shutdown_by,
               row_number() over (order by c.start_at desc nulls last) rn
          from cycles c where c.machine_id = m.id and c.deleted_at is null order by c.start_at desc nulls last limit 21) x
     where m.deleted_at is null),
  cur as materialized (
    select cy.*, cycle_feed(cy.id) fd,
           (select to_jsonb(q) from (select id, completed_at, operator_name from checklist_runs k where k.machine_id = cy.mid and k.deleted_at is null and k.completed_at is not null
              and k.completed_at <= cy.start_at and k.completed_at >= cy.start_at - interval '7 days' order by k.completed_at desc limit 1) q) cl
      from cy where pick = 1),
  rd as materialized (select r.* from cur join readings r on r.cycle_id = cur.id where r.deleted_at is null),
  dr as materialized (select d.cycle_id, d.id, d.at, d.defects, d.cells, d.defect_cells, d.events, d.note, d.plan, d.plan_hours, d.person_id
                        from cur join defect_reports d on d.cycle_id = cur.id where d.deleted_at is null)
  select jsonb_build_object('who', (select coalesce(jsonb_object_agg(id, name), '{}') from people), 'reasons', (select coalesce(jsonb_object_agg(id, name), '{}') from closure_reasons), 'machines', coalesce(jsonb_agg(jsonb_build_object(
    'machine_id', cur.mid, 'cycle_id', cur.id,
    'runs', (select jsonb_agg(to_jsonb(cy) - 'mid' - 'rn' - 'pick' order by cy.rn) from cy where cy.mid = cur.mid),
    'r', (select coalesce(jsonb_agg(to_jsonb(rd) order by rd.taken_at), '[]') from rd where rd.cycle_id = cur.id),
    'dr', (select coalesce(jsonb_agg(to_jsonb(dr) - 'cycle_id' order by dr.at), '[]') from dr where dr.cycle_id = cur.id),
    'b', (select to_jsonb(q) from (select batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, deposition_area_pct, recipe_id, loaded_at
            from batches where id = cur.batch_id) q),
    'ph', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
            (select 1 o, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'cycle' and entity_id = cur.id and deleted_at is null)
            union all (select 2, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type in ('reading', 'defect_report') and deleted_at is null
              and entity_id in ((select z.id from rd z where z.cycle_id = cur.id order by z.taken_at desc limit 80) union all (select dr.id from dr where dr.cycle_id = cur.id)))
            union all (select 3, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'machine' and entity_id = cur.mid and deleted_at is null order by taken_at desc limit 8)
            union all (select 4, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'cycle_stage' and deleted_at is null
              and entity_id in (select (s->>'id')::uuid from jsonb_array_elements(cur.fd->'stages') s)) order by o) q),
    'ch', (select coalesce(jsonb_agg(jsonb_build_object('start_height', start_height)), '[]') from cycle_cell_heights where cycle_id = cur.id),
    'bc', (select coalesce(jsonb_agg(jsonb_build_object('start_height', start_height, 'released_at', released_at)), '[]') from batch_cells where batch_id = cur.batch_id and deleted_at is null),
    'lk', leak_history(p_machine => cur.mid, p_limit => 80), 'ht', heat_status(cur.id), 'fd', cur.fd, 'cl', cur.cl,
    'cs', (select coalesce(jsonb_agg(jsonb_build_object('done_by_name', done_by_name)), '[]') from checklist_run_steps where run_id = (cur.cl->>'id')::uuid and deleted_at is null),
    'recipe', (select name from recipes where id = (select recipe_id from batches where id = cur.batch_id)))), '[]'))
  from cur $$;
revoke all on function public.run_pages() from public, anon;
grant execute on function public.run_pages() to authenticated;

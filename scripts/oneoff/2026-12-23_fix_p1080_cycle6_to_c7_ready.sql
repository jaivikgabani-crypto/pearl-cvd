-- 23-12-2026: P1080 (PE27 JUL01-26) per the verified Cycle 6 Main Sheet: cycle 4 -> 6 (next = 7), started 26-09-26 16:18 IST at 115.65 ct.
-- Heights, weights, CH_1062 and the 37 cells unchanged. No other batch, running cycle or open job touched. Runs as Deenanath.
-- cycles has no start-height or moly column: start height 3.10 and the moly stack go in start_remark.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p1080 uuid := '5e803ae3-4778-46b6-9dd6-8e6c36a6aee4';
  cyc cycles; ch chocolates; before_h text; before_w numeric; others text; laser_before text; polish_before text;
begin
  select * into cyc from cycles where batch_id = p1080 and deleted_at is null;
  select * into ch from chocolates where chocolate_no = 'CH_1062' and deleted_at is null;
  if (select count(*) from cycles where batch_id = p1080 and deleted_at is null) <> 1 or cyc.cycle_no <> 4 or cyc.status <> 'completed'
     or cyc.machine_id <> (select id from machines where code = 'PE24') or cyc.output_chocolate_id is distinct from ch.id or coalesce(cyc.is_final, false)
     then raise exception 'P1080 is not the single completed cycle 4 on PE24 -> CH_1062'; end if;
  if exists (select 1 from cycle_segments where cycle_id = cyc.id) then raise exception 'cycle has segments'; end if;
  select batch_now_heights(p1080)::text, batch_weight_now(p1080) into before_h, before_w;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into others from cycles c where c.id <> cyc.id;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  update cycles set cycle_no = 6,
         start_at = '2026-09-26 16:18:00+05:30',
         weight_entering = 115.65,
         start_remark = 'Cycle 6 Main Sheet: start 115.65 ct, avg 3.10 mm · Moly 4.0mm Flat 80Ø + 4.0/0.5(50) 64Ø',
         end_remark = 'CUTOVER_BACKLOG: C1-C2 on PE27 & C3 on PE24 in Kodllin PE27/P00228 (C4-C5 not logged); C6 per verified Main Sheet: 26-09-26 16:18 -> 09-10-26, 115.65 -> 218.55 ct, 5.09 mm; 2x O-ring change downtime; then sliced into P1132 (63.47 ct) + P1080 SEED-SIDE GROWING (101.775 ct / 2.7454 mm)'
   where id = cyc.id;
  update batches set seed_make = coalesce(seed_make, 'MSU') where id = p1080;

  -- checks before commit
  if batch_now_heights(p1080)::text is distinct from before_h or batch_weight_now(p1080) <> before_w then raise exception 'prefill changed'; end if;
  if (select seed_size || '/' || holder_size || '/' || total_pieces from batches where id = p1080) <> '10/80/37'
     or (select count(*) from batch_cells where batch_id = p1080 and held_at_cycle is null and deleted_at is null) <> 37 then raise exception 'batch shape changed'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.id <> cyc.id) is distinct from others then raise exception 'another cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;

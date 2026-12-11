-- 0104 (11-12-2026, prod logs): the dashboard ran the whole floor_snapshot() (every machine and batch, with cells, route, heights)
-- only to count the waiting batches. The dashboard page opens with 5-7 calls at once on a small shared-CPU database, and calls that
-- take 75 ms alone took ~1 s in those bursts. Now the count uses the same conditions as floor_snapshot's 'batches' list without
-- building it. Prod copy: dashboard(30) 338 -> 50 ms, output identical. Rest of the function unchanged (copied from the live definition).
CREATE OR REPLACE FUNCTION public.dashboard(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_d int := least(greatest(coalesce(p_days, 30), 1), 366); v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 366));
        v_sites uuid[] := array(select visible_site_ids()); laser_h numeric;
begin
  if not can('reports.view') then raise exception 'NOT_ALLOWED: dashboard'; end if;
  laser_h := coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24);
  return jsonb_build_object(
    'server_time', now(), 'days', v_d, 'since', v_since,
    'now', jsonb_build_object(
      'machines', (select jsonb_object_agg(state, n) from (select ms.state::text state, count(*) n from machine_state ms join machines m on m.id = ms.machine_id
                    where m.site_id = any(v_sites) and m.deleted_at is null and m.status = 'active' group by 1) x),
      'batches_waiting', (select count(*) from batches b where b.status in ('loaded','growing') and b.deleted_at is null and b.site_id = any(v_sites)
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  and (b.kodllin_id is null or b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))),   -- same list as Batches (floor_snapshot 'batches'), counted without building it
      'laser_jobs', (select count(distinct j.id) from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.site_id = any(v_sites) and i.status = 'pending'),
      'laser_late', (select count(distinct j.id) from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.site_id = any(v_sites) and i.status = 'pending'
                    and j.issued_at < now() - make_interval(hours => laser_h::int)),
      'polish_jobs', (select count(*) from polish_jobs where site_id = any(v_sites) and status = 'issued'),
      'polish_late', (select count(*) from polish_jobs where site_id = any(v_sites) and status = 'issued' and issued_at < now() - interval '24 hours'),
      'hold', (select count(*) from batch_cells bc join batches b on b.id = bc.batch_id where bc.held_at_cycle is not null and bc.released_at is null
                    and b.deleted_at is null and b.site_id = any(v_sites)),
      'finished', (select count(*) from (select id from seeds where status = 'finished' and site_id = any(v_sites) union all select id from blocks where status = 'finished' and site_id = any(v_sites)) f),
      'finished_ct', (select coalesce(sum(w), 0) from (select weight w from seeds where status = 'finished' and site_id = any(v_sites) union all select weight from blocks where status = 'finished' and site_id = any(v_sites)) f)),
    'output', (select jsonb_build_object('cycles', count(*), 'run_hours', round(coalesce(sum(run_hours), 0), 1),
                 'growth_rate', round(avg(avg_growth_rate) filter (where avg_growth_rate > 0), 2), 'mkb', round(avg(mkb_pct) filter (where mkb_pct > 0), 2),
                 'net_weight', round(coalesce(sum(net_weight) filter (where net_weight > 0), 0), 2), 'final_cycles', count(*) filter (where is_final))
               from cycles where status = 'completed' and end_at >= v_since and site_id = any(v_sites) and deleted_at is null),
    'running_now', (select count(*) from cycles where status = 'running' and site_id = any(v_sites) and deleted_at is null),
    'per_day', coalesce((select jsonb_agg(jsonb_build_object('day', g.day, 'cycles', coalesce(x.n, 0), 'net_weight', coalesce(x.w, 0), 'growth_rate', x.r) order by g.day)
               from generate_series((now() at time zone 'Asia/Kolkata')::date - (v_d - 1), (now() at time zone 'Asia/Kolkata')::date, interval '1 day') g(day)
               left join (select (end_at at time zone 'Asia/Kolkata')::date dd, count(*) n, round(sum(net_weight) filter (where net_weight > 0), 2) w,
                                 round(avg(avg_growth_rate) filter (where avg_growth_rate > 0), 2) r
                            from cycles where status = 'completed' and end_at >= v_since and site_id = any(v_sites) and deleted_at is null group by 1) x on x.dd = g.day::date), '[]'::jsonb),
    'machines', coalesce((select jsonb_agg(row_to_json(m) order by m.code) from (
        select mc.code, ms.state::text state,
          (select count(*) from cycles c where c.machine_id = mc.id and c.status = 'completed' and c.end_at >= v_since and c.deleted_at is null) cycles,
          (select round(avg(avg_growth_rate) filter (where avg_growth_rate > 0), 2) from cycles c where c.machine_id = mc.id and c.status = 'completed' and c.end_at >= v_since and c.deleted_at is null) growth_rate,
          (select round(avg(mkb_pct) filter (where mkb_pct > 0), 2) from cycles c where c.machine_id = mc.id and c.status = 'completed' and c.end_at >= v_since and c.deleted_at is null) mkb,
          (select round(coalesce(sum(net_weight) filter (where net_weight > 0), 0), 2) from cycles c where c.machine_id = mc.id and c.status = 'completed' and c.end_at >= v_since and c.deleted_at is null) net_weight,
          -- machine use: hours a cycle was running inside the period / hours in the period
          (select round(100 * coalesce(sum(extract(epoch from (least(coalesce(c.end_at, now()), now()) - greatest(c.start_at, v_since)))), 0) / 3600 / (v_d * 24), 1)
             from cycles c where c.machine_id = mc.id and c.deleted_at is null and c.start_at < now() and coalesce(c.end_at, now()) > v_since) use_pct
        from machines mc left join machine_state ms on ms.machine_id = mc.id
        where mc.site_id = any(v_sites) and mc.deleted_at is null and mc.status = 'active' and mc.code !~ '^TST') m), '[]'::jsonb),
    'end_reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', coalesce(r.name, 'Not given'), 'n', x.n) order by x.n desc) from
        (select end_reason_id, count(*) n from cycles where status = 'completed' and end_at >= v_since and site_id = any(v_sites) and deleted_at is null group by 1) x
        left join closure_reasons r on r.id = x.end_reason_id), '[]'::jsonb),
    'downtime', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'hours', round(h, 1), 'times', n) order by h desc) from (
        select coalesce(nullif(trim(l.reason), ''), 'Not given') reason, count(*) n,
               sum(extract(epoch from (least(coalesce(l.until, now()), now()) - greatest(l.at, v_since))) / 3600) h
          from (select x.*, lead(x.at) over (partition by x.machine_id order by x.at, x.id) until from machine_state_log x) l
          join machines m on m.id = l.machine_id
         where l.to_state = 'down' and m.site_id = any(v_sites) and coalesce(l.until, now()) > v_since and m.code !~ '^TST'
         group by 1) z where h > 0), '[]'::jsonb),
    'issued', (select jsonb_build_object('issues', count(*), 'pieces', coalesce(sum(total_pieces), 0), 'weight', round(coalesce(sum(total_weight), 0), 2))
               from owner_issues where status <> 'cancelled' and issued_at >= v_since and site_id = any(v_sites) and deleted_at is null),
    'stock', jsonb_build_object(
      'seeds', (select jsonb_build_object('n', count(*), 'ct', round(coalesce(sum(weight), 0), 2)) from seeds where status = 'available' and site_id = any(v_sites)),
      'blocks', (select jsonb_build_object('n', count(*), 'ct', round(coalesce(sum(weight), 0), 2)) from blocks where status = 'available' and site_id = any(v_sites)),
      'chocolates', (select jsonb_build_object('n', count(*), 'ct', round(coalesce(sum(coalesce(current_weight, weight)), 0), 2)) from chocolates where status = 'available' and site_id = any(v_sites))));
end $function$

;

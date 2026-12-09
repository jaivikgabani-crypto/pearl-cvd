-- Owner insights (owner 09-12-2026): "the owner should be able to monitor the total process and the work inside the
-- company, analyse all metrics and interpret them, to help decision making".
-- One read-only call: this period against the one before it, where machine time goes, how long pieces wait at each
-- stage, laser loss and turnaround, and who did what. The app turns it into plain sentences (src/lib/insights.ts).
create or replace function public.owner_insights(p_days int default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_d int := least(greatest(coalesce(p_days, 7), 1), 180);
        v_now timestamptz := now();
        v_since timestamptz; v_prev timestamptz;
        v_sites uuid[] := array(select visible_site_ids());
begin
  if not can('reports.view') then raise exception 'NOT_ALLOWED: insights'; end if;
  v_since := v_now - make_interval(days => v_d); v_prev := v_since - make_interval(days => v_d);
  return jsonb_build_object(
    'days', v_d, 'server_time', v_now,
    -- the same numbers for this period (cur) and the one before (prev)
    'periods', (select jsonb_object_agg(p.k, jsonb_build_object(
        'cycles', (select count(*) from cycles c where c.status = 'completed' and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'final_cycles', (select count(*) from cycles c where c.status = 'completed' and c.is_final and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'net_weight', (select round(coalesce(sum(net_weight) filter (where net_weight > 0), 0), 2) from cycles c where c.status = 'completed' and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'growth_rate', (select round(avg(avg_growth_rate) filter (where avg_growth_rate > 0), 2) from cycles c where c.status = 'completed' and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'mkb', (select round(avg(mkb_pct) filter (where mkb_pct > 0), 2) from cycles c where c.status = 'completed' and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'cycle_hours', (select round(avg(run_hours) filter (where run_hours > 0), 1) from cycles c where c.status = 'completed' and c.end_at >= p.a and c.end_at < p.b and c.site_id = any(v_sites) and c.deleted_at is null),
        'laser_jobs', (select count(*) from laser_jobs j where j.received_at >= p.a and j.received_at < p.b and j.site_id = any(v_sites) and j.deleted_at is null),
        'laser_in', (select round(coalesce(sum(input_weight) filter (where input_weight > 0 and output_weight > 0), 0), 2) from laser_jobs j where j.received_at >= p.a and j.received_at < p.b and j.site_id = any(v_sites) and j.deleted_at is null),
        'laser_out', (select round(coalesce(sum(output_weight) filter (where input_weight > 0 and output_weight > 0), 0), 2) from laser_jobs j where j.received_at >= p.a and j.received_at < p.b and j.site_id = any(v_sites) and j.deleted_at is null),
        'laser_hours', (select round(avg(extract(epoch from (received_at - issued_at)) / 3600)::numeric, 1) from laser_jobs j where j.received_at >= p.a and j.received_at < p.b and j.received_at > j.issued_at and j.site_id = any(v_sites) and j.deleted_at is null),
        'polish_jobs', (select count(*) from polish_jobs j where j.received_at >= p.a and j.received_at < p.b and j.site_id = any(v_sites) and j.deleted_at is null),
        'polish_hours', (select round(avg(extract(epoch from (received_at - issued_at)) / 3600)::numeric, 1) from polish_jobs j where j.received_at >= p.a and j.received_at < p.b and j.received_at > j.issued_at and j.site_id = any(v_sites) and j.deleted_at is null),
        'issued_pieces', (select coalesce(sum(total_pieces), 0) from owner_issues o where o.status <> 'cancelled' and o.issued_at >= p.a and o.issued_at < p.b and o.site_id = any(v_sites) and o.deleted_at is null),
        'issued_weight', (select round(coalesce(sum(total_weight), 0), 2) from owner_issues o where o.status <> 'cancelled' and o.issued_at >= p.a and o.issued_at < p.b and o.site_id = any(v_sites) and o.deleted_at is null),
        'purchased_ct', (select round(coalesce(sum(s.weight), 0), 2) from seeds s join piece_events e on e.piece_type = 'seed' and e.piece_id = s.id and e.event_type = 'purchased'
                          where e.at >= p.a and e.at < p.b and s.site_id = any(v_sites)),
        -- hours of machine time in each state, all active machines (running, waiting to start, cleaning, down ...)
        'machine_hours', (select coalesce(jsonb_object_agg(st, round(h::numeric, 1)), '{}'::jsonb) from (
            select l.to_state::text st, sum(extract(epoch from (least(coalesce(l.until, v_now), p.b) - greatest(l.at, p.a))) / 3600) h
              from (select x.machine_id, x.to_state, x.at, lead(x.at) over (partition by x.machine_id order by x.at, x.n) until
                      from (select machine_id, to_state, at, id n from machine_state_log
                            -- a machine with no change logged yet: its present state, since when it is in it
                            union all select ms.machine_id, ms.state, coalesce(ms.since, '-infinity'::timestamptz), 0 from machine_state ms
                             where not exists (select 1 from machine_state_log g where g.machine_id = ms.machine_id)) x) l
              join machines m on m.id = l.machine_id
             where m.site_id = any(v_sites) and m.deleted_at is null and m.status = 'active' and m.code !~ '^TST'
               and l.at < p.b and coalesce(l.until, v_now) > p.a
             group by 1) z where h > 0),
        'machines', (select count(*) from machines m where m.site_id = any(v_sites) and m.deleted_at is null and m.status = 'active' and m.code !~ '^TST')))
      from (values ('cur', v_since, v_now), ('prev', v_prev, v_since)) p(k, a, b)),
    -- what is waiting right now and since how long (hours): the oldest and the average per stage
    'waiting', jsonb_build_object(
      'to_start', (select jsonb_build_object('n', count(*), 'avg_h', round(avg(extract(epoch from (v_now - ms.since)) / 3600)::numeric, 1), 'max_h', round(max(extract(epoch from (v_now - ms.since)) / 3600)::numeric, 1),
                     'items', coalesce(jsonb_agg(m.code order by ms.since), '[]'::jsonb))
                     from machine_state ms join machines m on m.id = ms.machine_id
                    where m.site_id = any(v_sites) and m.deleted_at is null and m.status = 'active' and (ms.state = 'loaded' or (ms.state = 'available' and ms.batch_id is not null))),
      'idle', (select jsonb_build_object('n', count(*), 'avg_h', round(avg(extract(epoch from (v_now - ms.since)) / 3600)::numeric, 1), 'max_h', round(max(extract(epoch from (v_now - ms.since)) / 3600)::numeric, 1),
                     'items', coalesce(jsonb_agg(m.code order by ms.since), '[]'::jsonb))
                     from machine_state ms join machines m on m.id = ms.machine_id
                    where m.site_id = any(v_sites) and m.deleted_at is null and m.status = 'active' and m.code !~ '^TST' and ms.state in ('available', 'prep_needed', 'cleaning') and ms.batch_id is null),
      'at_laser', (select jsonb_build_object('n', count(distinct i.id), 'avg_h', round(avg(extract(epoch from (v_now - j.issued_at)) / 3600)::numeric, 1), 'max_h', round(max(extract(epoch from (v_now - j.issued_at)) / 3600)::numeric, 1))
                     from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.status = 'pending' and j.site_id = any(v_sites) and j.deleted_at is null),
      'at_polish', (select jsonb_build_object('n', count(*), 'avg_h', round(avg(extract(epoch from (v_now - j.issued_at)) / 3600)::numeric, 1), 'max_h', round(max(extract(epoch from (v_now - j.issued_at)) / 3600)::numeric, 1))
                     from polish_jobs j where j.status = 'issued' and j.site_id = any(v_sites) and j.deleted_at is null),
      'finished', (select jsonb_build_object('n', count(*), 'ct', round(coalesce(sum(w), 0), 2), 'avg_h', round(avg(extract(epoch from (v_now - t)) / 3600)::numeric, 1), 'max_h', round(max(extract(epoch from (v_now - t)) / 3600)::numeric, 1))
                     from (select x.weight w, (select max(e.at) from piece_events e where e.piece_id = x.id) t
                             from (select id, weight from seeds where status = 'finished' and site_id = any(v_sites)
                                   union all select id, weight from blocks where status = 'finished' and site_id = any(v_sites)) x) f),
      'hold', (select jsonb_build_object('n', count(*)) from batch_cells bc join batches b on b.id = bc.batch_id
                where bc.held_at_cycle is not null and bc.released_at is null and b.deleted_at is null and b.site_id = any(v_sites))),
    -- who did what in this period: every entry the server accepted, by the person who made it
    'team', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'role', t.role, 'total', t.total, 'last_at', t.last_at, 'kinds', t.kinds) order by t.total desc) from (
        select p.name, p.role::text role, sum(k.n)::int total, max(k.last_at) last_at, jsonb_object_agg(k.kind, k.n) kinds
          from (select ps.person_id, si.kind, count(*) n, max(si.device_time) last_at
                  from sync_inbox si join person_sessions ps on ps.id = si.person_session_id
                 where si.status = 'applied' and si.device_time >= v_since and si.kind not like 'person_session.%'
                 group by 1, 2) k
          join people p on p.id = k.person_id
         group by p.id, p.name, p.role) t), '[]'::jsonb)
  );
end $$;
revoke all on function public.owner_insights(int) from public;
grant execute on function public.owner_insights(int) to authenticated;

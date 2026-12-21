-- Owner Laser / Polish efficiency (owner 20-12-2026, pre-launch): cards per operator instead of the 8-column table.
--  · turnaround: a job whose receive is before its handover start (clock / back-dated) is left out (showed "-0.7 h")
--  · jobs issued to the owner (test jobs, e.g. LJ/0038 120 → 10 ct = 91.67 % loss) are left out, like trial batches
--  · laser ct loss % only on received jobs with both the issue and the receive weight; polish H loss only on pieces with both heights
--  · each row also sends the sums (ta_sum_h/ta_n, loss_ct/base_ct, h_sum/h_n) so a card can add its processes up correctly,
--    pending jobs and overdue_48 (> 48 h); top level: machines (L01–L14 / G01–G07 busy or free) and the roster (settings 'station_roster')
-- The roster is data in settings (shift day / night / on_leave), editable without a release. Re-runnable.
insert into settings(key, value, updated_at) values ('station_roster', $j${
  "laser": [{"name": "Jayesh", "label": "Jay (Jayesh)", "shift": "day"}, {"name": "Piyush", "shift": "night"}, {"name": "Nihar", "shift": "on_leave"}],
  "polish": [{"name": "Satyaban", "shift": "day", "note": "G01–G07"}]}$j$::jsonb, now())
on conflict (key) do nothing;

create or replace function station_efficiency(p_station text, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365))); alert numeric := coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24);
  roster jsonb := (select value from settings where key = 'station_roster');
begin
  if not coalesce((select is_owner or role = 'admin' from people where id = current_person_id()), false) then raise exception 'NOT_ALLOWED (owner view)'; end if;
  if p_station = 'laser' then
    return jsonb_build_object('station', 'laser', 'days', p_days, 'alert_hours', alert, 'roster', coalesce(roster->'laser', '[]'::jsonb),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'name', m.name, 'busy', exists (select 1 from laser_jobs j where j.machine_id = m.id and j.deleted_at is null
          and j.status in ('issued', 'partly_received'))) order by m.sort_order, m.code) from laser_machines m where m.active), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, pa.name, '?'), 'outside', j.issued_to_party is not null, 'process', coalesce(array_to_string(j.processes, ' + '), j.operation),
        'jobs', count(*), 'done', count(*) filter (where j.status = 'received'),
        'pending', count(*) filter (where j.status in ('issued', 'partly_received')),
        'turnaround_h', round(avg(t.ta_h) filter (where t.ta_h is not null)::numeric, 1),
        'ta_sum_h', round(coalesce(sum(t.ta_h), 0)::numeric, 2), 'ta_n', count(t.ta_h),
        'loss_pct', round(sum(t.loss) * 100 / nullif(sum(t.base), 0), 2), 'loss_ct', round(coalesce(sum(t.loss), 0), 4), 'base_ct', round(coalesce(sum(t.base), 0), 4),
        'height_loss_mm', (select round(avg(jnum(h, 'pre') - jnum(h, 'post')), 3) from laser_outputs o, jsonb_array_elements(o.heights) h where o.job_id = any(array_agg(j.id)) and jnum(h, 'pre') is not null and jnum(h, 'post') is not null),
        'hold_reject_pct', (select round(sum(o.piece_count) filter (where o.dest in ('hold', 'reject')) * 100.0 / nullif(sum(o.piece_count), 0), 1) from laser_outputs o where o.job_id = any(array_agg(j.id))),
        'overdue', count(*) filter (where j.status in ('issued', 'partly_received') and j.issued_at < now() - make_interval(hours => alert::int)),
        'overdue_48', count(*) filter (where j.status in ('issued', 'partly_received') and j.issued_at < now() - interval '48 hours'),
        'wip_ct', round(coalesce(sum(j.input_weight) filter (where j.status in ('issued', 'partly_received')), 0), 3),
        'wip_age_h', round(avg(extract(epoch from (now() - handover_start(j.id, j.issued_at))) / 3600) filter (where j.status in ('issued', 'partly_received'))::numeric, 1)) x
      from laser_jobs j left join people pe on pe.id = j.issued_to_person left join parties pa on pa.id = j.issued_to_party
      cross join lateral (select
          case when j.status = 'received' and j.received_at >= handover_start(j.id, j.issued_at) then extract(epoch from (j.received_at - handover_start(j.id, j.issued_at))) / 3600 end ta_h,
          case when j.status = 'received' and j.input_weight > 0 and j.output_weight is not null then j.input_weight - j.output_weight end loss,
          case when j.status = 'received' and j.input_weight > 0 and j.output_weight is not null then j.input_weight end base) t
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status in ('issued', 'partly_received'))
        and not coalesce((select is_trial from batches where id = j.batch_id), false) and not coalesce(pe.is_owner, false)
      group by coalesce(pe.name, pa.name, '?'), j.issued_to_party is not null, coalesce(array_to_string(j.processes, ' + '), j.operation)) s(x)), '[]'::jsonb));
  elsif p_station = 'polish' then
    return jsonb_build_object('station', 'polish', 'days', p_days, 'alert_hours', 24, 'roster', coalesce(roster->'polish', '[]'::jsonb),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'busy', exists (select 1 from polish_jobs j where j.ghanti_id = g.id and j.deleted_at is null
          and j.status = 'issued')) order by g.sort_order, g.code) from polish_ghantis g where g.active), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, '?'), 'process', coalesce(g.code || ' ' || g.name, polish_side_label(j.side)),
        'jobs', count(distinct j.id), 'done', count(distinct j.id) filter (where j.status = 'received'),
        'pending', count(distinct j.id) filter (where j.status = 'issued'),
        'turnaround_h', round(avg(t.ta_h) filter (where t.first and t.ta_h is not null)::numeric, 1),
        'ta_sum_h', round(coalesce(sum(t.ta_h) filter (where t.first), 0)::numeric, 2), 'ta_n', count(*) filter (where t.first and t.ta_h is not null),
        'loss_pct', null,
        'height_loss_mm', round(avg(t.hl) filter (where t.hl is not null), 3), 'h_sum', round(coalesce(sum(t.hl), 0), 4), 'h_n', count(t.hl),
        'hold_reject_pct', round(count(*) filter (where pp.held) * 100.0 / nullif(count(pp.id), 0), 1),
        'overdue', count(distinct j.id) filter (where j.status = 'issued' and j.issued_at < now() - interval '24 hours'),
        'overdue_48', count(distinct j.id) filter (where j.status = 'issued' and j.issued_at < now() - interval '48 hours'),
        'wip_ct', null, 'wip_pcs', count(pp.id) filter (where j.status = 'issued'),
        'wip_age_h', round((avg(extract(epoch from (now() - handover_start(j.id, j.issued_at))) / 3600) filter (where j.status = 'issued'))::numeric, 1),
        'acid_pending', count(distinct j.id) filter (where j.acid_status = 'pending')) x
      from polish_jobs j left join polish_job_pieces pp on pp.job_id = j.id left join people pe on pe.id = j.issued_to left join polish_ghantis g on g.id = j.ghanti_id
      cross join lateral (select
          case when j.status = 'received' and j.received_at >= handover_start(j.id, j.issued_at) then extract(epoch from (j.received_at - handover_start(j.id, j.issued_at))) / 3600 end ta_h,
          -- one turnaround per job in the sums (a job has many pieces)
          pp.id is null or pp.id = (select min(x.id::text)::uuid from polish_job_pieces x where x.job_id = j.id) first,
          case when not coalesce(pp.held, false) and coalesce(pp.pre_polish_h, pp.height_before) is not null and pp.height_after is not null
            then coalesce(pp.pre_polish_h, pp.height_before) - pp.height_after end hl) t
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status = 'issued')
        and not coalesce((select is_trial from batches where id = j.batch_id), false) and not coalesce(pe.is_owner, false)
      group by coalesce(pe.name, '?'), coalesce(g.code || ' ' || g.name, polish_side_label(j.side))) s(x)), '[]'::jsonb));
  end if;
  raise exception 'UNKNOWN_STATION';
end $$;

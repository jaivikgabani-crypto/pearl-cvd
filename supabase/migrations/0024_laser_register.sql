-- Owner 02-12-2026 (photo of the Lab ↔ Laser register book): Date & time · Lot no & total pcs · Process (Separate, Side DLC, Facing, Fusing, Final)
-- · Laser (takes, signs) · Lab (hands over, signs) · Laser (returns) · Lab (receives back, date & time, sometimes part of the lot).
-- Two PIN signatures each way: issue = lab person (issued_by) + laser person taking it (taken_by); receive = laser person returning (returned_by)
-- + lab person receiving (received_by).
alter table laser_jobs add column if not exists processes text[], add column if not exists taken_by uuid references people(id);
alter table laser_job_inputs add column if not exists returned_by uuid references people(id), add column if not exists received_by uuid references people(id);

alter function laser_issue(jsonb, timestamptz) rename to laser_issue_core;
create or replace function laser_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := laser_issue_core(p, p_at);
begin
  update laser_jobs set processes = coalesce(array(select jsonb_array_elements_text(p->'processes')), processes),
         taken_by = coalesce(nullif(p->>'taken_by', '')::uuid, taken_by)
   where id = (p->>'job_id')::uuid and (p ? 'processes' or p ? 'taken_by');
  return r;
end $$;

-- receive: who returned it (laser) and who received it (lab = the signed-in person)
create or replace function laser_mark_return(p jsonb, p_inputs uuid[]) returns void language sql security definer set search_path = public as $$
  update laser_job_inputs set returned_by = coalesce(nullif(p->>'returned_by', '')::uuid, returned_by), received_by = coalesce(current_person_id(), received_by)
   where job_id = (p->>'job_id')::uuid and id = any(p_inputs) $$;
alter function laser_receive_facing(jsonb, timestamptz) rename to laser_receive_facing_core;
create or replace function laser_receive_facing(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := laser_receive_facing_core(p, p_at);
begin perform laser_mark_return(p, array(select (x->>'input_id')::uuid from jsonb_array_elements(p->'rows') x)); return r; end $$;
alter function laser_receive_pkt_chocolate(jsonb, timestamptz) rename to laser_receive_pkt_chocolate_core;
create or replace function laser_receive_pkt_chocolate(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := laser_receive_pkt_chocolate_core(p, p_at);
begin perform laser_mark_return(p, array[(p->>'input_id')::uuid]); return r; end $$;
alter function laser_receive_pkt_block(jsonb, timestamptz) rename to laser_receive_pkt_block_core;
create or replace function laser_receive_pkt_block(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := laser_receive_pkt_block_core(p, p_at);
begin perform laser_mark_return(p, array[(p->>'input_id')::uuid]); return r; end $$;
revoke all on function laser_issue_core(jsonb, timestamptz), laser_issue(jsonb, timestamptz), laser_mark_return(jsonb, uuid[]),
  laser_receive_facing_core(jsonb, timestamptz), laser_receive_facing(jsonb, timestamptz), laser_receive_pkt_chocolate_core(jsonb, timestamptz), laser_receive_pkt_chocolate(jsonb, timestamptz),
  laser_receive_pkt_block_core(jsonb, timestamptz), laser_receive_pkt_block(jsonb, timestamptz) from public, anon, authenticated;

-- the register book, newest first: one row per job, its lot(s) and both signatures each way
create or replace function laser_register(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('laser.view') or can('reports.view')) then raise exception 'NOT_ALLOWED: laser'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', j.id, 'job_no', j.job_no, 'issued_at', j.issued_at, 'operation', j.operation, 'processes', to_jsonb(j.processes), 'status', j.status,
      'lab_out', (select name from people where id = j.issued_by), 'laser_in', coalesce((select name from people where id = j.taken_by), (select name from parties where id = j.issued_to_party)),
      'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)), 'outside', j.issued_to_party is not null,
      'pcs', (select count(*) from laser_job_inputs i where i.job_id = j.id),
      'lots', (select jsonb_agg(jsonb_build_object('piece_no', i.piece_no, 'piece_type', i.piece_type, 'status', i.status, 'received_at', i.received_at,
                 'lot', case when i.piece_type = 'chocolate' then (select coalesce(c.run_no, c.kodllin_job_no, b.batch_no) from chocolates ch join batches b on b.id = ch.batch_id
                                                                    left join cycles c on c.output_chocolate_id = ch.id where ch.id = i.piece_id limit 1) end,
                 'lot_pcs', case when i.piece_type = 'chocolate' then (select count(*) from chocolates ch join batch_cells bc on bc.batch_id = ch.batch_id where ch.id = i.piece_id) end,
                 'laser_out', (select name from people where id = i.returned_by), 'lab_in', (select name from people where id = i.received_by)) order by i.piece_no)
               from laser_job_inputs i where i.job_id = j.id)
    ) order by j.issued_at desc) from laser_jobs j
    where j.site_id in (select visible_site_ids()) and j.issued_at > now() - make_interval(days => greatest(1, least(p_days, 400)))), '[]'::jsonb);
end $$;
revoke all on function laser_register(int) from public, anon;
grant execute on function laser_register(int) to authenticated;

-- Delivery challan for job work (owner 09-12-2026: "if stock is issued for process, an option to print a challan").
-- Read-only: everything one printed challan needs for laser or polish jobs — company, job / challan number, date,
-- sent to (person, or outside party with mobile, address, GSTIN), who gave and who took, process, and every piece.
-- Several jobs at once (one polish issue makes one job per batch). Jobs not yet on the server are simply missing.
create or replace function public.process_challan(p_type text, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('laser.view') or can('polish.work') or can('stock.view')) then raise exception 'NOT_ALLOWED: challan'; end if;
  if p_type not in ('laser', 'polish') then raise exception 'BAD_TYPE: %', p_type; end if;
  return jsonb_build_object(
    'type', p_type,
    'site', (select jsonb_build_object('name', st.name, 'company', co.legal_name, 'address', co.address, 'gstin', co.gstin)
               from sites st left join companies co on co.id = st.company_id
              where st.id = any(v_sites) order by st.code limit 1),
    'jobs', case when p_type = 'laser' then coalesce((select jsonb_agg(jsonb_build_object(
          'id', j.id, 'job_no', j.job_no, 'challan_no', j.challan_no, 'issued_at', j.issued_at, 'status', j.status,
          'process', case j.operation when 'pkt' then 'PKT (packet cutting)' when 'facing' then 'Facing' else j.operation end || coalesce(' · ' || array_to_string(j.processes, ', '), ''),
          'outside', j.issued_to_party is not null,
          'to', coalesce((select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin) from parties pa where pa.id = j.issued_to_party),
                         (select jsonb_build_object('name', pe.name) from people pe where pe.id = j.issued_to_person)),
          'issued_by', (select name from people where id = j.issued_by), 'taken_by', (select name from people where id = j.taken_by),
          'rate', j.rate, 'rate_basis', j.rate_basis, 'notes', j.notes,
          'batch_no', (select batch_no from batches where id = j.batch_id),
          'pieces', coalesce((select jsonb_agg(jsonb_build_object('piece_no', i.piece_no, 'type', i.piece_type, 'weight', i.issue_weight,
                       'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height, 'status', i.status) order by i.piece_no)
                       from laser_job_inputs i where i.job_id = j.id and i.deleted_at is null), '[]'::jsonb)) order by j.issued_at)
        from laser_jobs j where j.id = any(p_ids) and j.site_id = any(v_sites) and j.deleted_at is null), '[]'::jsonb)
      else coalesce((select jsonb_agg(jsonb_build_object(
          'id', j.id, 'job_no', j.job_no, 'challan_no', null, 'issued_at', j.issued_at, 'status', j.status,
          'process', 'Polish · ' || case j.side when 'seed' then 'seed side' when 'both' then 'both sides' else 'growth side' end,
          'outside', false,
          'to', (select jsonb_build_object('name', pe.name) from people pe where pe.id = j.issued_to),
          'issued_by', (select name from people where id = j.issued_by), 'taken_by', (select name from people where id = j.issued_to),
          'rate', null, 'rate_basis', null, 'notes', j.notes,
          'batch_no', (select batch_no from batches where id = j.batch_id),
          'pieces', coalesce((select jsonb_agg(jsonb_build_object('piece_no', p.piece_no, 'type', p.piece_type, 'cell_no', p.cell_no,
                       'side', coalesce(p.side, j.side), 'weight', coalesce(s.weight, b.weight), 'length', coalesce(s.length, b.length),
                       'width', coalesce(s.width, b.width), 'height', coalesce(p.height_before, s.height, b.height)) order by p.cell_no, p.piece_no)
                       from polish_job_pieces p
                       left join seeds s on p.piece_type = 'seed' and s.id = p.piece_id
                       left join blocks b on p.piece_type = 'block' and b.id = p.piece_id
                      where p.job_id = j.id), '[]'::jsonb)) order by j.issued_at)
        from polish_jobs j where j.id = any(p_ids) and j.site_id = any(v_sites) and j.deleted_at is null), '[]'::jsonb)
      end);
end $$;
revoke all on function public.process_challan(text, uuid[]) from public;
grant execute on function public.process_challan(text, uuid[]) to authenticated;

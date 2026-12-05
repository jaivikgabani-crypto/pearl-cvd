-- Pearl CVD · polish history note shows heights as 1.50 → 1.40 mm (05-12-2026). Function body only.
create or replace function polish_receive(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j polish_jobs; pp polish_job_pieces; r jsonb; nheld int := 0; n int := 0; hold boolean; note text;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status = 'received' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  for pp in select * from polish_job_pieces where job_id = j.id order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    hold := coalesce((r->>'hold')::boolean, false);
    if not hold and coalesce(jnum(r, 'after'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    note := case when hold then 'Held at polish: ' || coalesce(nullif(r->>'reason', ''), '-')
                 else 'Polished ' || polish_side_label(coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end)) || ': ' || coalesce(to_char(pp.height_before, 'FM990.00'), '?') || ' → ' || to_char(jnum(r, 'after'), 'FM990.00') || ' mm' end;
    update polish_job_pieces set held = hold, hold_reason = case when hold then coalesce(nullif(r->>'reason', ''), 'Held at polish') end, height_after = jnum(r, 'after')
     where id = pp.id;
    if pp.cell_id is not null then
      if hold then
        update batch_cells set held_at_cycle = j.after_cycle + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at polish') where id = pp.cell_id;
      end if;
      insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
      values (pp.piece_type, pp.piece_id, pp.piece_no, case when hold then 'held' else 'polished' end, p_at, jnum(r, 'after'), j.batch_id, j.site_id,
              note, current_person_id(), 'polish_job', j.id);
    else
      -- a stock piece goes back to its status (with the new height); the trigger writes its history
      perform set_config('app.event_note', note || ' · ' || coalesce(j.job_no, ''), true);
      perform app_event(case when hold then 'held' else 'polished' end);
      if pp.piece_type = 'seed' then
        update seeds set status = coalesce(pp.prev_status, 'available'), height = case when hold then height else jnum(r, 'after') end where id = pp.piece_id;
      else
        update blocks set status = coalesce(pp.prev_status, 'available'), height = case when hold then height else jnum(r, 'after') end,
               size_band_id = case when hold then size_band_id else coalesce(band_for_height(jnum(r, 'after')), size_band_id) end where id = pp.piece_id;
      end if;
    end if;
    if hold then nheld := nheld + 1; end if;
    n := n + 1;
  end loop;
  perform app_event(null); perform set_config('app.event_note', '', true);
  update polish_jobs set status = 'received', received_at = p_at, received_by = current_person_id() where id = j.id;
  if j.batch_id is not null then
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = j.batch_id and held_at_cycle is null) where id = j.batch_id;
  end if;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'polish');
  return jsonb_build_object('job_id', j.id, 'job_no', j.job_no, 'pieces', n - nheld, 'held', nheld);
end $$;
revoke all on function polish_receive(jsonb, timestamptz) from public, anon, authenticated;

-- Pearl CVD · polish: WHICH side, not how many (owner 05-12-2026)
-- · growth side: the usual polish after every cycle (the piece is separated and faced on the growth side)
-- · both sides: thin seed plates before cycle 1 are polished on both sides
-- · seed side: sometimes, when the seed side has become dull / rough over many cycles
-- Chosen for the whole job, changed per piece where it differs. `sides` (1/2) is kept filled for old screens: both = 2, else 1.
-- Backward compatible: new columns; old payloads with sides 1/2 map to growth / both.

alter table polish_jobs add column if not exists side text check (side in ('growth','seed','both'));
alter table polish_job_pieces add column if not exists side text check (side in ('growth','seed','both'));
update polish_jobs set side = case when sides = 2 then 'both' else 'growth' end where side is null;

-- side from a payload value ('growth' / 'seed' / 'both', or old 1 / 2); p_default when nothing is given
create or replace function polish_side(p_side text, p_sides int, p_default text) returns text language plpgsql immutable as $$
declare v text := lower(nullif(trim(coalesce(p_side, '')), ''));
begin
  if v is null and p_sides is not null then v := case when p_sides = 2 then 'both' else 'growth' end; end if;
  v := case v when '1' then 'growth' when '2' then 'both' else v end;
  v := coalesce(v, p_default);
  if v is null or v not in ('growth', 'seed', 'both') then raise exception 'SIDE_GROWTH_SEED_OR_BOTH (%)', coalesce(p_side, p_sides::text, '-'); end if;
  return v;
end $$;
create or replace function polish_side_label(p_side text) returns text language sql immutable as $$
  select case p_side when 'both' then 'both sides' when 'seed' then 'seed side' else 'growth side' end
$$;

-- "growth side" or "9 × growth side, 1 × both sides"
create or replace function polish_sides_text(p_job uuid) returns text language sql stable security definer set search_path = public as $$
  select case when count(*) <= 1 then initcap(left(max(polish_side_label(s)), 1)) || substr(max(polish_side_label(s)), 2)
              else string_agg(cnt || ' × ' || polish_side_label(s), ', ' order by case s when 'growth' then 1 when 'seed' then 2 else 3 end) end
  from (select coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end) s, count(*) cnt
          from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where pp.job_id = p_job group by 1) q
$$;

create or replace function polish_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; b batches; lc cycles; nowh jsonb; bc batch_cells; n int := 0; pick int[];
        dside text := polish_side(p->>'side', (p->>'sides')::int, 'growth'); dsides int; ps jsonb := coalesce(p->'piece_sides', '{}'::jsonb); jno text; it jsonb; sd int; pside text;
        s seeds; k blocks; site uuid; pt text;
begin
  if exists (select 1 from polish_jobs where id = jid) then return jsonb_build_object('job_id', jid, 'job_no', (select job_no from polish_jobs where id = jid)); end if;
  dsides := case when dside = 'both' then 2 else 1 end;
  jno := 'PJ/' || lpad(next_number('polish_job')::text, 4, '0');

  if nullif(p->>'batch_id', '') is not null then
    -- pieces of a batch after a cycle
    select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null for update;
    if b.id is null or b.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_BATCH'; end if;
    if exists (select 1 from cycles where batch_id = b.id and status = 'running') then raise exception 'BATCH_IS_GROWING'; end if;
    select * into lc from cycles where batch_id = b.id and status = 'completed' order by cycle_no desc limit 1;
    if lc.id is null then raise exception 'NO_CYCLE_YET'; end if;
    if lc.output_type <> 'pieces' then raise exception 'SEPARATE_FIRST (the chocolate must come back from the laser as separate pieces)'; end if;
    if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued') then raise exception 'ALREADY_AT_POLISH'; end if;
    nowh := coalesce(batch_now_heights(b.id), '{}'::jsonb);
    pick := array(select jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb))::int);
    insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, notes)
    values (jid, jno, b.id, b.site_id, lc.cycle_no, dsides, dside, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', ''));
    for bc in select * from batch_cells where batch_id = b.id and held_at_cycle is null and (cardinality(pick) = 0 or cell_no = any(pick)) order by cell_no loop
      pside := polish_side(ps->>bc.cell_no::text, null, dside); sd := case when pside = 'both' then 2 else 1 end;
      insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side)
      values (jid, bc.id, bc.cell_no, bc.piece_type, coalesce(bc.seed_id, bc.block_id),
              coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)), (nowh->>bc.cell_no::text)::numeric, sd, pside);
      n := n + 1;
    end loop;
  else
    -- seeds / blocks from stock: [{piece_type, piece_id, sides}]
    for it in select value from jsonb_array_elements(coalesce(p->'pieces', '[]'::jsonb)) loop
      pt := it->>'piece_type';
      pside := polish_side(it->>'side', (it->>'sides')::int, case when it ? 'side' or it ? 'sides' then null else dside end);
      sd := case when pside = 'both' then 2 else 1 end;
      n := n + 1;
      if pt = 'seed' then
        select * into s from seeds where id = (it->>'piece_id')::uuid for update;
        if s.id is null or s.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
        if s.status <> 'available' then raise exception 'PIECE_NOT_IN_STOCK % (%)', s.seed_no, s.status; end if;
        if site is null then site := s.site_id;
          insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, notes)
          values (jid, jno, null, site, null, dsides, dside, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', '')); end if;
        insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
        values (jid, null, n, 'seed', s.id, s.seed_no, s.height, sd, pside, s.status);
        perform set_config('app.event_note', 'Sent to polish ' || jno || ' · ' || polish_side_label(pside), true);
        perform app_event('sent_to_polish');
        update seeds set status = 'at_polish' where id = s.id;
      elsif pt = 'block' then
        select * into k from blocks where id = (it->>'piece_id')::uuid for update;
        if k.id is null or k.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
        if k.status not in ('available', 'finished') then raise exception 'PIECE_NOT_IN_STOCK % (%)', k.block_no, k.status; end if;
        if site is null then site := k.site_id;
          insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, notes)
          values (jid, jno, null, site, null, dsides, dside, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', '')); end if;
        insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
        values (jid, null, n, 'block', k.id, k.block_no, k.height, sd, pside, k.status);
        perform set_config('app.event_note', 'Sent to polish ' || jno || ' · ' || polish_side_label(pside), true);
        perform app_event('sent_to_polish');
        update blocks set status = 'at_polish' where id = k.id;
      else raise exception 'UNKNOWN_PIECE_TYPE %', pt; end if;
    end loop;
    perform app_event(null); perform set_config('app.event_note', '', true);
  end if;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  return jsonb_build_object('job_id', jid, 'job_no', jno, 'pieces', n);
end $$;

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
                 else 'Polished ' || polish_side_label(coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end)) || ': ' || coalesce(pp.height_before::text, '?') || ' → ' || jnum(r, 'after') || ' mm' end;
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
revoke all on function polish_issue(jsonb, timestamptz), polish_receive(jsonb, timestamptz), polish_sides_text(uuid) from public, anon, authenticated;

create or replace function polish_job_json(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'batch_no', b.batch_no, 'after_cycle', j.after_cycle, 'sides', j.sides, 'side', coalesce(j.side, case when j.sides = 2 then 'both' else 'growth' end),
    'sides_text', polish_sides_text(j.id), 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at, 'notes', j.notes,
    'to', (select name from people where id = j.issued_to), 'by', (select name from people where id = j.issued_by),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'type', pp.piece_type, 'piece_id', pp.piece_id, 'no', pp.piece_no,
        'code', coalesce((select short_code from seeds where id = pp.piece_id), (select short_code from blocks where id = pp.piece_id)),
        'sides', coalesce(pp.sides, j.sides), 'side', coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end), 'before', pp.height_before, 'after', pp.height_after, 'held', pp.held, 'reason', pp.hold_reason) order by pp.cell_no)
      from polish_job_pieces pp where pp.job_id = j.id), '[]'::jsonb))
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job
$$;
revoke all on function polish_job_json(uuid) from public, anon, authenticated;

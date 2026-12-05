-- Pearl CVD · Polish section, like the laser (owner 05-12-2026)
-- · a job has a number PJ/0001; sides for the whole job (1 or 2) and per piece where it differs (e.g. 9 × 1 side, 1 × 2 sides)
-- · pieces from a batch after a cycle (as before) OR seeds / blocks from stock (no batch); in-house only, no outside party
-- · stock pieces are "at_polish" while out and go back to their status with the new height when received
-- · polish_board(): open jobs and the last received ones for the Polish page
-- Backward compatible: new columns / status value / nullable columns; old payloads (batch_id + sides + cells) keep working.

alter table polish_jobs alter column batch_id drop not null;
alter table polish_jobs alter column after_cycle drop not null;
alter table polish_jobs add column if not exists job_no text;

alter table polish_job_pieces drop constraint if exists polish_job_pieces_pkey;
alter table polish_job_pieces add column if not exists id uuid not null default gen_random_uuid();
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'polish_job_pieces'::regclass and contype = 'p') then
    alter table polish_job_pieces add primary key (id);
  end if;
end $$;
alter table polish_job_pieces alter column cell_id drop not null;
create unique index if not exists polish_job_pieces_cell on polish_job_pieces (job_id, cell_id) where cell_id is not null;
alter table polish_job_pieces add column if not exists sides int check (sides in (1, 2));
alter table polish_job_pieces add column if not exists prev_status text;
create index if not exists polish_job_pieces_piece on polish_job_pieces (piece_id);

alter table seeds drop constraint if exists seeds_status_check;
alter table seeds add constraint seeds_status_check check (status in ('available','in_batch','at_laser','at_polish','scrapped','consumed','finished','issued'));
alter table blocks drop constraint if exists blocks_status_check;
alter table blocks add constraint blocks_status_check check (status in ('available','in_batch','at_laser','at_polish','scrapped','consumed','finished','issued'));

-- jobs made before this get a number too (in the order they were issued)
do $$ declare r record; begin
  for r in select id from polish_jobs where job_no is null order by issued_at loop
    update polish_jobs set job_no = 'PJ/' || lpad(next_number('polish_job')::text, 4, '0') where id = r.id;
  end loop;
end $$;

create or replace function polish_sides_text(p_job uuid) returns text language sql stable security definer set search_path = public as $$
  select case when count(distinct s) <= 1 then max(s) || ' side' || case when max(s) > 1 then 's' else '' end
              else string_agg(cnt || ' × ' || s || ' side' || case when s > 1 then 's' else '' end, ', ' order by s) end
  from (select coalesce(pp.sides, j.sides) s, count(*) cnt from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where pp.job_id = p_job group by 1) q
$$;

create or replace function polish_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; b batches; lc cycles; nowh jsonb; bc batch_cells; n int := 0; pick int[];
        dsides int := coalesce((p->>'sides')::int, 1); ps jsonb := coalesce(p->'piece_sides', '{}'::jsonb); jno text; it jsonb; sd int;
        s seeds; k blocks; site uuid; pt text;
begin
  if exists (select 1 from polish_jobs where id = jid) then return jsonb_build_object('job_id', jid, 'job_no', (select job_no from polish_jobs where id = jid)); end if;
  if dsides not in (1, 2) then raise exception 'SIDES_1_OR_2'; end if;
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
    insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, issued_at, issued_to, issued_by, notes)
    values (jid, jno, b.id, b.site_id, lc.cycle_no, dsides, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', ''));
    for bc in select * from batch_cells where batch_id = b.id and held_at_cycle is null and (cardinality(pick) = 0 or cell_no = any(pick)) order by cell_no loop
      sd := coalesce((ps->>bc.cell_no::text)::int, dsides);
      if sd not in (1, 2) then raise exception 'SIDES_1_OR_2'; end if;
      insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides)
      values (jid, bc.id, bc.cell_no, bc.piece_type, coalesce(bc.seed_id, bc.block_id),
              coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)), (nowh->>bc.cell_no::text)::numeric, sd);
      n := n + 1;
    end loop;
  else
    -- seeds / blocks from stock: [{piece_type, piece_id, sides}]
    for it in select value from jsonb_array_elements(coalesce(p->'pieces', '[]'::jsonb)) loop
      pt := it->>'piece_type'; sd := coalesce((it->>'sides')::int, dsides);
      if sd not in (1, 2) then raise exception 'SIDES_1_OR_2'; end if;
      n := n + 1;
      if pt = 'seed' then
        select * into s from seeds where id = (it->>'piece_id')::uuid for update;
        if s.id is null or s.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
        if s.status <> 'available' then raise exception 'PIECE_NOT_IN_STOCK % (%)', s.seed_no, s.status; end if;
        if site is null then site := s.site_id;
          insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, issued_at, issued_to, issued_by, notes)
          values (jid, jno, null, site, null, dsides, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', '')); end if;
        insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, prev_status)
        values (jid, null, n, 'seed', s.id, s.seed_no, s.height, sd, s.status);
        perform set_config('app.event_note', 'Sent to polish ' || jno || ' · ' || sd || ' side' || case when sd > 1 then 's' else '' end, true);
        perform app_event('sent_to_polish');
        update seeds set status = 'at_polish' where id = s.id;
      elsif pt = 'block' then
        select * into k from blocks where id = (it->>'piece_id')::uuid for update;
        if k.id is null or k.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
        if k.status not in ('available', 'finished') then raise exception 'PIECE_NOT_IN_STOCK % (%)', k.block_no, k.status; end if;
        if site is null then site := k.site_id;
          insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, issued_at, issued_to, issued_by, notes)
          values (jid, jno, null, site, null, dsides, p_at, nullif(p->>'issued_to', '')::uuid, current_person_id(), nullif(p->>'notes', '')); end if;
        insert into polish_job_pieces(job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, prev_status)
        values (jid, null, n, 'block', k.id, k.block_no, k.height, sd, k.status);
        perform set_config('app.event_note', 'Sent to polish ' || jno || ' · ' || sd || ' side' || case when sd > 1 then 's' else '' end, true);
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
declare j polish_jobs; pp polish_job_pieces; r jsonb; nheld int := 0; n int := 0; hold boolean; sd int; note text;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status = 'received' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  for pp in select * from polish_job_pieces where job_id = j.id order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    hold := coalesce((r->>'hold')::boolean, false); sd := coalesce(pp.sides, j.sides);
    if not hold and coalesce(jnum(r, 'after'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    note := case when hold then 'Held at polish: ' || coalesce(nullif(r->>'reason', ''), '-')
                 else 'Polished ' || sd || ' side' || case when sd > 1 then 's' else '' end || ': ' || coalesce(pp.height_before::text, '?') || ' → ' || jnum(r, 'after') || ' mm' end;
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
  select jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'batch_no', b.batch_no, 'after_cycle', j.after_cycle, 'sides', j.sides,
    'sides_text', polish_sides_text(j.id), 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at, 'notes', j.notes,
    'to', (select name from people where id = j.issued_to), 'by', (select name from people where id = j.issued_by),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'type', pp.piece_type, 'piece_id', pp.piece_id, 'no', pp.piece_no,
        'code', coalesce((select short_code from seeds where id = pp.piece_id), (select short_code from blocks where id = pp.piece_id)),
        'sides', coalesce(pp.sides, j.sides), 'before', pp.height_before, 'after', pp.height_after, 'held', pp.held, 'reason', pp.hold_reason) order by pp.cell_no)
      from polish_job_pieces pp where pp.job_id = j.id), '[]'::jsonb))
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job
$$;

-- the Polish page: jobs at polish now and the last received ones
create or replace function polish_board() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('polish.work') or can('machines.view')) then raise exception 'NOT_ALLOWED'; end if;
  return jsonb_build_object(
    'server_time', now(),
    'open', coalesce((select jsonb_agg(polish_job_json(id) order by issued_at) from polish_jobs
                       where status = 'issued' and site_id in (select visible_site_ids())), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(polish_job_json(x.id) order by x.received_at desc) from
                         (select id, received_at from polish_jobs where status = 'received' and site_id in (select visible_site_ids())
                           and received_at > now() - interval '7 days' order by received_at desc limit 20) x), '[]'::jsonb));
end $$;
revoke all on function polish_job_json(uuid), polish_board() from public, anon;
revoke all on function polish_job_json(uuid) from authenticated;
grant execute on function polish_board() to authenticated;

-- batch route: job number, sides per piece, "9 × 1 side, 1 × 2 sides"
create or replace function batch_route(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when lc.id is null then null else jsonb_build_object(
    'after_cycle', lc.cycle_no,
    'at', case when exists (select 1 from polish_jobs where batch_id = p_batch and status = 'issued') then 'polish'
               when (select status from chocolates where id = lc.output_chocolate_id) = 'at_laser' then 'laser' else 'lab' end,
    'polish_job', (select jsonb_build_object('id', pj.id, 'job_no', pj.job_no, 'sides', pj.sides, 'issued_at', pj.issued_at, 'to', (select name from people where id = pj.issued_to),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'piece_no', pp.piece_no, 'before', pp.height_before, 'sides', coalesce(pp.sides, pj.sides)) order by pp.cell_no)
                               from polish_job_pieces pp where pp.job_id = pj.id))
                   from polish_jobs pj where pj.batch_id = p_batch and pj.status = 'issued' order by pj.issued_at desc limit 1),
    'steps', coalesce((select jsonb_agg(s order by s->>'out_at') from (
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser'), 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', i.received_at, 'mode', i.mode) s
          from laser_job_inputs i join laser_jobs j on j.id = i.job_id
         where i.piece_id = lc.output_chocolate_id and j.issued_at >= lc.end_at and i.status <> 'cancelled'
        union all
        select jsonb_build_object('dept', 'polish', 'what', polish_sides_text(pj.id), 'job_no', pj.job_no,
                 'out_at', pj.issued_at, 'back_at', pj.received_at)
          from polish_jobs pj where pj.batch_id = p_batch and pj.after_cycle = lc.cycle_no and pj.status <> 'cancelled') z), '[]'::jsonb)) end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
$$;
revoke all on function batch_route(uuid) from public, anon, authenticated;

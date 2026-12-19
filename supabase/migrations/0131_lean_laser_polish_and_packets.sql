-- 0131 (owner 19-12-2026, PR #3): lean laser / polish, equipment rosters, acid boiling, trial runs, station role locks, owner efficiency.
--  laser_machines (14) / polish_ghantis (7): guidance only. caps = {process: size rule}; size rule all | 10x10 | 20x20 | non20. A job keeps the
--    machine / ghanti it was given (laser_jobs.machine_id, polish_jobs.ghanti_id); a mismatch is never refused (the phone shows an amber note).
--  laser_outputs: lean laser receive ('laser.output'): per split (A / B / HOLD / REJECT) piece count + combined ct + 1 group photo; per-piece
--    heights only for Same Ht Facing (pre, target, post). dest polish opens a polish job at once (pieces inherit count, ct and post-facing H).
--  Polish takes faced pieces only (a batch's pieces need a received Facing laser job since its last cycle); an admin (not the owner) can
--    override with PIN + reason (admin_overrides kind 'polish_unfaced'). polish.receive rows may carry pre_polish_h and dia_no (polish-only helper).
--  Acid boiling after polish: polish.receive sets acid_status 'pending'; 'acid.boil' (receiver: operator, polish or admin) sets 'done'.
--    A batch with acid boiling pending cannot go to laser / polish / owner again.
--  batches.is_trial ('TR' in the name, out of production stats); next_run_seq(machine, at) = next monthly run no. for the batch name.
--  Station locks inside sync_apply (station_guard) and the laser / polish snapshots: laser.* only laser, admin, supervisor; polish.* only polish,
--    admin, supervisor (the laser may send its own faced output on: laser.output / polish.issue with from_laser_job); never the owner or an operator;
--    acid.boil operator, polish, admin; admin.override only a plain admin.
-- Online-only (sync_push → sync_apply); every function is idempotent on its id; re-runnable.

create table if not exists laser_machines (
  id uuid primary key default gen_random_uuid(), code text not null unique, name text not null, caps jsonb not null, note text,
  sort_order int not null default 0, active boolean not null default true);
create table if not exists polish_ghantis (
  id uuid primary key default gen_random_uuid(), code text not null unique, name text not null, caps jsonb not null, note text,
  sort_order int not null default 0, active boolean not null default true);

insert into laser_machines(code, name, caps, note, sort_order) values
  ('L01', 'Green (Yogeshbhai)', '{"Same Ht Facing":"all","Separate":"all","Side DLC":"all"}', 'No slicing', 1),
  ('L02', 'Sahajanand', '{"Same Ht Facing":"10x10","Separate":"all"}', 'Facing 10×10 only', 2),
  ('L03', 'Gravitas', '{"Seed Remove":"all","Slice":"all","Same Ht Facing":"all","Separate":"all"}', 'Only machine for Slicing / Seed Remove', 3),
  ('L04', 'IR', '{"Separate":"all"}', 'Separate only', 4),
  ('L05', 'Super Nine 1', '{"Same Ht Facing":"all"}', 'Facing only', 5), ('L06', 'Super Nine 2', '{"Same Ht Facing":"all"}', 'Facing only', 6),
  ('L07', 'Super Nine 3', '{"Same Ht Facing":"all"}', 'Facing only', 7),
  ('L08', 'Hallmark', '{"Same Ht Facing":"10x10"}', 'Facing 10×10 only', 8),
  ('L09', 'Super Nine 4', '{"Same Ht Facing":"all"}', 'Facing only', 9), ('L10', 'Super Nine 5', '{"Same Ht Facing":"all"}', 'Facing only', 10),
  ('L11', 'Super Nine 6', '{"Same Ht Facing":"all"}', 'Facing only', 11), ('L12', 'Super Nine 7', '{"Same Ht Facing":"all"}', 'Facing only', 12),
  ('L13', 'Super Nine 8', '{"Same Ht Facing":"all"}', 'Facing only', 13), ('L14', 'Super Nine 9', '{"Same Ht Facing":"all"}', 'Facing only', 14)
on conflict (code) do update set name = excluded.name, caps = excluded.caps, note = excluded.note, sort_order = excluded.sort_order;

insert into polish_ghantis(code, name, caps, note, sort_order) values
  ('G01', 'Manual Polish', '{"Seed":"non20"}', 'Seed only', 1),
  ('G02', 'Ghanti 2', '{"Seed":"non20","Block":"non20"}', null, 2),
  ('G03', 'Shubham', '{"Seed":"20x20","Block":"20x20"}', 'Only 20×20 ghanti', 3),
  ('G04', '10×10 Ghanti 1', '{"Seed":"10x10","Block":"10x10"}', null, 4),
  ('G05', '10×10 Ghanti 2', '{"Seed":"10x10","Block":"10x10"}', null, 5),
  ('G06', '10×10 Ghanti 3', '{"Seed":"10x10","Block":"10x10"}', null, 6),
  ('G07', 'Trial', '{"Trial":"non20"}', 'Trial ghanti', 7)
on conflict (code) do update set name = excluded.name, caps = excluded.caps, note = excluded.note, sort_order = excluded.sort_order;

alter table laser_jobs add column if not exists machine_id uuid references laser_machines(id);
alter table polish_jobs add column if not exists ghanti_id uuid references polish_ghantis(id);
alter table polish_jobs add column if not exists laser_output_id uuid;
alter table polish_jobs add column if not exists acid_status text check (acid_status in ('pending', 'done'));
alter table polish_job_pieces add column if not exists pre_polish_h numeric;
alter table polish_job_pieces add column if not exists dia_no text;
alter table batches add column if not exists is_trial boolean not null default false;

alter table admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table admin_overrides add constraint admin_overrides_kind_check check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced'));

create table if not exists laser_outputs (
  id uuid primary key, job_id uuid not null references laser_jobs(id), input_id uuid not null references laser_job_inputs(id),
  split text not null check (split ~ '^([A-Z]|HOLD|REJECT)$'), process text, piece_count int not null check (piece_count > 0),
  weight numeric not null check (weight > 0), heights jsonb not null default '[]'::jsonb,
  dest text not null check (dest in ('polish', 'lab', 'hold', 'reject')), polish_job_id uuid references polish_jobs(id), note text,
  at timestamptz not null, person_id uuid references people(id));
select app_std_table('laser_outputs');
create index if not exists laser_outputs_job on laser_outputs(job_id);

create table if not exists acid_boilings (
  id uuid primary key, polish_job_id uuid not null references polish_jobs(id), receiver_id uuid not null references people(id), note text,
  at timestamptz not null, person_id uuid references people(id));
select app_std_table('acid_boilings');
create unique index if not exists acid_boilings_job on acid_boilings(polish_job_id) where deleted_at is null;

do $$ declare t text; begin
  foreach t in array array['laser_machines', 'polish_ghantis', 'laser_outputs', 'acid_boilings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- a batch's pieces are faced: a received Same Ht Facing laser line (job for the batch, or its chocolate) since its last completed cycle
create or replace function batch_is_faced(p_batch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from laser_jobs lj join laser_job_inputs i on i.job_id = lj.id
    left join chocolates ch on i.piece_type = 'chocolate' and ch.id = i.piece_id
    where 'Same Ht Facing' = any(coalesce(lj.processes, '{}')) and i.status = 'received' and lj.deleted_at is null
      and (lj.batch_id = p_batch or ch.batch_id = p_batch)
      and i.received_at >= coalesce((select max(c.end_at) from cycles c where c.batch_id = p_batch and c.status = 'completed' and c.deleted_at is null), '-infinity')) $$;

-- the batch has a polished job still waiting for acid boiling
create or replace function batch_acid_pending(p_batch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from polish_jobs where batch_id = p_batch and acid_status = 'pending' and deleted_at is null) $$;

create or replace function station_guard(p_kind text, p jsonb) returns void language plpgsql stable security definer set search_path = public as $$
declare r text := (select role::text from people where id = current_person_id()); own boolean := coalesce((select is_owner from people where id = current_person_id()), false);
begin
  if p_kind = 'admin.override' then
    if not is_plain_admin() then raise exception 'ADMIN_ONLY (only an admin can make a special override)'; end if;
  elsif p_kind = 'acid.boil' then
    if own or coalesce(r, '') not in ('operator', 'polish', 'admin') then raise exception 'ROLE_LOCKED (acid boiling: lab operator, polish operator or admin)'; end if;
  elsif p_kind like 'laser.%' then
    if own or coalesce(r, '') not in ('laser', 'admin', 'supervisor') then raise exception 'ROLE_LOCKED (laser work: laser operator, admin or shift incharge)'; end if;
  elsif p_kind like 'polish.%' then
    -- the laser may send its own faced output straight to polish (Receive → polish)
    if own or not (coalesce(r, '') in ('polish', 'admin', 'supervisor') or (r = 'laser' and p_kind = 'polish.issue' and nullif(p->>'from_laser_job', '') is not null)) then
      raise exception 'ROLE_LOCKED (polish work: polish operator, admin or shift incharge)'; end if;
  end if;
  if p_kind in ('polish.issue', 'laser.issue', 'owner.issue') and nullif(p->>'batch_id', '') is not null and batch_acid_pending((p->>'batch_id')::uuid) then
    raise exception 'ACID_BOILING_PENDING (boil the polished pieces in acid first)'; end if;
end $$;

-- faced-only polish: refused unless faced, or an admin overrides with a reason (logged)
create or replace function polish_faced_check(p jsonb, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare b uuid := nullif(p->>'batch_id', '')::uuid; lj uuid := nullif(p->>'from_laser_job', '')::uuid;
begin
  if b is null or exists (select 1 from polish_jobs where id = (p->>'job_id')::uuid) then return; end if;   -- stock pieces (seed side) · replay
  if batch_is_faced(b) or (lj is not null and 'Same Ht Facing' = any(coalesce((select processes from laser_jobs where id = lj), '{}'))) then return; end if;
  if nullif(trim(p->>'override_reason'), '') is null or not is_plain_admin() then
    raise exception 'FACED_ONLY (only faced pieces go to polish; an admin can override with PIN + reason)'; end if;
  insert into admin_overrides(id, site_id, kind, field, new_value, reason, at, person_id)
  values (gen_random_uuid(), (select site_id from batches where id = b), 'polish_unfaced', 'polish.issue', jsonb_build_object('batch_id', b, 'job_id', p->>'job_id'),
          trim(p->>'override_reason'), p_at, current_person_id());
end $$;

-- lean laser receive: { job_id, input_id, returned_by, photos:[{id,path,kind,split}], splits:[{id, split, piece_count, weight, heights:[{pre,target,post}], dest, polish_to, side, note}] }
create or replace function laser_output(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; j laser_jobs; i laser_job_inputs; s jsonb; tot numeric := 0; facing boolean; pj uuid; k int; h jsonb; nm text; out jsonb := '[]'::jsonb;
        pst text; ph jsonb;
begin
  select * into j from laser_jobs where id = jid for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_LASER_JOB'; end if;
  select * into i from laser_job_inputs where id = (p->>'input_id')::uuid and job_id = jid;
  if i.id is null then raise exception 'UNKNOWN_LASER_INPUT'; end if;
  if i.status = 'received' and exists (select 1 from laser_outputs where input_id = i.id) then return jsonb_build_object('job_id', jid, 'already', true); end if;
  if i.status <> 'pending' then raise exception 'LASER_INPUT_IS_%', upper(i.status); end if;
  if jsonb_array_length(coalesce(p->'splits', '[]'::jsonb)) = 0 then raise exception 'SPLIT_REQUIRED'; end if;
  facing := 'Same Ht Facing' = any(coalesce(j.processes, '{}'));
  nm := coalesce((select cycle_batch_name(ch.origin_cycle_id) from chocolates ch where ch.id = i.piece_id), i.piece_no);
  for s in select value from jsonb_array_elements(p->'splits') loop
    if coalesce((s->>'piece_count')::int, 0) <= 0 then raise exception 'COUNT_REQUIRED split %', s->>'split'; end if;
    if coalesce(jnum(s, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED split %', s->>'split'; end if;
    if facing and jsonb_array_length(coalesce(s->'heights', '[]'::jsonb)) <> (s->>'piece_count')::int and s->>'dest' in ('polish', 'lab') then
      raise exception 'HEIGHTS_REQUIRED (facing: one post-facing height per piece) split %', s->>'split'; end if;
    tot := tot + jnum(s, 'weight'); pj := null;
    if s->>'dest' = 'polish' then
      pj := coalesce(nullif(s->>'polish_job_id', '')::uuid, gen_random_uuid());
      if not facing and (nullif(trim(p->>'override_reason'), '') is null or not is_plain_admin()) then
        raise exception 'FACED_ONLY (only faced pieces go to polish; an admin can override with PIN + reason)'; end if;
      if not facing then
        insert into admin_overrides(id, site_id, kind, field, new_value, reason, at, person_id)
        values (gen_random_uuid(), j.site_id, 'polish_unfaced', 'laser.output', jsonb_build_object('job_id', jid, 'split', s->>'split'), trim(p->>'override_reason'), p_at, current_person_id());
      end if;
      pst := polish_side(s->>'side', null, 'growth');
      insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, notes, laser_output_id)
      values (pj, 'PJ/' || lpad(next_number('polish_job')::text, 4, '0'), null, j.site_id, null, case when pst = 'both' then 2 else 1 end, pst, p_at,
              nullif(s->>'polish_to', '')::uuid, current_person_id(), 'From laser ' || coalesce(j.job_no, '') || ' · ' || nm || ' · ' || (s->>'split') || ' · ' || (s->>'piece_count') || ' pcs · ' || jnum(s, 'weight') || ' ct',
              (s->>'id')::uuid);
      for k in 1 .. (s->>'piece_count')::int loop
        h := s->'heights'->(k - 1);
        insert into polish_job_pieces(id, job_id, cell_id, cell_no, piece_type, piece_id, piece_no, height_before, sides, side, prev_status)
        values (gen_random_uuid(), pj, null, k, 'block', case when (s->>'piece_count')::int = 1 and i.piece_type in ('block', 'seed') then i.piece_id end,
                i.piece_no || '-' || (s->>'split') || k, coalesce(jnum(h, 'post'), case when (s->>'piece_count')::int = 1 then i.issue_height end),
                case when pst = 'both' then 2 else 1 end, pst, 'available');
      end loop;
    end if;
    insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, heights, dest, polish_job_id, note, at, person_id)
    values ((s->>'id')::uuid, jid, i.id, s->>'split', array_to_string(j.processes, ' + '), (s->>'piece_count')::int, jnum(s, 'weight'), coalesce(s->'heights', '[]'::jsonb),
            s->>'dest', pj, nullif(s->>'note', ''), p_at, current_person_id())
    on conflict (id) do nothing;
    out := out || jsonb_build_array(jsonb_build_object('split', s->>'split', 'dest', s->>'dest', 'polish_job_id', pj));
  end loop;
  if i.issue_weight is not null and tot > i.issue_weight then raise exception 'WEIGHT_CANNOT_GROW % (% > %)', i.piece_no, tot, i.issue_weight; end if;
  -- the piece itself: whole combined weight, back in the lab (or at polish for a single block / seed sent on)
  perform app_event('faced');
  if i.piece_type = 'chocolate' then update chocolates set current_weight = tot, status = 'available' where id = i.piece_id;
  elsif i.piece_type = 'seed' then update seeds set weight = tot, status = case when exists (select 1 from laser_outputs o join polish_job_pieces pp on pp.job_id = o.polish_job_id where o.input_id = i.id and pp.piece_id = i.piece_id) then 'at_polish' else 'available' end where id = i.piece_id;
  else update blocks set weight = tot, status = case when exists (select 1 from laser_outputs o join polish_job_pieces pp on pp.job_id = o.polish_job_id where o.input_id = i.id and pp.piece_id = i.piece_id) then 'at_polish' else 'available' end where id = i.piece_id;
  end if;
  perform app_event(null);
  insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
  values (gen_random_uuid(), jid, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, tot);
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'lean' where id = i.id;
  perform laser_mark_return(p, array[i.id]);
  for ph in select value from jsonb_array_elements(coalesce(p->'photos', '[]'::jsonb)) loop
    perform floor_add_photos(jsonb_build_array(ph), j.site_id, 'laser_job', jid, 'laser');
  end loop;
  perform laser_job_totals(jid, p_at);
  perform laser_back_to_batch(jid);
  return jsonb_build_object('job_id', jid, 'input_id', i.id, 'weight', tot, 'splits', out);
end $$;

-- acid boiling after polish: { id, job_id, receiver_id, note } · receiver signs with PIN (lab operator, polish operator or admin)
create or replace function acid_boil(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare j polish_jobs; rr text;
begin
  if exists (select 1 from acid_boilings where id = (p->>'id')::uuid) then return jsonb_build_object('id', p->>'id', 'already', true); end if;
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status <> 'received' then raise exception 'POLISH_NOT_RECEIVED (receive the polish job first)'; end if;
  if j.acid_status = 'done' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  select role::text into rr from people where id = (p->>'receiver_id')::uuid and active and not coalesce(is_owner, false);
  if coalesce(rr, '') not in ('operator', 'polish', 'admin') then raise exception 'RECEIVER_NOT_ALLOWED (lab operator, polish operator or admin)'; end if;
  insert into acid_boilings(id, polish_job_id, receiver_id, note, at, person_id)
  values ((p->>'id')::uuid, j.id, (p->>'receiver_id')::uuid, nullif(trim(p->>'note'), ''), p_at, current_person_id());
  update polish_jobs set acid_status = 'done' where id = j.id;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'acid');
  return jsonb_build_object('job_id', j.id, 'acid', 'done');
end $$;

-- after a save: machine / ghanti, polish heights + acid stage, trial flag
create or replace function pr3_after(p_kind text, p jsonb, r jsonb) returns void language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if p_kind = 'laser.issue' and nullif(p->>'machine_id', '') is not null then
    update laser_jobs set machine_id = (p->>'machine_id')::uuid where id = (p->>'job_id')::uuid and machine_id is null;
  elsif p_kind = 'polish.issue' and nullif(p->>'ghanti_id', '') is not null then
    update polish_jobs set ghanti_id = (p->>'ghanti_id')::uuid where id = (p->>'job_id')::uuid and ghanti_id is null;
  elsif p_kind = 'polish.receive' and not coalesce((r->>'already')::boolean, false) then
    for x in select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
      update polish_job_pieces set pre_polish_h = coalesce(jnum(x, 'pre_polish_h'), pre_polish_h), dia_no = coalesce(nullif(trim(x->>'dia_no'), ''), dia_no)
       where job_id = (p->>'job_id')::uuid and cell_no = (x->>'cell_no')::int;
    end loop;
    update polish_jobs set acid_status = 'pending' where id = (p->>'job_id')::uuid and acid_status is null;
  elsif p_kind = 'batch.load' and coalesce((p->>'trial')::boolean, false) then
    update batches set is_trial = true where id = (p->>'batch_id')::uuid;
  end if;
end $$;

create or replace function sync_apply(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare need text := sync_required_permission(p_kind); r jsonb;
begin
  if need is not null and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  perform station_guard(p_kind, p);
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); end if;
  if p_kind = 'laser.output' then return laser_output(p, p_at); end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  -- next cycle after a same-batch continuation: its plotting photo is the cycle's photo (same file, own row, id fixed per cycle)
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  perform pr3_after(p_kind, p, r);
  return r;
end $$;

do $$ declare d text; n text;
begin
  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('laser.output' in d) = 0 then
    n := replace(d, 'when ''laser.cancel'' then ''laser.supervise''', 'when ''laser.output'' then ''laser.receive'' when ''laser.cancel'' then ''laser.supervise''');
    if n = d then raise exception 'sync_required_permission: laser.cancel line not found'; end if; execute n; end if;

  -- snapshots: the station lock also covers reading (laser role never reads polish, polish role never reads laser) + rosters
  if to_regprocedure('laser_snapshot_core()') is null then alter function laser_snapshot() rename to laser_snapshot_core; end if;
  if to_regprocedure('polish_board_core()') is null then alter function polish_board() rename to polish_board_core; end if;
end $$;

create or replace function laser_snapshot() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_person_role()::text = 'polish' then raise exception 'NOT_ALLOWED (laser board: not the polish station)'; end if;
  return laser_snapshot_core() || jsonb_build_object('machines', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'caps', caps, 'note', note) order by sort_order)
    from laser_machines where active), '[]'::jsonb));
end $$;

create or replace function polish_board() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b jsonb;
begin
  if current_person_role()::text = 'laser' then raise exception 'NOT_ALLOWED (polish board: not the laser station)'; end if;
  b := polish_board_core();
  return b || jsonb_build_object(
    'ghantis', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'caps', caps, 'note', note) order by sort_order) from polish_ghantis where active), '[]'::jsonb),
    'acid_pending', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'received_at', j.received_at, 'notes', j.notes,
        'pieces', (select count(*) from polish_job_pieces pp where pp.job_id = j.id and not pp.held)) order by j.received_at)
      from polish_jobs j where j.acid_status = 'pending' and j.deleted_at is null and j.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'extra', coalesce((select jsonb_object_agg(j.id, jsonb_build_object('ghanti', (select code from polish_ghantis g where g.id = j.ghanti_id), 'acid', j.acid_status,
        'laser_output', j.laser_output_id is not null))
      from polish_jobs j where (j.status = 'issued' or j.received_at > now() - interval '7 days') and j.site_id = any(array(select visible_site_ids()))), '{}'::jsonb));
end $$;
revoke all on function laser_snapshot(), polish_board() from public, anon;
revoke all on function laser_snapshot_core(), polish_board_core() from public, anon, authenticated;
grant execute on function laser_snapshot(), polish_board() to authenticated;

-- next monthly run no. of a machine's batch names: "DEC01-26" → "DEC02-26" (01/02 = run no. in the month, not the date)
create or replace function next_run_seq(p_machine uuid, p_at timestamptz default now()) returns text
language sql stable security definer set search_path = public as $$
  with t as (select upper(to_char(p_at at time zone 'Asia/Kolkata', 'MON')) mon, to_char(p_at at time zone 'Asia/Kolkata', 'YY') yy)
  select t.mon || lpad((coalesce(max(substring(upper(b.ident_run) from '^[A-Z]{3}(\d{1,2})')::int), 0) + 1)::text, 2, '0') || '-' || t.yy
  from t left join batches b on b.ident_machine_id = p_machine and b.deleted_at is null and upper(b.ident_run) ~ ('^' || t.mon || '\d{1,2}-' || t.yy || '$')
  group by t.mon, t.yy $$;
revoke all on function next_run_seq(uuid, timestamptz) from public, anon;
grant execute on function next_run_seq(uuid, timestamptz) to authenticated;

-- owner efficiency / loss summary (read-only): by operator × process over p_days; trial batches left out
create or replace function station_efficiency(p_station text, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365))); alert numeric := coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24);
begin
  if not coalesce((select is_owner or role = 'admin' from people where id = current_person_id()), false) then raise exception 'NOT_ALLOWED (owner view)'; end if;
  if p_station = 'laser' then
    return jsonb_build_object('station', 'laser', 'days', p_days, 'alert_hours', alert, 'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, pa.name, '?'), 'process', coalesce(array_to_string(j.processes, ' + '), j.operation),
        'jobs', count(*), 'done', count(*) filter (where j.status = 'received'),
        'turnaround_h', round(avg(extract(epoch from (j.received_at - j.issued_at)) / 3600) filter (where j.status = 'received')::numeric, 1),
        'loss_pct', round(sum(j.loss_weight) filter (where j.status = 'received') * 100 / nullif(sum(j.input_weight) filter (where j.status = 'received' and j.loss_weight is not null), 0), 2),
        'height_loss_mm', (select round(avg(jnum(h, 'pre') - jnum(h, 'post')), 3) from laser_outputs o, jsonb_array_elements(o.heights) h where o.job_id = any(array_agg(j.id)) and jnum(h, 'pre') is not null and jnum(h, 'post') is not null),
        'hold_reject_pct', (select round(sum(o.piece_count) filter (where o.dest in ('hold', 'reject')) * 100.0 / nullif(sum(o.piece_count), 0), 1) from laser_outputs o where o.job_id = any(array_agg(j.id))),
        'overdue', count(*) filter (where j.status in ('issued', 'partly_received') and j.issued_at < now() - make_interval(hours => alert::int)),
        'wip_ct', round(coalesce(sum(j.input_weight) filter (where j.status in ('issued', 'partly_received')), 0), 3),
        'wip_age_h', round(avg(extract(epoch from (now() - j.issued_at)) / 3600) filter (where j.status in ('issued', 'partly_received'))::numeric, 1)) x
      from laser_jobs j left join people pe on pe.id = j.issued_to_person left join parties pa on pa.id = j.issued_to_party
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status in ('issued', 'partly_received'))
        and not coalesce((select is_trial from batches where id = j.batch_id), false)
      group by coalesce(pe.name, pa.name, '?'), coalesce(array_to_string(j.processes, ' + '), j.operation)) s(x)), '[]'::jsonb));
  elsif p_station = 'polish' then
    return jsonb_build_object('station', 'polish', 'days', p_days, 'alert_hours', 24, 'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, '?'), 'process', coalesce(g.code || ' ' || g.name, polish_side_label(j.side)),
        'jobs', count(distinct j.id), 'done', count(distinct j.id) filter (where j.status = 'received'),
        'turnaround_h', round((avg(extract(epoch from (j.received_at - j.issued_at)) / 3600) filter (where j.status = 'received'))::numeric, 1),
        'loss_pct', null,
        'height_loss_mm', round(avg(coalesce(pp.pre_polish_h, pp.height_before) - pp.height_after) filter (where pp.height_after is not null and not pp.held), 3),
        'hold_reject_pct', round(count(*) filter (where pp.held) * 100.0 / nullif(count(pp.id), 0), 1),
        'overdue', count(distinct j.id) filter (where j.status = 'issued' and j.issued_at < now() - interval '24 hours'),
        'wip_ct', null, 'wip_pcs', count(pp.id) filter (where j.status = 'issued'),
        'wip_age_h', round((avg(extract(epoch from (now() - j.issued_at)) / 3600) filter (where j.status = 'issued'))::numeric, 1),
        'acid_pending', count(distinct j.id) filter (where j.acid_status = 'pending')) x
      from polish_jobs j left join polish_job_pieces pp on pp.job_id = j.id left join people pe on pe.id = j.issued_to left join polish_ghantis g on g.id = j.ghanti_id
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status = 'issued')
        and not coalesce((select is_trial from batches where id = j.batch_id), false)
      group by coalesce(pe.name, '?'), coalesce(g.code || ' ' || g.name, polish_side_label(j.side))) s(x)), '[]'::jsonb));
  end if;
  raise exception 'UNKNOWN_STATION';
end $$;
revoke all on function station_efficiency(text, int) from public, anon;
grant execute on function station_efficiency(text, int) to authenticated;

do $$ declare f text; begin
  foreach f in array array['batch_is_faced(uuid)', 'batch_acid_pending(uuid)', 'station_guard(text, jsonb)', 'polish_faced_check(jsonb, timestamptz)', 'laser_output(jsonb, timestamptz)',
                           'acid_boil(jsonb, timestamptz)', 'pr3_after(text, jsonb, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- trial batches (TR in the name; searchable with "tr", left out of production stats) and seed reuse counts for Make a batch
create or replace function trial_batch_ids() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(id), '[]'::jsonb) from batches where is_trial and deleted_at is null and site_id = any(array(select visible_site_ids())) $$;
create or replace function piece_reuse_counts(p_ids uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(id, n), '{}'::jsonb) from (
    select id, grow_count n from seeds where id = any(p_ids) union all select id, grow_count from blocks where id = any(p_ids)) x $$;
revoke all on function trial_batch_ids(), piece_reuse_counts(uuid[]) from public, anon;
grant execute on function trial_batch_ids(), piece_reuse_counts(uuid[]) to authenticated;

-- Same-batch continuation (owner 19-12-2026, PR #3 follow-up): the same pieces go back in after a cycle (some may be held).
-- Only total weight (ct) + height per piece + a compulsory plotting photo. batch_now_heights / batch_weight_now (used by cycle start / end)
-- take these values until a later laser / polish receive measures the pieces again. Action 'batch.continue'.
create table if not exists batch_continuations (
  id uuid primary key, batch_id uuid not null references batches(id), after_cycle int not null, total_weight numeric not null check (total_weight > 0),
  heights jsonb not null, hold jsonb not null default '[]'::jsonb, photos jsonb not null default '[]'::jsonb, at timestamptz not null, person_id uuid references people(id));
select app_std_table('batch_continuations');
create index if not exists batch_continuations_batch on batch_continuations(batch_id, at desc);
alter table batch_continuations enable row level security;
revoke all on batch_continuations from anon, authenticated;

-- the batch's continuation after its last completed cycle, if no laser / polish receive came after it
create or replace function batch_continuation(p_batch uuid) returns batch_continuations language sql stable security definer set search_path = public as $$
  select bk.* from batch_continuations bk
  where bk.batch_id = p_batch and bk.deleted_at is null
    and bk.after_cycle = (select max(c.cycle_no) from cycles c where c.batch_id = p_batch and c.status = 'completed' and c.deleted_at is null)
    and not exists (select 1 from polish_jobs pj where pj.batch_id = p_batch and pj.status = 'received' and pj.received_at > bk.at)
    and not exists (select 1 from laser_jobs lj where lj.batch_id = p_batch and lj.received_at > bk.at and lj.deleted_at is null)
  order by bk.at desc limit 1 $$;

create or replace function batch_continue(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; lc cycles; h jsonb := coalesce(p->'heights', '{}'::jsonb); hold jsonb := coalesce(p->'hold', '[]'::jsonb); bc batch_cells; n int := 0; held int[];
begin
  if exists (select 1 from batch_continuations where id = (p->>'id')::uuid) then return jsonb_build_object('id', p->>'id', 'already', true); end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_BATCH'; end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running' and deleted_at is null) then raise exception 'BATCH_IS_GROWING'; end if;
  select * into lc from cycles where batch_id = b.id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.id is null then raise exception 'NO_CYCLE_YET (a new batch is made with every piece)'; end if;
  if lc.is_final then raise exception 'FINAL_BATCH (the final cycle is done)'; end if;
  if exists (select 1 from laser_jobs where batch_id = b.id and status in ('issued', 'partly_received') and deleted_at is null)
     or exists (select 1 from chocolates where id = lc.output_chocolate_id and status = 'at_laser') then raise exception 'AT_LASER'; end if;
  if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued' and deleted_at is null) then raise exception 'ALREADY_AT_POLISH'; end if;
  if batch_acid_pending(b.id) then raise exception 'ACID_BOILING_PENDING (boil the polished pieces in acid first)'; end if;
  if coalesce(jnum(p, 'total_weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED (total weight of the pieces going in)'; end if;
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then raise exception 'PLOTTING_PHOTO_REQUIRED'; end if;
  held := array(select (x->>'cell_no')::int from jsonb_array_elements(hold) x);
  for bc in select * from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null order by cell_no loop
    if bc.cell_no = any(held) then
      update batch_cells set held_at_cycle = lc.cycle_no + 1,
             hold_reason = coalesce(nullif((select x->>'reason' from jsonb_array_elements(hold) x where (x->>'cell_no')::int = bc.cell_no limit 1), ''), 'Held before re-loading')
       where id = bc.id;
    else
      if coalesce(jnum(h, bc.cell_no::text), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell %', bc.cell_no; end if;
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'NO_PIECES (every piece is held)'; end if;
  insert into batch_continuations(id, batch_id, after_cycle, total_weight, heights, hold, photos, at, person_id)
  values ((p->>'id')::uuid, b.id, lc.cycle_no, jnum(p, 'total_weight'), h, hold, p->'photos', p_at, current_person_id());
  update batches set total_pieces = n where id = b.id;
  perform floor_add_photos(p->'photos', b.site_id, 'batch', b.id, 'plotting');
  return jsonb_build_object('id', p->>'id', 'batch_id', b.id, 'pieces', n, 'held', cardinality(held));
end $$;
revoke all on function batch_continue(jsonb, timestamptz), batch_continuation(uuid) from public, anon, authenticated;

-- cycle start / end read the continuation first (rest of each function as before)
do $$ declare d text; n text;
begin
  d := pg_get_functiondef('batch_now_heights(uuid)'::regprocedure);
  if position('batch_continuation' in d) = 0 then
    n := replace(d, E'begin\n  return (', E'begin\n  if (batch_continuation(p_batch)).id is not null then\n'
      || E'    return (select jsonb_object_agg(bc.cell_no::text, jnum((batch_continuation(p_batch)).heights, bc.cell_no::text)) from batch_cells bc\n'
      || E'             where bc.batch_id = p_batch and bc.held_at_cycle is null and jnum((batch_continuation(p_batch)).heights, bc.cell_no::text) > 0);\n'
      || E'  end if;\n  return (');
    if n = d then raise exception 'batch_now_heights: begin line not found'; end if; execute n; end if;

  d := pg_get_functiondef('batch_weight_now(uuid)'::regprocedure);
  if position('batch_continuation' in d) = 0 then
    n := replace(d, E'begin\n  select * into lc', E'begin\n  w := (batch_continuation(p_batch)).total_weight;\n  if w is not null then return w; end if;\n  select * into lc');
    if n = d then raise exception 'batch_weight_now: begin line not found'; end if; execute n; end if;

  -- the floor's batch: the continuation (weight, when) so the phone shows it and Start cycle takes its plotting photo
  d := pg_get_functiondef('floor_batch_json(uuid)'::regprocedure);
  if position('''continued''' in d) = 0 then
    n := replace(d, '''now_heights'', batch_now_heights(b.id),', '''now_heights'', batch_now_heights(b.id),'
      || ' ''continued'', (select jsonb_build_object(''at'', k.at, ''weight'', k.total_weight, ''held'', jsonb_array_length(k.hold)) from batch_continuation(b.id) k where k.id is not null),');
    if n = d then raise exception 'floor_batch_json: now_heights line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('batch.continue' in d) = 0 then
    n := replace(d, 'when ''batch.load'' then ''floor.load_batch''', 'when ''batch.load'' then ''floor.load_batch'' when ''batch.continue'' then ''floor.load_batch''');
    if n = d then raise exception 'sync_required_permission: batch.load line not found'; end if; execute n; end if;
end $$;

-- seed badge for stock / batch cards: block → seed still attached (has a seed, not separated, not a cut child); seed → removed (it is the seed);
-- chocolate → attached
create or replace function seed_state(p_ids uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(id, attached), '{}'::jsonb) from (
    select id, (seed_id is not null and not seed_separated and parent_block_id is null) attached from blocks where id = any(p_ids)
    union all select id, true from chocolates where id = any(p_ids)) x $$;
revoke all on function seed_state(uuid[]) from public, anon;
grant execute on function seed_state(uuid[]) to authenticated;

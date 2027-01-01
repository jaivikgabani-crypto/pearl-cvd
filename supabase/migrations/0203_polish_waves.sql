-- 0203 (PR #184): laser → polish in N waves on one card, with a record of every wave. Builds on 0188 (a later lot joins the open job).
--  · polish_waves: one row per receipt from the laser (pieces, pcs, entering ct, when, who sent, who approved). Written once when polish accepts;
--    a later partial send, join or second accept never changes what a wave brought.
--  · a wave joins the open card of the same batch (or, for loose stock, the same laser job or source packet), not only of the same laser job;
--    still the same cycle and side only
--  · the card was already sent back: the wave is a card of its own, linked to it (follows_job_id)
--  · a join no longer makes a phone of this PR choose between two drafts (its total says which pieces it was weighed with); piece numbers of
--    loose stock are never given out twice on one card
--  · Admin / Shift Incharge may take one later wave off a card again (polish.cancel with "wave"); the card's ct is added up again from the waves that stay
--  · an open card says how much of the lot has arrived and where the rest is (received of total · at Laser · held · waiting), and which wave each piece came in
-- A new table and new functions; polish_join (0188) is replaced, polish_job_json and polish_cancel get one added line each. No existing row is changed
-- (the backfill only adds rows to the new table).
-- Safe to run again. Run it before the app of this PR (the app of before keeps working on it).
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0203: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

create table if not exists public.polish_waves(
  receipt_job_id uuid primary key references public.polish_jobs(id) on delete cascade,   -- the polish job (and hand-over) this wave came as
  job_id uuid not null references public.polish_jobs(id) on delete cascade,              -- the card it is on
  wave_no int not null check (wave_no > 0),
  pcs int not null,
  ct numeric,                                                                            -- entering ct; null = not weighed
  pieces jsonb not null,                                                                 -- [{id, no, type}] as it arrived
  sent_at timestamptz,
  accepted_at timestamptz not null,
  sent_by uuid references public.people(id),                                             -- the laser person
  approved_by uuid references public.people(id),                                         -- who released it to polish
  follows_job_id uuid references public.polish_jobs(id) on delete set null,              -- the card of this batch that had already gone back
  cancelled_at timestamptz,
  cancelled_by uuid references public.people(id),
  cancel_reason text,
  unique (job_id, wave_no)
);
create index if not exists polish_waves_follows on public.polish_waves(follows_job_id) where follows_job_id is not null;
alter table public.polish_waves enable row level security;   -- no policy: read through polish_job_json, written only inside a save
revoke all on public.polish_waves from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'anonymous') then execute 'revoke all on public.polish_waves from anonymous'; end if; end $$;

-- the same material: a batch's pieces by their batch; loose stock by the laser job, or the packet the pieces left for the laser
create or replace function public.polish_same_source(a public.polish_jobs, a_laser uuid, b public.polish_jobs, b_laser uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case when a.batch_id is not null or b.batch_id is not null then coalesce(a.batch_id = b.batch_id, false)
    else a_laser = b_laser or exists (select 1 from laser_job_inputs x join laser_job_inputs y on y.from_box_id = x.from_box_id where x.job_id = a_laser and y.job_id = b_laser) end $$;

-- the laser job a polish job came from (null: not from the laser)
create or replace function public.polish_laser_of(p_job uuid) returns uuid language sql stable security definer set search_path = public as $$
  select s.job_id from handovers h join laser_sends s on s.id = h.send_id where h.id = p_job and h.kind = 'polish' $$;

-- the open card a lot from the laser belongs on (null: none, it is a card of its own)
create or replace function public.polish_join_target(p_job uuid) returns uuid language sql stable security definer set search_path = public as $$
  select j.id from polish_jobs n join polish_jobs j on j.id <> n.id and j.site_id = n.site_id
    join handovers h on h.id = j.id and h.kind = 'polish' and h.status = 'accepted' join laser_sends s on s.id = h.send_id
   where n.id = p_job and polish_laser_of(n.id) is not null
     and j.status = 'issued' and j.deleted_at is null and j.part_of is null and j.merged_into is null
     and j.after_cycle is not distinct from n.after_cycle and j.side = n.side and j.sides = n.sides and j.rework_reason is not distinct from n.rework_reason
     and polish_same_source(n, polish_laser_of(n.id), j, s.job_id)
     and not exists (select 1 from polish_job_pieces a join polish_job_pieces b on b.cell_id = a.cell_id where a.job_id = j.id and b.job_id = n.id)
   order by j.issued_at, j.id limit 1 $$;

-- what arrived, written once (before anything moves)
create or replace function public.polish_wave_note(p_job uuid, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare n polish_jobs; s laser_sends; prev uuid;
begin
  select * into n from polish_jobs where id = p_job and deleted_at is null and status = 'issued' and part_of is null and merged_into is null;
  if n.id is null or exists (select 1 from polish_waves where receipt_job_id = n.id) then return; end if;
  select s2.* into s from handovers h join laser_sends s2 on s2.id = h.send_id where h.id = n.id and h.kind = 'polish';
  if s.id is null then return; end if;   -- not from the laser
  select j.id into prev from polish_jobs j where j.id <> n.id and j.site_id = n.site_id and j.status = 'received' and j.deleted_at is null and j.part_of is null and j.merged_into is null
     and j.after_cycle is not distinct from n.after_cycle and polish_laser_of(j.id) is not null and polish_same_source(n, s.job_id, j, polish_laser_of(j.id))
   order by j.issued_at desc, j.id limit 1;
  insert into polish_waves(receipt_job_id, job_id, wave_no, pcs, ct, pieces, sent_at, accepted_at, sent_by, approved_by, follows_job_id)
  select n.id, n.id, 1, count(*), polish_weight_in(n.id), coalesce(jsonb_agg(jsonb_build_object('id', piece_id, 'no', piece_no, 'type', piece_type) order by cell_no), '[]'::jsonb),
         s.at, p_at, s.person_id, s.approved_by, prev
    from polish_job_pieces where job_id = n.id;
end $$;

-- 0188's join, now for a wave of the same batch / source packet
create or replace function public.polish_join(p_job uuid, p_at timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare n polish_jobs; t polish_jobs; tid uuid; wn numeric; wt numeric; top int; moved int;
begin
  select * into n from polish_jobs where id = p_job and deleted_at is null and status = 'issued' and part_of is null and merged_into is null;
  if n.id is null or polish_laser_of(n.id) is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('polish join ' || coalesce(n.batch_id, n.site_id)::text));   -- two accepts at once: one after the other
  perform polish_wave_note(n.id, p_at);
  tid := polish_join_target(n.id);
  if tid is null then return null; end if;
  select * into t from polish_jobs where id = tid for update;
  select * into n from polish_jobs where id = p_job for update;
  if t.status <> 'issued' or t.deleted_at is not null then return null; end if;   -- sent back while we waited
  -- what each brought: the explicit ct, else what its wave wrote down when it arrived
  wt := coalesce(t.weight_in, polish_weight_in(t.id)); wn := coalesce(n.weight_in, (select ct from polish_waves where receipt_job_id = n.id), polish_weight_in(n.id));
  perform polish_wave_note(t.id, t.issued_at);
  perform polish_receipt_keep(t.id, wt); perform polish_receipt_keep(n.id, wn);
  select count(*) into moved from polish_job_pieces where job_id = n.id;
  -- batch pieces keep their cell number (one batch); stock pieces are numbered on after every number this card ever had (parts sent back too)
  if n.batch_id is null then
    select coalesce(max(p.cell_no), 0) into top from polish_job_pieces p join polish_jobs j on j.id = p.job_id where t.id in (j.id, j.part_of);
    update polish_job_pieces p set cell_no = top + x.r from (select id, row_number() over (order by cell_no) r from polish_job_pieces where job_id = n.id) x where p.id = x.id;
  end if;
  update polish_job_pieces set job_id = t.id where job_id = n.id;
  update polish_jobs set weight_in = wt + wn, notes = concat_ws(' · ', nullif(notes, ''), 'Joined ' || n.job_no || ' (+' || moved || ' pcs)') where id = t.id;   -- one of the two not known: not known
  update polish_jobs set merged_into = t.id, weight_in = wn, deleted_at = p_at where id = n.id;
  update polish_waves set job_id = t.id, wave_no = (select coalesce(max(wave_no), 0) + 1 from polish_waves where job_id = t.id), follows_job_id = null where receipt_job_id = n.id;
  -- a draft that says what its total was weighed with ("for") is left alone: the phone sees the pieces changed and asks to weigh again.
  -- One of an old phone does not: as 0188, its total and photo are taken out and the version moves on.
  update work_drafts set data = data - 'total' - 'photos', version = version + 1, updated_at = now()
   where kind = 'polish' and ref_id = t.id and data is not null and not (data ? 'for') and (data ? 'total' or data ? 'photos');
  return t.id;
end $$;

-- one later wave taken off the card again (sent by mistake): it becomes its own job once more, then that job is cancelled the normal way
create or replace function public.polish_wave_cancel(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare t polish_jobs; w polish_waves; ids uuid[]; why text := nullif(trim(coalesce(p->>'reason', '')), ''); r jsonb; came numeric; gone numeric;
begin
  if not can('polish.supervise') then raise exception 'NOT_ALLOWED: Cancel a polish job'; end if;   -- also checked by the save (sync_apply); Admin / Shift Incharge
  select * into t from polish_jobs where id = (p->>'job_id')::uuid for update;
  if t.id is null or t.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  select * into w from polish_waves where job_id = t.id and wave_no = (p->>'wave')::int for update;
  if w.receipt_job_id is null then raise exception 'UNKNOWN_WAVE'; end if;
  if w.cancelled_at is not null then return jsonb_build_object('job_id', t.id, 'already', true); end if;
  if t.status <> 'issued' or t.deleted_at is not null then raise exception 'POLISH_JOB_IS_%', upper(t.status); end if;
  if why is null then raise exception 'REASON_REQUIRED'; end if;
  if w.receipt_job_id = t.id then raise exception 'FIRST_WAVE (the first wave is the card itself: cancel the whole job)'; end if;
  ids := array(select (e->>'id')::uuid from jsonb_array_elements(w.pieces) e);
  if (select count(*) from polish_job_pieces where job_id = t.id and piece_id = any(ids)) <> w.pcs then
    raise exception 'WAVE_PARTLY_SENT (some pieces of this wave already went back)'; end if;
  update polish_job_pieces set job_id = w.receipt_job_id where job_id = t.id and piece_id = any(ids);
  update polish_jobs set deleted_at = null, merged_into = null, weight_in = w.ct where id = w.receipt_job_id;
  update polish_waves set cancelled_at = p_at, cancelled_by = current_person_id(), cancel_reason = why where receipt_job_id = w.receipt_job_id;
  -- the card's ct again: what the waves that stay brought, less what parts took back already. One of them not weighed: not known (null, never 0)
  select case when count(*) = count(ct) then sum(ct) end into came from polish_waves where job_id = t.id and cancelled_at is null;
  select case when count(*) = count(weight_in) then coalesce(sum(weight_in), 0) end into gone from polish_jobs where part_of = t.id and deleted_at is null and status <> 'cancelled';
  update polish_jobs set weight_in = case when came - gone > 0 then came - gone end, notes = concat_ws(' · ', nullif(notes, ''), 'Wave ' || w.wave_no || ' taken off (' || w.pcs || ' pcs)') where id = t.id;
  update work_drafts set data = data - 'total' - 'photos', version = version + 1, updated_at = now()
   where kind = 'polish' and ref_id = t.id and data is not null and not (data ? 'for') and (data ? 'total' or data ? 'photos');
  r := polish_cancel(jsonb_build_object('job_id', w.receipt_job_id, 'reason', why), p_at);
  return jsonb_build_object('job_id', t.id, 'job_no', t.job_no, 'wave', w.wave_no, 'pcs', w.pcs, 'stock_back', r->'stock_back');
end $$;

-- the lot an open card is being filled from: how many pieces it has, how many reached polish (this card and earlier ones) and where the others are.
-- A batch is counted by its cells, loose stock by the pieces of its laser jobs. null: not from the laser, or not a clean count (Slice / Seed Remove
-- change the pieces).
create or replace function public.polish_wave_source(p_job uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t polish_jobs; cards uuid[]; jobs uuid[]; res jsonb;
begin
  select * into t from polish_jobs where id = p_job and status = 'issued' and deleted_at is null and part_of is null and merged_into is null;
  if t.id is null or not exists (select 1 from polish_waves where job_id = t.id and cancelled_at is null)
     or exists (select 1 from handovers where id = t.id and status <> 'accepted') then return null; end if;
  if t.batch_id is not null then   -- every card of this batch in this round
    cards := array(select id from polish_jobs where batch_id = t.batch_id and after_cycle is not distinct from t.after_cycle);
  else   -- this card and the ones it follows
    with recursive up(id) as (select t.id union select w.follows_job_id from up join polish_waves w on w.job_id = up.id where w.follows_job_id is not null) select array_agg(id) into cards from up;
  end if;
  jobs := array(select distinct polish_laser_of(receipt_job_id) from polish_waves where job_id = any(cards) and cancelled_at is null);
  if t.batch_id is not null then   -- and a laser job that holds pieces of the batch and sent none yet
    jobs := jobs || array(select distinct i.job_id from laser_job_inputs i join laser_jobs l on l.id = i.job_id join batch_cells c on c.batch_id = t.batch_id and i.piece_id in (c.block_id, c.seed_id)
      where i.status = 'pending' and l.deleted_at is null and l.status <> 'cancelled' and i.job_id <> all(jobs));
  end if;
  if exists (select 1 from laser_jobs where id = any(jobs) and processes && array['Slice', 'Seed Remove']) then return null; end if;

  with made as (   -- pieces the laser jobs worked on or still hold: id as the laser knows it
    select i.piece_id id, i.status = 'pending' pending from laser_job_inputs i where i.job_id = any(jobs) and i.status <> 'cancelled' and i.piece_type in ('block', 'seed')
    union all select o.piece_id, false from laser_job_outputs o where o.job_id = any(jobs) and o.deleted_at is null and o.piece_type in ('block', 'seed') and o.role in ('cell_piece', 'same_piece')
    union all select coalesce(c.block_id, c.seed_id), true from laser_job_inputs i join chocolates ch on ch.id = i.piece_id join batch_cells c on c.batch_id = ch.batch_id and c.held_at_cycle is null
       where i.job_id = any(jobs) and i.status = 'pending' and i.piece_type = 'chocolate' and ch.batch_id = t.batch_id
  ), lot as (   -- one row per piece: its ids, and whether it is still at the laser
    select coalesce(c.seed_id, c.block_id) key, array_remove(array[c.seed_id, c.block_id], null) ids, bool_or(m.pending) pending,
           coalesce(c.held_at_cycle = t.after_cycle + 1 and c.released_at is null, false) held
      from made m join batch_cells c on c.batch_id = t.batch_id and m.id in (c.block_id, c.seed_id) and c.deleted_at is null group by c.id
    union all select m.id, array[m.id], bool_or(m.pending),
           exists (select 1 from handovers h join laser_sends s on s.id = h.send_id where s.job_id = any(jobs) and h.reason = 'Held at the approval' and h.pieces @> jsonb_build_array(jsonb_build_object('id', m.id)))
      from made m where t.batch_id is null group by m.id
  ), got as (select (e->>'id')::uuid id, w.job_id from polish_waves w, jsonb_array_elements(w.pieces) e where w.job_id = any(cards) and w.cancelled_at is null
  ), coming as (   -- accepted by nobody yet, and it will join this card
    select pp.piece_id id from polish_jobs n join handovers h on h.id = n.id and h.kind = 'polish' and h.status = 'pending_receipt' join polish_job_pieces pp on pp.job_id = n.id
     where n.site_id = t.site_id and n.status = 'issued' and n.deleted_at is null and polish_join_target(n.id) = t.id
  ), gate as (   -- sent by the laser, not yet released to polish
    select (e->>'id')::uuid id from handovers h join laser_sends s on s.id = h.send_id, jsonb_array_elements(h.pieces) e where s.job_id = any(jobs) and h.gate = 'polish' and h.status = 'pending_receipt'
  ), sorted as (
    select case when exists (select 1 from got g where g.id = any(l.ids) and g.job_id = t.id) then 'here'
                when exists (select 1 from got g where g.id = any(l.ids)) then 'earlier'
                when exists (select 1 from coming x where x.id = any(l.ids)) then 'waiting'
                when exists (select 1 from gate x where x.id = any(l.ids)) then 'approval'
                when l.held then 'held' when l.pending then 'at_laser' else 'other' end spot
      from lot l)
  select jsonb_build_object('total', count(*), 'received', count(*) filter (where spot in ('here', 'earlier'))) || jsonb_strip_nulls(jsonb_build_object(
      'earlier', nullif(count(*) filter (where spot = 'earlier'), 0), 'at_laser', nullif(count(*) filter (where spot = 'at_laser'), 0), 'held', nullif(count(*) filter (where spot = 'held'), 0),
      'waiting', nullif(count(*) filter (where spot = 'waiting'), 0), 'approval', nullif(count(*) filter (where spot = 'approval'), 0), 'other', nullif(count(*) filter (where spot = 'other'), 0)))
    into res from sorted;
  return case when (res->>'received')::int > 0 then res end;
end $$;

-- what a phone reads about a card's waves
create or replace function public.polish_wave_json(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'waves', (select jsonb_agg(jsonb_build_object('no', w.wave_no, 'pcs', w.pcs, 'ct', w.ct, 'at', w.accepted_at,
                 'by', (select name from people where id = w.sent_by), 'ok_by', (select name from people where id = w.approved_by),
                 'here', (select count(*) from polish_job_pieces x where x.job_id = w.job_id and x.piece_id in (select (e->>'id')::uuid from jsonb_array_elements(w.pieces) e)),
                 'off', case when w.cancelled_at is not null then true end,
                 -- which pieces, so each row can say its wave: only when there is more than one
                 'ids', case when w.cancelled_at is null and (select count(*) from polish_waves y where y.job_id = p_job and y.cancelled_at is null) > 1
                             then (select jsonb_agg(e->'id') from jsonb_array_elements(w.pieces) e) end) order by w.wave_no) from polish_waves w where w.job_id = p_job),
    'source', polish_wave_source(p_job),
    'follows', (select j.job_no from polish_waves w join polish_jobs j on j.id = w.follows_job_id where w.job_id = p_job and w.follows_job_id is not null order by w.wave_no limit 1),
    'followed_by', (select string_agg(j.job_no, ', ' order by j.issued_at) from polish_waves w join polish_jobs j on j.id = w.job_id
                     where w.follows_job_id = p_job and j.deleted_at is null and j.status <> 'cancelled'),
    -- not accepted yet: the card it will join
    'joins', (select x.job_no from handovers h, polish_jobs x where h.id = p_job and h.kind = 'polish' and h.status = 'pending_receipt' and x.id = polish_join_target(p_job)))) $$;

select pg_temp.patch('public.polish_job_json(uuid)', '/* 0203 */', $q$  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job$q$,
  $q$  || polish_wave_json(j.id) /* 0203 */
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job$q$);
select pg_temp.patch('public.polish_cancel(jsonb, timestamptz)', '/* 0203 */', $q$  if j.status = 'cancelled' then$q$,
  $q$  if p ? 'wave' then return polish_wave_cancel(p, p_at); end if;   /* 0203 */
  if j.status = 'cancelled' then$q$);

-- ── the waves of before (rows added to the new table only). A job that was joined kept its own receipt (0188), written at the join: parts it
-- had sent back before that are added again. One that was never joined has its pieces on it and on the parts it sent back.
with rec as (
  select j.id rid, coalesce(j.merged_into, j.id) card, coalesce(h.done_at, j.issued_at) got_at, s.at sent_at, s.person_id, s.approved_by, h.pieces kept, h.receipt_ct,
    j.weight_in, j.status, j.deleted_at
  from polish_jobs j join handovers h on h.id = j.id and h.kind = 'polish' and h.status = 'accepted' join laser_sends s on s.id = h.send_id
  where j.part_of is null and (j.deleted_at is null or j.merged_into is not null)
    and not exists (select 1 from polish_waves w where w.receipt_job_id = j.id)
), gone as (   -- parts sent back that are not in the kept receipt (a part made after it has pieces = [] on its hand-over)
  select r.rid, count(*) n, case when count(*) = count(y.weight_in) then sum(y.weight_in) end ct,
    (select jsonb_agg(jsonb_build_object('id', p.piece_id, 'no', p.piece_no, 'type', p.piece_type) order by p.cell_no) from polish_job_pieces p join polish_jobs z on z.id = p.job_id
       left join handovers zh on zh.id = z.id where z.part_of = r.rid and zh.pieces is null) pieces
  from rec r join polish_jobs y on y.part_of = r.rid left join handovers yh on yh.id = y.id where yh.pieces is null group by r.rid
), got as (
  select r.rid, r.card, r.got_at, r.sent_at, r.person_id, r.approved_by,
    coalesce(r.kept, (select coalesce(jsonb_agg(jsonb_build_object('id', p.piece_id, 'no', p.piece_no, 'type', p.piece_type) order by p.cell_no), '[]'::jsonb) from polish_job_pieces p where p.job_id = r.rid))
      || coalesce(g.pieces, '[]'::jsonb) pieces,
    case when g.rid is not null then coalesce(r.receipt_ct, r.weight_in) + g.ct
         else coalesce(r.receipt_ct, r.weight_in, (select ps.weight_in from polish_sends ps where ps.job_id = r.rid and ps.deleted_at is null limit 1),
                       case when r.status = 'issued' and r.deleted_at is null then polish_weight_in(r.rid) end) end ct
  from rec r left join gone g on g.rid = r.rid
)
insert into polish_waves(receipt_job_id, job_id, wave_no, pcs, ct, pieces, sent_at, accepted_at, sent_by, approved_by)
select rid, card, coalesce((select max(wave_no) from polish_waves w where w.job_id = got.card), 0) + row_number() over (partition by card order by (rid = card) desc, got_at, rid),
       jsonb_array_length(pieces), ct, pieces, sent_at, got_at, person_id, approved_by
  from got
on conflict do nothing;

-- ── rights: only inside a save or a read above
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('polish_join', 'polish_same_source', 'polish_laser_of', 'polish_join_target', 'polish_wave_note', 'polish_wave_cancel', 'polish_wave_source', 'polish_wave_json') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
end $$;

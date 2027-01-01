-- 0209 (owner 01-01-2027, Pearl Exim SOP): trial runs are done with REJECT pieces, and what comes out of a trial run is REJECT again.
--  · Worked out, never copied onto the pieces: a block / seed / chocolate that was in a trial batch (or was cut from one) is REJECT until an
--    Admin or the Owner releases it by name, with a reason (kind 'trial.release'). A later trial run makes it REJECT again.
--  · Counted trial batches: every batch made with pieces from the Rejection Box, and every "Trial run" batch made from the day this file ran.
--    Older "Trial run" batches made from good stock keep their pieces as they are.
--  · REJECT means: only the Rejection Box takes it; a batch that is not a trial run, a laser issue (a whole chocolate may still be separated),
--    a polish issue, an Owner issue and an OK verdict of the hold audit are all refused.
-- Additive and re-runnable: two new tables, new functions; live functions are patched, never rewritten. No existing row is changed.
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0209: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. the record: when the rule started, and what was released ─────────────
create table if not exists public.trial_rule_start (one boolean primary key default true check (one), started_at timestamptz not null default now());
insert into public.trial_rule_start(one) values (true) on conflict do nothing;

create table if not exists public.trial_releases (
  id uuid not null,               -- the phone's id of the release: a second send does nothing
  piece_id uuid not null,         -- a block, a seed or a whole chocolate
  batch_ids uuid[] not null,      -- the trial runs it is released from; a later one makes it REJECT again
  piece_type text not null check (piece_type in ('block', 'seed', 'chocolate')),
  piece_no text not null,
  site_id uuid not null references public.sites(id),
  reason text not null,
  released_by uuid not null references public.people(id),
  released_at timestamptz not null default now(),
  device_id uuid,
  primary key (id, piece_id));
create index if not exists trial_releases_piece on public.trial_releases(piece_id);

create index if not exists blocks_chocolate_idx on public.blocks(chocolate_id) where chocolate_id is not null;
create index if not exists blocks_parent_idx on public.blocks(parent_block_id) where parent_block_id is not null;
create index if not exists seeds_from_block_idx on public.seeds(from_block_id) where from_block_id is not null;
create index if not exists seeds_from_batch_idx on public.seeds(from_batch_id) where from_batch_id is not null;

do $$ declare t text; begin   -- read and written only through the functions below
  foreach t in array array['trial_rule_start', 'trial_releases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

create or replace function public.trial_releases_keep() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'TRIAL_RELEASES_ARE_KEPT'; end $$;
drop trigger if exists trial_releases_keep on public.trial_releases;
create trigger trial_releases_keep before update or delete on public.trial_releases for each row execute function public.trial_releases_keep();

-- ── 2. the rule ────────────────────────────────────────────────────────────
create or replace function public.trial_counts(p_batch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from batches b where b.id = p_batch and b.deleted_at is null and b.is_trial
                   and (b.from_reject or b.created_at >= (select started_at from trial_rule_start))) $$;

-- the trial runs that make this piece REJECT now (empty = it is not): its own, and those of what it was cut from, less what was released
create or replace function public.trial_batches(p_piece uuid) returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare found uuid[]; up uuid;
begin
  if p_piece is null then return '{}'; end if;
  select coalesce(array_agg(distinct x.b), '{}') into found from (
    select batch_id b from batch_cells where block_id = p_piece and deleted_at is null
    union all select batch_id from batch_cells where seed_id = p_piece and deleted_at is null
    union all select c.batch_id from blocks k join chocolates c on c.id = k.chocolate_id where k.id = p_piece
    union all select y.batch_id from blocks k join chocolates c on c.id = k.chocolate_id join cycles y on y.id = c.origin_cycle_id where k.id = p_piece
    union all select batch_id from chocolates where id = p_piece
    union all select y.batch_id from chocolates c join cycles y on y.id = c.origin_cycle_id where c.id = p_piece
    union all select from_batch_id from seeds where id = p_piece) x
   where x.b is not null and trial_counts(x.b);
  for up in select parent_block_id from blocks where id = p_piece and parent_block_id is not null
            union select from_block_id from seeds where id = p_piece and from_block_id is not null loop
    found := found || trial_batches(up);
  end loop;
  return array(select distinct b from unnest(found) b
                where not exists (select 1 from trial_releases r where r.piece_id = p_piece and b = any(r.batch_ids)));
end $$;

create or replace function public.trial_reject(p_piece uuid) returns boolean language sql stable security definer set search_path = public as $$
  select cardinality(trial_batches(p_piece)) > 0 $$;

-- every piece and chocolate in stock that is REJECT for this reason (the phone marks them and keeps them out of the Laser and Polish lists)
create or replace function public.trial_reject_ids() returns uuid[] language sql stable security definer set search_path = public as $$
  with recursive t as (select b.id from batches b where b.deleted_at is null and b.is_trial and (b.from_reject or b.created_at >= (select started_at from trial_rule_start))),
  ch as (select c.id from chocolates c join t on t.id = c.batch_id
         union select c.id from cycles y join t on t.id = y.batch_id join chocolates c on c.origin_cycle_id = y.id),
  seen(id) as (
    select * from (
      select x.block_id from batch_cells x join t on t.id = x.batch_id where x.deleted_at is null and x.block_id is not null
      union select x.seed_id from batch_cells x join t on t.id = x.batch_id where x.deleted_at is null and x.seed_id is not null
      union select k.id from blocks k join ch on ch.id = k.chocolate_id
      union select s.id from seeds s join t on t.id = s.from_batch_id
      union select id from ch) a(id)
    union
    select c.id from seen join lateral (select id from blocks where parent_block_id = seen.id union all select id from seeds where from_block_id = seen.id) c on true),
  vis as (select array(select visible_site_ids()) s),
  stock as (
    select k.id from blocks k, vis where k.id in (select id from seen) and k.deleted_at is null and k.status not in ('consumed', 'scrapped', 'issued') and k.site_id = any(vis.s)
    union select s.id from seeds s, vis where s.id in (select id from seen) and s.deleted_at is null and s.status not in ('consumed', 'scrapped', 'issued') and s.site_id = any(vis.s)
    union select c.id from chocolates c, vis where c.id in (select id from seen) and c.deleted_at is null and c.status not in ('consumed', 'completed') and c.site_id = any(vis.s))
  select coalesce(array_agg(id), '{}') from stock where trial_reject(id) $$;

-- the Admin's / Owner's list of them, to release one by name (null for anyone else)
create or replace function public.trial_reject_list() returns jsonb language sql stable security definer set search_path = public as $$
  with u as (select unnest(trial_reject_ids()) id)
  select case when exists (select 1 from people p where p.id = current_person_id() and (p.role = 'admin' or coalesce(p.is_owner, false))) then
    coalesce((select jsonb_agg(to_jsonb(x) order by x.no) from (
      select k.id, 'block' type, k.block_no no, k.status, k.height, k.weight from blocks k join u on u.id = k.id
      union all select s.id, 'seed', s.seed_no, s.status, s.height, s.weight from seeds s join u on u.id = s.id
      union all select c.id, 'chocolate', c.chocolate_no, c.status, c.height, coalesce(c.current_weight, c.weight) from chocolates c join u on u.id = c.id) x), '[]'::jsonb) end
 $$;

-- the box rules and every screen that reads them: REJECT
select pg_temp.patch('public.box_piece_state(uuid)', '/* 0209 */', $q$begin
  select * into bc from batch_cells$q$, $q$begin
  if trial_reject(p_id) then return 'reject'; end if; /* 0209 */
  select * into bc from batch_cells$q$);

-- ── 3. after every save: nothing REJECT from a trial goes on as good stock ──
create or replace function public.trial_guard(p_kind text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare no text; jid uuid := nullif(p->>'job_id', '')::uuid;
begin
  if p_kind in ('batch.load', 'batch.pieces', 'batch.continue', 'batch.next') then
    select coalesce(k.block_no, s.seed_no) into no from batch_cells c join batches b on b.id = c.batch_id
      left join blocks k on k.id = c.block_id left join seeds s on s.id = c.seed_id
     where c.batch_id = nullif(p->>'batch_id', '')::uuid and not b.is_trial and c.deleted_at is null and c.held_at_cycle is null
       and (c.created_at = transaction_timestamp()   -- put on the holder by this save
            -- or named by it: a piece that was in this batch before is put back on its old row
            or coalesce(c.block_id, c.seed_id)::text = p->>'piece_id'
            or coalesce(c.block_id, c.seed_id)::text in (select y->>'piece_id' from jsonb_array_elements(case when jsonb_typeof(p->'add') = 'array' then p->'add' else '[]'::jsonb end) y))
       and trial_reject(coalesce(c.block_id, c.seed_id)) limit 1;
  elsif p_kind = 'laser.issue' then
    select i.piece_no into no from laser_job_inputs i join laser_jobs j on j.id = i.job_id
     where i.job_id = jid and i.status <> 'cancelled' and trial_reject(i.piece_id)
       -- a whole chocolate is still separated into its pieces (they stay REJECT); nothing is faced or sliced
       and not (i.piece_type = 'chocolate' and coalesce(j.processes, '{}') <> '{}' and j.processes <@ array['Side DLC', 'Separate']) limit 1;
  elsif p_kind = 'polish.issue' then
    select x.piece_no into no from polish_job_pieces x where x.job_id = jid and not x.held and trial_reject(x.piece_id) limit 1;
  elsif p_kind = 'owner.issue' then
    select x.piece_no into no from owner_issue_pieces x where x.issue_id = nullif(p->>'issue_id', '')::uuid and trial_reject(x.piece_id) limit 1;
  elsif p_kind = 'hold.audit' then
    select x.piece_no into no from hold_handover_pieces x where x.handover_id = nullif(p->>'handover_id', '')::uuid and x.final = 'OK' and trial_reject(x.piece_id) limit 1;
  end if;
  if no is not null then
    raise exception 'TRIAL_REJECT (% came out of a trial run, so it is REJECT. To use it as good stock, an Admin or the Owner releases it first)', no;
  end if;
end $$;

select pg_temp.patch('public.sync_push(jsonb)', 'trial_guard', $q$        perform box_after(it->>'kind', it->'payload');$q$,
$q$        perform box_after(it->>'kind', it->'payload');
        perform trial_guard(it->>'kind', it->'payload'); /* 0209 */$q$);

-- ── 4. the release: an Admin with their own PIN, or the Owner, by name and with a reason ──
create or replace function public.trial_release(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare who uuid := final_approver(p - 'final_approved_by'); me people; rid uuid := nullif(p->>'release_id', '')::uuid; why text := nullif(trim(p->>'reason'), '');
  pid uuid; kind text; no text; site uuid; bs uuid[]; done text[] := '{}';
begin
  if who is null then
    select * into me from people where id = current_person_id();
    if coalesce(me.is_owner, false) and nullif(p->>'signed_by', '') is null then who := me.id; end if;
  end if;
  if who is null then raise exception 'ADMIN_ONLY (an Admin with their own PIN, or the Owner, releases a trial-run piece)'; end if;
  if why is null then raise exception 'REASON_REQUIRED (say why this trial-run piece is good stock again)'; end if;
  if rid is null then raise exception 'BAD_REQUEST'; end if;
  if jsonb_typeof(p->'piece_ids') is distinct from 'array' or jsonb_array_length(p->'piece_ids') = 0 then raise exception 'NO_PIECES'; end if;
  if jsonb_array_length(p->'piece_ids') > 200 then raise exception 'TOO_MANY_PIECES (200 at a time)'; end if;
  for pid in select value::uuid from jsonb_array_elements_text(p->'piece_ids') order by 1 loop
    continue when exists (select 1 from trial_releases r where r.id = rid and r.piece_id = pid);
    select x.t, x.no, x.site into kind, no, site from (
      select 'block' t, block_no no, site_id site from blocks where id = pid and deleted_at is null
      union all select 'seed', seed_no, site_id from seeds where id = pid and deleted_at is null
      union all select 'chocolate', chocolate_no, site_id from chocolates where id = pid and deleted_at is null) x;
    if no is null or site not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
    bs := trial_batches(pid);
    if cardinality(bs) = 0 then raise exception 'NOT_A_TRIAL_PIECE (%)', no; end if;
    insert into trial_releases(id, piece_id, batch_ids, piece_type, piece_no, site_id, reason, released_by, released_at, device_id)
    values (rid, pid, bs, kind, no, site, why, who, least(coalesce(p_at, now()), now()), (current_device()).id);
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (kind, pid, no, 'trial_released', p_at, bs[1], site, 'Released from trial-run REJECT · ' || why, who, 'trial_releases', rid);
    done := done || no;
  end loop;
  return jsonb_build_object('release_id', rid, 'pieces', coalesce(array_length(done, 1), 0), 'nos', to_jsonb(done));
end $$;

select pg_temp.patch('public.sync_required_permission(text)', 'trial.release', $q$when 'box.check' then '*'$q$, $q$when 'trial.release' then '*' when 'box.check' then '*'$q$);
select pg_temp.patch('public.sync_apply(text,jsonb,timestamptz)', '''trial.release'', ''hold.audit''', $q$'recipe.change', 'hold.audit'$q$, $q$'recipe.change', 'trial.release', 'hold.audit'$q$);
select pg_temp.patch('public.sync_apply(text,jsonb,timestamptz)', 'trial_release(p, p_at)', $q$  if p_kind = 'box.check' then return box_check(p, p_at); end if;$q$,
$q$  if p_kind = 'trial.release' then return trial_release(p, p_at); end if;   -- 0209
  if p_kind = 'box.check' then return box_check(p, p_at); end if;$q$);

-- ── 5. what the phone reads: the list on the floor, and "put in the Rejection Box" ──
select pg_temp.patch('public.floor_pieces()', 'trial_reject_ids', $q$  select jsonb_build_object(
    'seeds', $q$, $q$  select jsonb_build_object(
    'trial_reject', to_jsonb(trial_reject_ids()),
    'seeds', $q$);
select pg_temp.patch('public.box_waiting()', '/* 0209 */', $q$'packet_no', (select box_no from storage_boxes where id = w.packet_id), $q$,
$q$'packet_no', (select box_no from storage_boxes where id = w.packet_id), /* 0209 */ 'to_box', case when w.box_id is null and exists (select 1 from unnest(w.blocks || w.seeds) u where trial_reject(u))
      then coalesce(vault_box_no(w.site_id, 'reject'), w.to_box) else w.to_box end, $q$);

do $$
declare r text; f text;
begin
  foreach f in array array['trial_releases_keep()', 'trial_counts(uuid)', 'trial_batches(uuid)', 'trial_reject(uuid)', 'trial_reject_ids()', 'trial_guard(text,jsonb)', 'trial_release(jsonb,timestamptz)'] loop
    execute format('revoke all on function public.%s from public', f);
    foreach r in array array['anon', 'authenticated', 'anonymous'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function public.%s from %I', f, r); end if;
    end loop;
  end loop;
  revoke all on function public.trial_reject_list() from public;   -- read by a signed-in Admin / Owner, like the hold box
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.box_board()', 'execute') then
      execute format('grant execute on function public.trial_reject_list() to %I', r); end if;
  end loop;
end $$;

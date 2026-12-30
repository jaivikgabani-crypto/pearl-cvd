-- 0204 (owner 30-12-2026, PR #185): two-stage Hold handover and Deenanath audit.
-- Stage 1 (hold.handover, the right of starting a cycle): held pieces, a proposed OK / REJECT for each, one total ct → "with Deenanath".
-- Stage 2 (hold.audit, the signed-in person is an Admin or the Owner): every piece checked again, final OK / REJECT, final ct per group →
--   one packet per group, OK into the OK Box or the Loading Box, REJECT into the Rejection Box.
-- Both stages stay on record: what stage 1 said is never written over (guard triggers). Pieces waiting for stage 2 are locked.
-- The run and cycle a piece was held AFTER (the last finished cycle it grew in, never the next one) are kept with stage 1 and said on the
-- handover, the packets and their labels.
-- Additive and re-runnable: two new tables, new functions and triggers; live functions are patched, never rewritten.
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0204: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. the record
create table if not exists public.hold_handovers (
  id uuid primary key,   -- the phone's id: a second send of the same save does nothing
  site_id uuid not null references public.sites(id),
  status text not null default 'pending' check (status in ('pending', 'verified', 'cancelled')),
  -- stage 1, never changed
  proposed_by uuid not null references public.people(id),
  proposed_at timestamptz not null,
  proposed_ct numeric not null check (proposed_ct > 0),
  note text,
  device_id uuid,
  -- stage 2
  verified_by uuid references public.people(id),
  verified_at timestamptz,
  ok_ct numeric check (ok_ct > 0),
  reject_ct numeric check (reject_ct > 0),
  verify_note text,
  packets jsonb,
  -- stage 1 taken back before stage 2
  cancelled_by uuid references public.people(id),
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now());
create index if not exists hold_handovers_open on public.hold_handovers(site_id, proposed_at desc) where status = 'pending';
create index if not exists hold_handovers_recent on public.hold_handovers(site_id, proposed_at desc);

create table if not exists public.hold_handover_pieces (
  handover_id uuid not null references public.hold_handovers(id),
  cell_id uuid not null references public.batch_cells(id),
  batch_id uuid not null references public.batches(id),
  piece_type text not null check (piece_type in ('block', 'seed')),
  piece_id uuid not null,
  piece_no text not null,
  cell_no int,
  -- stage 1, never changed
  proposed text not null check (proposed in ('OK', 'REJECT')),
  proposed_why text,
  box_before uuid references public.storage_boxes(id),
  ran jsonb,   -- {machine, first_machine, run, cycle, trial}: what it was held after (cycle null = held before its first cycle)
  height numeric,
  -- stage 2
  final text check (final in ('OK', 'REJECT')),
  final_why text,
  packet_id uuid references public.storage_boxes(id),
  round_over boolean not null default false,   -- the piece has left this hold since (back in its batch, or released)
  primary key (handover_id, cell_id));
create index if not exists hold_handover_pieces_cell on public.hold_handover_pieces(cell_id);
create index if not exists hold_handover_pieces_piece on public.hold_handover_pieces(piece_id);

do $$ declare t text; begin   -- read and written only through the functions below
  foreach t in array array['hold_handovers', 'hold_handover_pieces'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

-- stage 1 is never written over, a closed handover is never changed, nothing is deleted
create or replace function public.hold_record_keep() returns trigger language plpgsql set search_path = public as $$
declare o jsonb := to_jsonb(old); n jsonb;
begin
  if tg_op = 'DELETE' then raise exception 'HOLD_RECORD_IS_KEPT'; end if;
  n := to_jsonb(new);
  if tg_table_name = 'hold_handovers' then
    if o->>'status' <> 'pending' then raise exception 'HOLD_RECORD_IS_KEPT (this handover is closed)'; end if;
    if exists (select 1 from unnest(array['id', 'site_id', 'proposed_by', 'proposed_at', 'proposed_ct', 'note', 'device_id']) k where o->k is distinct from n->k) then raise exception 'STAGE_1_IS_KEPT'; end if;
  else
    if exists (select 1 from unnest(array['handover_id', 'cell_id', 'batch_id', 'piece_type', 'piece_id', 'piece_no', 'cell_no', 'proposed', 'proposed_why', 'box_before', 'ran', 'height']) k where o->k is distinct from n->k) then raise exception 'STAGE_1_IS_KEPT'; end if;
    if o->>'final' is not null and (o->'final' is distinct from n->'final' or o->'final_why' is distinct from n->'final_why') then raise exception 'HOLD_RECORD_IS_KEPT (this piece is verified)'; end if;
  end if;
  return new;
end $$;
drop trigger if exists hold_record_keep on public.hold_handovers;
create trigger hold_record_keep before update or delete on public.hold_handovers for each row execute function public.hold_record_keep();
drop trigger if exists hold_record_keep on public.hold_handover_pieces;
create trigger hold_record_keep before update or delete on public.hold_handover_pieces for each row execute function public.hold_record_keep();

-- ── 2. a piece that is with Deenanath is not moved, released, decided, scrapped or boxed by anything but stage 2
create or replace function public.hold_pending(p_piece uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from hold_handover_pieces x join hold_handovers h on h.id = x.handover_id where x.piece_id = p_piece and h.status = 'pending') $$;

create or replace function public.hold_lock() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := case when tg_table_name = 'batch_cells' then coalesce((to_jsonb(old)->>'block_id')::uuid, (to_jsonb(old)->>'seed_id')::uuid) else (to_jsonb(old)->>'id')::uuid end;
begin
  if coalesce(current_setting('app.hold_audit', true), '') <> 'on' and hold_pending(pid) then
    raise exception 'WITH_DEENANATH (% is handed over and waits to be verified: verify it, or cancel the handover first)',
      coalesce((select block_no from blocks where id = pid), (select seed_no from seeds where id = pid), 'this piece');
  end if;
  return new;
end $$;
drop trigger if exists aa_hold_lock on public.batch_cells;
create trigger aa_hold_lock before update of held_at_cycle, released_at, hold_reason, deleted_at on public.batch_cells for each row
  when (old.held_at_cycle is distinct from new.held_at_cycle or old.released_at is distinct from new.released_at or old.hold_reason is distinct from new.hold_reason or old.deleted_at is distinct from new.deleted_at)
  execute function public.hold_lock();
drop trigger if exists aa_hold_lock on public.blocks;
create trigger aa_hold_lock before update of box_id, status, deleted_at on public.blocks for each row
  when (old.box_id is distinct from new.box_id or old.status is distinct from new.status or old.deleted_at is distinct from new.deleted_at) execute function public.hold_lock();
drop trigger if exists aa_hold_lock on public.seeds;
create trigger aa_hold_lock before update of box_id, status, deleted_at on public.seeds for each row
  when (old.box_id is distinct from new.box_id or old.status is distinct from new.status or old.deleted_at is distinct from new.deleted_at) execute function public.hold_lock();

-- a weight of stage 2 is one scale reading of its group, like any other lot
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'weighed_lots_source_check' and conrelid = 'public.weighed_lots'::regclass and pg_get_constraintdef(oid) like '%''hold''%') then
    alter table public.weighed_lots drop constraint if exists weighed_lots_source_check;
    alter table public.weighed_lots add constraint weighed_lots_source_check check (source in ('laser', 'polish', 'cycle', 'laser_seeds', 'backlog', 'packet', 'hold'));
  end if;
end $$;

-- what a held piece was held after: the last finished cycle it grew in (0196 rule: from the cycle it was added at to the one before it
-- was held), in this batch or an earlier one; a block never loaded itself takes the chocolate it was cut from. No finished cycle: its batch, cycle null
create or replace function public.hold_ran(p_cell uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare bc batch_cells; piece uuid; c cycles; b batches;
begin
  select * into bc from batch_cells where id = p_cell;
  if bc.id is null then return null; end if;
  piece := coalesce(bc.seed_id, bc.block_id);
  select y.* into c from batch_cells x join cycles y on y.batch_id = x.batch_id and y.status = 'completed' and y.deleted_at is null
      and y.cycle_no >= coalesce(x.added_at_cycle, 1) and (x.held_at_cycle is null or y.cycle_no < x.held_at_cycle)
   where coalesce(x.seed_id, x.block_id) = piece and x.deleted_at is null order by y.end_at desc nulls last, y.cycle_no desc limit 1;
  if c.id is null then select y.* into c from blocks k join chocolates ch on ch.id = k.chocolate_id join cycles y on y.id = ch.origin_cycle_id where k.id = piece; end if;
  select * into b from batches where id = coalesce(c.batch_id, bc.batch_id);
  return jsonb_build_object('machine', (select code from machines where id = coalesce(c.machine_id, b.ident_machine_id)), 'first_machine', (select code from machines where id = b.ident_machine_id),
    'run', coalesce(b.ident_run, c.run_no, c.kodllin_job_no), 'cycle', c.cycle_no, 'trial', coalesce(b.is_trial, false));
end $$;

-- the label of a packet with held pieces in it, wherever it is printed: what each was held after and why, as the pieces are now
create or replace function public.hold_packet_tags(p_box uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_person_id() is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  return (select jsonb_agg(jsonb_build_object('ran', hold_ran(bc.id), 'height', cell_latest_height(bc.id),
      'why', nullif(trim(regexp_replace(coalesce(bc.hold_reason, ''), '^\s*(reject|ok)(?![a-z0-9])[\s·:,-]*', '', 'i')), '')) order by bc.cell_no)
    from batch_cells bc join batches b on b.id = bc.batch_id
   where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
     and coalesce(bc.seed_id, bc.block_id) in (select id from blocks where box_id = p_box and deleted_at is null union all select id from seeds where box_id = p_box and deleted_at is null));
end $$;

-- ── 3. stage 1: {handover_id, ct, note?, pieces: [{cell_id, tag: OK|REJECT, why?}]}
create or replace function public.hold_handover(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare hid uuid := nullif(p->>'handover_id', '')::uuid; it jsonb; bc batch_cells; b batches; site uuid; tag text; st text; bx uuid; no text; n int := 0; nok int := 0; ct numeric := round(jnum(p, 'ct'), 3);
begin
  if hid is null then raise exception 'BAD_HANDOVER'; end if;
  if exists (select 1 from hold_handovers where id = hid) then return jsonb_build_object('handover_id', hid, 'already', true); end if;   -- sent twice
  if jsonb_typeof(p->'pieces') is distinct from 'array' or jsonb_array_length(p->'pieces') = 0 then raise exception 'NO_PIECES'; end if;
  if jsonb_array_length(p->'pieces') > 200 then raise exception 'TOO_MANY_PIECES (200 at a time)'; end if;
  if coalesce(ct, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (weigh the held pieces together)'; end if;
  -- the pieces are locked in one order, so two phones cannot hand over the same piece
  perform 1 from batch_cells where id in (select (value->>'cell_id')::uuid from jsonb_array_elements(p->'pieces')) order by id for update;
  for it in select value from jsonb_array_elements(p->'pieces') loop
    tag := upper(coalesce(it->>'tag', ''));
    if tag not in ('OK', 'REJECT') then raise exception 'BAD_DECISION (OK or REJECT)'; end if;
    select * into bc from batch_cells where id = (it->>'cell_id')::uuid and deleted_at is null;
    select * into b from batches where id = bc.batch_id and deleted_at is null;
    if bc.id is null or b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_PIECE'; end if;
    if bc.held_at_cycle is null or bc.released_at is not null then raise exception 'NOT_ON_HOLD (piece % is not in the hold box)', bc.cell_no; end if;
    if site is null then site := b.site_id; elsif site <> b.site_id then raise exception 'PIECE_ON_OTHER_SITE'; end if;
    if bc.seed_id is not null then select status, box_id, seed_no into st, bx, no from seeds where id = bc.seed_id and deleted_at is null;
    else select status, box_id, block_no into st, bx, no from blocks where id = bc.block_id and deleted_at is null; end if;
    if no is null then raise exception 'UNKNOWN_PIECE'; end if;
    if st not in ('available', 'in_batch', 'finished') or (bc.seed_id is not null and st = 'finished') or piece_at_work(coalesce(bc.seed_id, bc.block_id)) then
      raise exception 'NOT_IN_THE_LAB (% is %)', no, replace(st, '_', ' '); end if;
    perform handover_guard_piece(coalesce(bc.seed_id, bc.block_id), null);
    if hold_pending(coalesce(bc.seed_id, bc.block_id)) then raise exception 'ALREADY_HANDED_OVER (% is with Deenanath already)', no; end if;
    if hold_audited(bc.id) then raise exception 'ALREADY_VERIFIED (% was verified: change it on the Hold screen)', no; end if;
    if n = 0 then
      insert into hold_handovers(id, site_id, proposed_by, proposed_at, proposed_ct, note, device_id)
      values (hid, site, current_person_id(), least(p_at, now()), ct, nullif(trim(p->>'note'), ''), (current_device()).id);
    end if;
    insert into hold_handover_pieces(handover_id, cell_id, batch_id, piece_type, piece_id, piece_no, cell_no, proposed, proposed_why, box_before, ran, height)
    values (hid, bc.id, b.id, bc.piece_type, coalesce(bc.seed_id, bc.block_id), no, bc.cell_no, tag,
      coalesce(nullif(trim(it->>'why'), ''), nullif(trim(regexp_replace(coalesce(bc.hold_reason, ''), '^\s*(reject|ok)(?![a-z0-9])[\s·:,-]*', '', 'i')), '')), bx,
      hold_ran(bc.id), cell_latest_height(bc.id));
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, coalesce(bc.seed_id, bc.block_id), no, 'hold_handed', p_at, b.id, b.site_id, 'Handed to Deenanath, proposed ' || tag, current_person_id(), 'hold_handovers', hid);
    n := n + 1; if tag = 'OK' then nok := nok + 1; end if;
  end loop;
  return jsonb_build_object('handover_id', hid, 'pieces', n, 'ok', nok, 'reject', n - nok, 'ct', ct);
end $$;

-- verified already, for the hold it is in now: leaving the hold ends the round, so a piece held again is handed over again.
-- Read from the cell itself (not every way of holding writes a 'held' event)
create or replace function public.hold_audited(p_cell uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from hold_handover_pieces x join hold_handovers h on h.id = x.handover_id where x.cell_id = p_cell and h.status = 'verified' and not x.round_over) $$;

create or replace function public.hold_round_over() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update hold_handover_pieces set round_over = true where cell_id = new.id and not round_over;
  return null;
end $$;
drop trigger if exists hold_round_over on public.batch_cells;
create trigger hold_round_over after update of held_at_cycle, released_at on public.batch_cells for each row
  when ((old.held_at_cycle is not null and new.held_at_cycle is null) or (old.released_at is null and new.released_at is not null))
  execute function public.hold_round_over();

-- ── 4. stage 2: {handover_id, pieces: [{cell_id, tag, why?}], ok_ct?, reject_ct?, ok_box: ok|loading, ok_packet_id, reject_packet_id, note?}
create or replace function public.hold_audit(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare hid uuid := nullif(p->>'handover_id', '')::uuid; h hold_handovers; who uuid := current_person_id(); me people; x hold_handover_pieces; bc batch_cells; v jsonb; tag text; why text; old_why text;
  role text; vault uuid; pk uuid; ct numeric; ids uuid[]; ks uuid[]; ss uuid[]; cells uuid[]; nm text; packs jsonb := '[]'; left_in uuid[]; changed int := 0; okbox text := coalesce(nullif(p->>'ok_box', ''), 'ok');
  at_ timestamptz := least(p_at, now()); bx storage_boxes; sole uuid; nb int; batch_ text;
begin
  select * into me from people where id = who and active and deleted_at is null;
  if me.id is null or not (coalesce(me.is_owner, false) or me.role = 'admin') then
    raise exception 'ADMIN_ONLY (only an Admin or the Owner verifies a held lot, signed in as themselves)'; end if;
  select * into h from hold_handovers where id = hid for update;
  if h.id is null or h.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_HANDOVER'; end if;
  if h.status = 'verified' then return jsonb_build_object('handover_id', h.id, 'packets', h.packets, 'already', true); end if;
  if h.status = 'cancelled' then raise exception 'HANDOVER_CANCELLED (it was taken back: hand the pieces over again)'; end if;
  if okbox not in ('ok', 'loading') then raise exception 'BAD_BOX (OK Box or Loading Box)'; end if;
  -- every piece handed over gets an answer, and nothing else
  if jsonb_typeof(p->'pieces') is distinct from 'array'
     or (select count(*) from jsonb_array_elements(p->'pieces')) <> (select count(*) from hold_handover_pieces where handover_id = h.id)
     or exists (select 1 from hold_handover_pieces q where q.handover_id = h.id and not exists (select 1 from jsonb_array_elements(p->'pieces') e
          where e->>'cell_id' = q.cell_id::text and upper(e->>'tag') in ('OK', 'REJECT'))) then
    raise exception 'PIECES_DO_NOT_MATCH (mark every handed-over piece OK or REJECT)'; end if;
  perform set_config('app.hold_audit', 'on', true);
  for x in select * from hold_handover_pieces where handover_id = h.id order by cell_id loop
    select e into v from jsonb_array_elements(p->'pieces') e where e->>'cell_id' = x.cell_id::text limit 1;
    tag := upper(v->>'tag'); why := nullif(trim(v->>'why'), '');
    select * into bc from batch_cells where id = x.cell_id for update;
    if bc.held_at_cycle is null or bc.released_at is not null or bc.deleted_at is not null then raise exception 'NOT_ON_HOLD (% has left the hold box)', x.piece_no; end if;
    old_why := nullif(trim(regexp_replace(coalesce(bc.hold_reason, ''), '^\s*(reject|ok)(?![a-z0-9])[\s·:,-]*', '', 'i')), '');
    update batch_cells set hold_reason = tag || coalesce(' · ' || coalesce(why, old_why), '') where id = bc.id;
    update hold_handover_pieces set final = tag, final_why = why where handover_id = h.id and cell_id = x.cell_id;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (x.piece_type, x.piece_id, x.piece_no, 'hold_verified', at_, x.batch_id, h.site_id,
            'Verified: ' || case when tag = x.proposed then tag else x.proposed || ' → ' || tag end || coalesce(' · ' || why, ''), who, 'hold_handovers', h.id);
    if tag <> x.proposed then changed := changed + 1; end if;
  end loop;

  -- one packet per group, in its vault box
  left_in := array(select distinct coalesce(k.box_id, s.box_id) from hold_handover_pieces q left join blocks k on k.id = q.piece_id left join seeds s on s.id = q.piece_id
                    join storage_boxes b on b.id = coalesce(k.box_id, s.box_id) and b.purpose = 'packet' where q.handover_id = h.id);
  foreach tag in array array['OK', 'REJECT'] loop
    select array_agg(piece_id), array_agg(piece_id) filter (where piece_type = 'block'), array_agg(piece_id) filter (where piece_type = 'seed'), array_agg(cell_id), count(distinct batch_id), min(batch_id::text)
      into ids, ks, ss, cells, nb, batch_ from hold_handover_pieces where handover_id = h.id and final = tag;
    ct := nullif(greatest(round(jnum(p, lower(tag) || '_ct'), 3), 0), 0);
    if ids is null then
      if ct is not null then raise exception 'WEIGHT_WITHOUT_PIECES (no % piece, so no % weight)', tag, tag; end if;
      continue; end if;
    if ct is null then raise exception 'WEIGHT_REQUIRED (weigh the % pieces together)', tag; end if;
    role := case when tag = 'REJECT' then 'reject' else okbox end; vault := vault_box(h.site_id, role);
    if vault is null then raise exception 'NO_VAULT_BOX (no % box is set up)', role; end if;
    nm := tag || ' · ' || case when nb = 1 then coalesce(batch_ident(batch_::uuid), (select batch_no from batches where id = batch_::uuid)) else nb || ' batches' end || ' (' || cardinality(ids) || ' pcs)';
    -- the pieces are one whole packet already (and nothing else is in it): it stays, with its number
    select case when count(distinct coalesce(z.box_id::text, '-')) = 1 then (array_agg(z.box_id))[1] end into sole
      from (select box_id from blocks where id = any(ids) union all select box_id from seeds where id = any(ids)) z;
    if sole is not null and exists (select 1 from storage_boxes where id = sole and purpose = 'packet' and active)
       and not exists (select 1 from blocks where box_id = sole and deleted_at is null and id <> all(ids))
       and not exists (select 1 from seeds where box_id = sole and deleted_at is null and id <> all(ids)) then
      pk := sole; update storage_boxes set name = nm where id = pk;
    else
      pk := coalesce(nullif(p->>(lower(tag) || '_packet_id'), '')::uuid, gen_random_uuid());
      if exists (select 1 from storage_boxes where id = pk) then raise exception 'BOX_ID_TAKEN'; end if;
      perform box_create(jsonb_build_object('box_id', pk, 'purpose', 'packet', 'site_id', h.site_id, 'name', nm, 'block_ids', coalesce(to_jsonb(ks), '[]'), 'seed_ids', coalesce(to_jsonb(ss), '[]')), at_);
    end if;
    perform weigh_lot('hold', md5(h.id::text || tag)::uuid, h.site_id, at_, ct, ids);
    if (select in_box_id from storage_boxes where id = pk) is distinct from vault then perform box_edit(jsonb_build_object('box_id', pk, 'in_box_id', vault), at_); end if;
    if (select count(*) from (select id from blocks where box_id = pk and id = any(ids) union all select id from seeds where box_id = pk and id = any(ids)) z) <> cardinality(ids) then
      raise exception 'PIECES_STRANDED (not every % piece reached its packet)', tag; end if;
    select * into bx from storage_boxes where id = vault;
    insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id) values ('packet', pk, vault, h.site_id, who, (current_device()).id)
      on conflict (lot_kind, lot_id) where lot_kind <> 'held' do update set box_id = excluded.box_id, confirmed_by = excluded.confirmed_by, confirmed_at = now(), device_id = excluded.device_id;
    insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id, held_at)
    select 'held', c.id, vault, h.site_id, who, (current_device()).id, greatest(now(), at_, (select max(e.at) from piece_events e where e.piece_id = coalesce(c.seed_id, c.block_id) and e.event_type = 'held'))
      from batch_cells c where c.id = any(cells);
    update hold_handover_pieces set packet_id = pk where handover_id = h.id and final = tag;
    packs := packs || jsonb_build_object('tag', tag, 'box_id', pk, 'box_no', (select box_no from storage_boxes where id = pk), 'name', nm, 'pcs', cardinality(ids), 'ct', ct,
      'vault_no', bx.box_no, 'vault_role', role, 'vault_name', bx.name);
  end loop;

  update hold_handovers set status = 'verified', verified_by = who, verified_at = at_, verify_note = nullif(trim(p->>'note'), ''), packets = packs,
    ok_ct = (select (e->>'ct')::numeric from jsonb_array_elements(packs) e where e->>'tag' = 'OK'), reject_ct = (select (e->>'ct')::numeric from jsonb_array_elements(packs) e where e->>'tag' = 'REJECT')
   where id = h.id;
  perform set_config('app.hold_audit', '', true);
  return jsonb_build_object('handover_id', h.id, 'packets', packs, 'changed', changed,
    -- older packets that lost pieces: their label is out of date
    'left', coalesce((select jsonb_agg(b.box_no order by b.box_no) from storage_boxes b where b.id = any(left_in) and not exists (select 1 from jsonb_array_elements(packs) e where e->>'box_id' = b.id::text)), '[]'));
end $$;

-- ── 5. stage 1 taken back (nothing about the pieces changed, so nothing is undone): {handover_id, reason}
create or replace function public.hold_handover_cancel(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h hold_handovers; me people; why text := nullif(trim(p->>'reason'), '');
begin
  select * into me from people where id = current_person_id() and active and deleted_at is null;
  select * into h from hold_handovers where id = nullif(p->>'handover_id', '')::uuid for update;
  if h.id is null or h.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_HANDOVER'; end if;
  if me.id is null or not (me.id = h.proposed_by or coalesce(me.is_owner, false) or me.role in ('admin', 'supervisor')) then
    raise exception 'NOT_ALLOWED: only who handed over, a Shift Incharge or an Admin takes it back'; end if;
  if h.status = 'cancelled' then return jsonb_build_object('handover_id', h.id, 'already', true); end if;
  if h.status = 'verified' then raise exception 'ALREADY_VERIFIED (it cannot be taken back: change a piece on the Hold screen)'; end if;
  if why is null then raise exception 'REASON_REQUIRED (say why it is taken back)'; end if;
  update hold_handovers set status = 'cancelled', cancelled_by = me.id, cancelled_at = least(p_at, now()), cancel_reason = why where id = h.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
  select x.piece_type, x.piece_id, x.piece_no, 'hold_handover_cancelled', p_at, x.batch_id, h.site_id, 'Handover taken back: ' || why, me.id, 'hold_handovers', h.id
    from hold_handover_pieces x where x.handover_id = h.id;
  return jsonb_build_object('handover_id', h.id, 'cancelled', true);
end $$;

-- ── 6. what the screen reads: held pieces still to hand over, lots waiting for stage 2, the last closed ones
create or replace function public.hold_custody() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me people;
begin
  select * into me from people where id = current_person_id() and active and deleted_at is null;
  if me.id is null or not (coalesce(me.is_owner, false) or me.role = 'admin' or can('floor.start_cycle')) then raise exception 'NOT_ALLOWED: hold handover'; end if;
  return jsonb_build_object(
    'free', coalesce((select jsonb_agg(jsonb_build_object('cell_id', bc.id, 'piece_id', coalesce(bc.seed_id, bc.block_id), 'piece_type', bc.piece_type, 'piece_no', coalesce(s.seed_no, k.block_no),
        'batch_id', b.id, 'batch_no', b.batch_no, 'cell_no', bc.cell_no, 'height', cell_latest_height(bc.id), 'weight', coalesce(bc.held_ct, k.weight, s.weight),
        'decision', bc.hold_decision, 'reason', bc.hold_reason, 'ran', hold_ran(bc.id), 'packet_no', (select box_no from storage_boxes where id = coalesce(k.box_id, s.box_id) and purpose = 'packet'))
        order by b.batch_no, bc.cell_no)
      from batch_cells bc join batches b on b.id = bc.batch_id and b.deleted_at is null left join blocks k on k.id = bc.block_id left join seeds s on s.id = bc.seed_id
     where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
       and (k.status in ('available', 'in_batch', 'finished') or s.status in ('available', 'in_batch')) and coalesce(k.deleted_at, s.deleted_at) is null
       and not piece_at_work(coalesce(bc.seed_id, bc.block_id)) and not hold_pending(coalesce(bc.seed_id, bc.block_id)) and not hold_audited(bc.id)), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'status', h.status, 'proposed_at', h.proposed_at, 'proposed_by_id', h.proposed_by,
        'proposed_by', (select name from people where id = h.proposed_by), 'proposed_ct', h.proposed_ct, 'note', h.note,
        'verified_at', h.verified_at, 'verified_by', (select name from people where id = h.verified_by), 'ok_ct', h.ok_ct, 'reject_ct', h.reject_ct, 'verify_note', h.verify_note, 'packets', h.packets,
        'cancelled_at', h.cancelled_at, 'cancelled_by', (select name from people where id = h.cancelled_by), 'cancel_reason', h.cancel_reason,
        'pieces', (select jsonb_agg(jsonb_build_object('cell_id', x.cell_id, 'piece_no', x.piece_no, 'piece_type', x.piece_type, 'batch_no', b.batch_no, 'cell_no', x.cell_no,
            'proposed', x.proposed, 'proposed_why', x.proposed_why, 'final', x.final, 'final_why', x.final_why, 'height', x.height, 'ran', x.ran,
            'packet_no', (select box_no from storage_boxes where id = x.packet_id)) order by b.batch_no, x.cell_no)
          from hold_handover_pieces x join batches b on b.id = x.batch_id where x.handover_id = h.id))
        order by (h.status = 'pending') desc, h.proposed_at desc)
      from (select * from hold_handovers where site_id = any(array(select visible_site_ids()))
             order by (status = 'pending') desc, proposed_at desc limit 60) h), '[]'::jsonb));
end $$;

-- ── 7. into the save path
select pg_temp.patch('public.sync_required_permission(text)', 'hold.audit', $q$when 'box.confirm' then '*'$q$, $q$when 'hold.handover' then 'floor.start_cycle' when 'hold.audit' then '*' when 'hold.handover_cancel' then '*' when 'box.confirm' then '*'$q$);
-- the Owner only looks, except here: they may verify or take back a handover
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', $q$'hold.audit', 'hold.handover_cancel',$q$, $q$'recipe.change', $q$, $q$'recipe.change', 'hold.audit', 'hold.handover_cancel', $q$);
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'hold_audit(p, p_at)', $q$  if p_kind = 'box.check' then return box_check(p, p_at); end if;$q$,
$q$  if p_kind = 'hold.handover' then return hold_handover(p, p_at); end if;   -- 0204
  if p_kind = 'hold.audit' then return hold_audit(p, p_at); end if;
  if p_kind = 'hold.handover_cancel' then return hold_handover_cancel(p, p_at); end if;
  if p_kind = 'box.check' then return box_check(p, p_at); end if;$q$);
-- a lot with Deenanath is not on "To put in box": stage 2 puts it in its box
select pg_temp.patch('public.box_waiting_rows()', '/* 0204 held */', $q$p.lot_id = bc.id and p.held_at >= e.at)$q$,
  $q$p.lot_id = bc.id and p.held_at >= e.at) and not hold_pending(coalesce(bc.seed_id, bc.block_id)) /* 0204 held */$q$);
select pg_temp.patch('public.box_waiting_rows()', '/* 0204 packet */', $q$p.lot_kind = 'packet' and p.lot_id = sb.id)$q$,
  $q$p.lot_kind = 'packet' and p.lot_id = sb.id) and not exists (select 1 from unnest(x.blocks || x.seeds) u where hold_pending(u)) /* 0204 packet */$q$);

-- ── rights: the screen reads hold_custody(); everything else only inside a save
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('hold_record_keep', 'hold_pending', 'hold_lock', 'hold_audited', 'hold_round_over', 'hold_ran', 'hold_packet_tags', 'hold_handover', 'hold_audit', 'hold_handover_cancel', 'hold_custody') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function public.hold_custody(), public.hold_packet_tags(uuid) to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'anonymous') and has_function_privilege('anonymous', 'public.box_board()', 'execute') then grant execute on function public.hold_custody(), public.hold_packet_tags(uuid) to anonymous; end if;
end $$;

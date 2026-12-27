-- 0180 (owner 27-12-2026): five vault boxes by their role, a moved batch found by all its names.
-- Additive and re-runnable. It STOPS (nothing changes) when a live box is not what is expected: the message says which box. Ship the code after it.
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0180: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. the role of a box, apart from its number. BOX-1 … BOX-5 that exist get theirs; none is made here (BOX-5 "Lots for Loading" is live with its packets)
alter table public.storage_boxes add column if not exists box_role text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'storage_boxes_box_role_check' and conrelid = 'public.storage_boxes'::regclass) then
    alter table public.storage_boxes add constraint storage_boxes_box_role_check check (box_role in ('hold_laser', 'laser', 'reject', 'ok', 'loading') and purpose <> 'packet' or box_role is null); end if;
end $$;
create unique index if not exists storage_boxes_role on public.storage_boxes(site_id, box_role) where box_role is not null;
do $$ declare r record; b storage_boxes; other text; n int; begin
  for r in select * from (values ('BOX-1', 'hold_laser', 'Hold for Laser', 'hold'), ('BOX-2', 'laser', 'Laser Box', 'laser'), ('BOX-3', 'reject', 'Rejection Box', 'reject'),
      ('BOX-4', 'ok', 'OK Box', '\mok\M'), ('BOX-5', 'loading', 'Loading Box', 'load')) v(no, role, name, word) loop
    select * into b from storage_boxes where box_no = r.no;
    if b.id is null then raise notice '0180: % does not exist here, the role % stays free', r.no, r.role; continue; end if;
    if b.box_role = r.role then continue; end if;   -- run before: a name given since then stays
    if b.box_role is not null then raise exception '0180: % has the role % already, expected %', r.no, b.box_role, r.role; end if;
    if not b.active or b.purpose = 'packet' then raise exception '0180: % is not an active storage box (purpose %, active %)', r.no, b.purpose, b.active; end if;
    if b.name is not null and b.name !~* r.word then raise exception '0180: % is called "%", expected a name with "%": check the box, then rename it or set its box_role', r.no, b.name, r.word; end if;
    select string_agg(box_no, ', ') into other from storage_boxes where site_id = b.site_id and id <> b.id and active and purpose <> 'packet' and (box_role = r.role or lower(trim(name)) = lower(r.name));
    if other is not null then raise exception '0180: % and % look like the same box (%): keep one', r.no, other, r.name; end if;
    if r.role in ('reject', 'ok', 'loading') then
      select count(*) into n from chocolates where box_id = b.id and deleted_at is null;
      if n > 0 then raise warning '0180: % whole chocolate(s) in % (%), which is for separated pieces only: take them out in the app', n, r.no, r.name; end if; end if;
    update storage_boxes set box_role = r.role, name = r.name, purpose = case when r.role in ('hold_laser', 'laser') then 'laser' else 'any' end, auto_fill = auto_fill and r.role = 'hold_laser' where id = b.id;
  end loop; end $$;

create or replace function public.vault_box(p_site uuid, p_role text) returns uuid language sql stable security definer set search_path = public as $$
  select id from storage_boxes where site_id = p_site and box_role = p_role and active $$;
create or replace function public.vault_box_no(p_site uuid, p_role text) returns text language sql stable security definer set search_path = public as $$
  select box_no from storage_boxes where site_id = p_site and box_role = p_role and active $$;
create or replace function public.box_pieces_only(p_box storage_boxes) returns boolean language sql immutable set search_path = public as $$
  select p_box.purpose <> 'packet' and coalesce(p_box.box_role in ('reject', 'ok', 'loading'), false) $$;

select pg_temp.patch('public.box_board()', '''role'', b.box_role', $q$'purpose', b.purpose, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id,$q$, $q$'purpose', b.purpose, 'role', b.box_role, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id,$q$);
select pg_temp.patch('public.box_waiting()', 'b.box_role', $q$'name', b.name, 'purpose', b.purpose)$q$, $q$'name', b.name, 'purpose', b.purpose, 'role', b.box_role)$q$);
select pg_temp.patch('public.box_waiting_rows()', '/* 0180 choc */', $q$coalesce((select box_no from storage_boxes where id = ch.box_id), 'BOX-1') to_box$q$, $q$coalesce((select box_no from storage_boxes where id = ch.box_id), vault_box_no(ch.site_id, 'hold_laser')) /* 0180 choc */ to_box$q$);
-- a packet of polished pieces is meant for the Loading Box
select pg_temp.patch('public.box_waiting_rows()', '/* 0180 packet */', $q$case when pk.nh = 0 then 'BOX-1' when '?' = any(pk.dec) then null when pk.nh = pk.n and pk.dec = '{REJECT}' then 'BOX-3' when pk.nh = pk.n and pk.dec = '{OK}' then 'BOX-4' end)$q$,
$q$case when pk.nh = 0 then vault_box_no(pk.site_id, case when exists (select 1 from polish_job_pieces pp join polish_jobs pj on pj.id = pp.job_id where pj.status = 'received' and pp.piece_id = any(pk.blocks || pk.seeds)) then 'loading' else 'hold_laser' end) /* 0180 packet */
               when '?' = any(pk.dec) then null when pk.nh = pk.n and pk.dec = '{REJECT}' then vault_box_no(pk.site_id, 'reject') when pk.nh = pk.n and pk.dec = '{OK}' then vault_box_no(pk.site_id, 'ok') end)$q$);
select pg_temp.patch('public.box_waiting_rows()', '/* 0180 pieces */', $q$c.end_at, null, null, 'BOX-1', null, x.ids, null$q$, $q$c.end_at, null, null, vault_box_no(c.site_id, 'hold_laser') /* 0180 pieces */, null, x.ids, null$q$);
select pg_temp.patch('public.box_waiting_rows()', '/* 0180 held */', $q$case h.d when 'REJECT' then 'BOX-3' when 'OK' then 'BOX-4' end)$q$, $q$vault_box_no(h.site_id, case h.d when 'REJECT' then 'reject' when 'OK' then 'ok' end) /* 0180 held */)$q$);

-- a new chocolate goes to Hold for Laser; a recalled issue comes back to the Laser Box (it goes out first)
select pg_temp.patch('public.chocolate_auto_box()', 'box_role', $q$(purpose = 'laser') desc, created_at limit 1$q$, $q$(box_role = 'hold_laser') desc nulls last, (purpose = 'laser') desc, created_at limit 1$q$);
create or replace function public.laser_cancel_back_to_box() returns trigger language plpgsql security definer set search_path = public as $$
declare c chocolates; b storage_boxes; v_site uuid;
begin
  if new.status <> 'cancelled' then return null; end if;
  select site_id into v_site from laser_jobs where id = new.job_id;
  if new.piece_type = 'chocolate' then
    select * into c from chocolates where id = new.piece_id;
    if c.id is null or c.status <> 'available' or c.box_id is not null then return null; end if;
    select * into b from storage_boxes where id = coalesce(vault_box(v_site, 'laser'), c.last_box_id) and active;
    if b.id is not null and box_misfit(b, c.id) is null then update chocolates set box_id = b.id, location_id = coalesce(b.location_id, location_id) where id = c.id; end if;
  elsif new.from_box_id is not null and vault_box(v_site, 'laser') is not null then   -- the packet its pieces were issued from, unless it lies in a pieces box
    update storage_boxes p set in_box_id = vault_box(v_site, 'laser') where p.id = new.from_box_id and p.purpose = 'packet'
       and (p.in_box_id is null or p.in_box_id = vault_box(v_site, 'hold_laser')); end if;
  return null;
end $$;

-- custody by zone: the boxes by their role and name
select pg_temp.patch('public.stock_zones(integer)', '/* 0180 pk */', $q$case (select x.box_no from storage_boxes p join storage_boxes x on x.id = p.in_box_id where p.id = b.box_id)
      when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser' else 'Final stock' end$q$,
  $q$case (select x.box_role from storage_boxes p join storage_boxes x on x.id = p.in_box_id where p.id = b.box_id) /* 0180 pk */
      when 'laser' then 'Laser Box · issue first' when 'hold_laser' then 'Hold for Laser' else 'Final stock' end$q$);
select pg_temp.patch('public.stock_zones(integer)', '/* 0180 ch */', $q$case when bx.box_no in ('BOX-1', 'BOX-2') or (c.box_id$q$, $q$case when bx.box_role in ('hold_laser', 'laser') /* 0180 ch */ or (c.box_id$q$);
select pg_temp.patch('public.stock_zones(integer)', '/* 0180 sub */', $q$case bx.box_no when 'BOX-2' then 'BOX-2 · Laser box (Lab — issue first)' when 'BOX-1' then 'BOX-1 · Hold for laser'$q$, $q$case bx.box_role /* 0180 sub */ when 'laser' then 'Laser Box · issue first' when 'hold_laser' then 'Hold for Laser'$q$);
select pg_temp.patch('public.stock_zones(integer)', 'sub like ''Laser Box%''', $q$order by (sub like 'BOX-2%') desc, sub$q$, $q$order by (sub like 'Laser Box%') desc, sub$q$);
-- the laser list: the role of the box, last in the row
select pg_temp.patch('public.laser_snapshot_core()', 'b.box_role', $q$                    chocolate_laser_pending(ch.id),
                    cycle_batch_name(ch.origin_cycle_id)))$q$, $q$                    chocolate_laser_pending(ch.id),
                    cycle_batch_name(ch.origin_cycle_id), (select b.box_role from storage_boxes b where b.id = ch.box_id)))$q$);

-- ── 2. into a vault box only with an Admin's PIN. "Keep out" is a decision too: it leaves the "To put in box" list without a box
alter table public.box_placements alter column box_id drop not null;
create or replace function public.vault_guard(p_kind text, p jsonb) returns void language plpgsql stable security definer set search_path = public as $$
declare t storage_boxes;
begin
  if p_kind = 'box.put' then select * into t from storage_boxes where id = nullif(p->>'box_id', '')::uuid;
  elsif p_kind = 'box.edit' then select * into t from storage_boxes where id = nullif(p->>'in_box_id', '')::uuid and id is distinct from (select in_box_id from storage_boxes where id = nullif(p->>'box_id', '')::uuid); end if;
  if t.box_role is not null and final_approver(p - 'final_approved_by') is null then raise exception 'ADMIN_ONLY (an Admin puts a lot in % with their own PIN)', coalesce(t.name, t.box_no); end if;
end $$;
-- {lots: [{type: chocolate | packet | block | seed | handover, id}], box_id (empty = keep it out), signed_by}. handover = a lot just received back: its chocolates and
-- packets as they are; its loose pieces get a packet of their own
create or replace function public.box_place(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare who uuid := final_approver(p - 'final_approved_by'); it jsonb; bx storage_boxes; ch chocolates; pk storage_boxes; site uuid; ty text; pid uuid; why text; nm text; n int := 0; done jsonb := '[]'; skipped jsonb := '[]'; h handovers; lots jsonb := '[]'; ks uuid[]; ss uuid[]; r jsonb; made jsonb := '[]';
begin
  if who is null then raise exception 'ADMIN_ONLY (an Admin puts a lot in its box with their own PIN)'; end if;
  if jsonb_typeof(p->'lots') is distinct from 'array' or jsonb_array_length(p->'lots') = 0 then raise exception 'NO_LOTS'; end if;
  if jsonb_array_length(p->'lots') > 200 then raise exception 'TOO_MANY_LOTS (200 at a time)'; end if;
  if nullif(p->>'box_id', '') is not null then
    select * into bx from storage_boxes where id = (p->>'box_id')::uuid and active and purpose <> 'packet' and site_id in (select visible_site_ids());
    if bx.id is null then raise exception 'UNKNOWN_BOX'; end if; end if;
  for it in select value from jsonb_array_elements(p->'lots') loop
    if it->>'type' is distinct from 'handover' then lots := lots || it; continue; end if;
    select * into h from handovers where id = (it->>'id')::uuid and kind in ('laser_return', 'polish_return') and site_id in (select visible_site_ids());
    if h.id is null then raise exception 'UNKNOWN_LOT'; end if;
    if h.status <> 'accepted' then raise exception 'NOT_RECEIVED_YET (accept this lot first)'; end if;
    lots := lots || coalesce((select jsonb_agg(jsonb_build_object('type', 'chocolate', 'id', c.id)) from jsonb_array_elements(h.pieces) e join chocolates c on c.id = (e->>'id')::uuid and e->>'type' = 'chocolate' and c.status = 'available'), '[]')
      || coalesce((select jsonb_agg(distinct jsonb_build_object('type', 'packet', 'id', s.id)) from jsonb_array_elements(h.pieces) e left join blocks k on k.id = (e->>'id')::uuid left join seeds d on d.id = (e->>'id')::uuid
                     join storage_boxes s on s.id = coalesce(k.box_id, d.box_id) and s.purpose = 'packet'), '[]');
    ks := array(select k.id from jsonb_array_elements(h.pieces) e join blocks k on k.id = (e->>'id')::uuid and k.box_id is null and k.deleted_at is null and k.status in ('available', 'in_batch', 'finished'));
    ss := array(select d.id from jsonb_array_elements(h.pieces) e join seeds d on d.id = (e->>'id')::uuid and d.box_id is null and d.deleted_at is null and (d.status = 'available' or d.status = 'in_batch' and seed_on_hold(d.id)));
    if bx.id is not null and cardinality(ks) + cardinality(ss) > 0 then
      r := box_create(jsonb_build_object('purpose', 'packet', 'site_id', h.site_id, 'block_ids', to_jsonb(ks), 'seed_ids', to_jsonb(ss),
        'name', concat_ws(' · ', (select string_agg(distinct batch_ident(bc.batch_id), ', ') from batch_cells bc where bc.deleted_at is null and (bc.block_id = any(ks) or bc.seed_id = any(ss)) having count(distinct bc.batch_id) = 1), h.ref_no)), p_at);
      lots := lots || jsonb_build_object('type', 'packet', 'id', r->>'box_id'); made := made || jsonb_build_object('id', r->>'box_id', 'no', r->>'box_no'); end if;
  end loop;
  for it in select value from jsonb_array_elements(lots) loop
    ty := it->>'type'; pid := (it->>'id')::uuid; why := null; site := null; nm := null;
    if ty = 'chocolate' then
      select * into ch from chocolates where id = pid and deleted_at is null and site_id in (select visible_site_ids()) for update; site := ch.site_id; nm := ch.chocolate_no;
      if ch.id is null then raise exception 'UNKNOWN_LOT'; end if;
      if ch.status <> 'available' then why := 'not in stock now';
      elsif bx.id is null then update chocolates set last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pid;
      else
        if box_pieces_only(bx) then raise exception 'NO_WHOLE_CHOCOLATE (% is for separated blocks and seeds only)', coalesce(bx.name, bx.box_no); end if;
        why := box_misfit(bx, pid);
        if why is null then perform box_put(jsonb_build_object('box_id', bx.id, 'chocolate_ids', jsonb_build_array(pid)), p_at); end if; end if;
    elsif ty = 'packet' then
      select * into pk from storage_boxes where id = pid and purpose = 'packet' and active and site_id in (select visible_site_ids()) for update; site := pk.site_id; nm := pk.box_no;
      if pk.id is null then raise exception 'UNKNOWN_LOT'; end if;
      perform box_edit(jsonb_build_object('box_id', pid, 'in_box_id', bx.id), p_at);
    elsif ty in ('block', 'seed') then
      if ty = 'block' then select site_id, block_no into site, nm from blocks where id = pid and deleted_at is null and site_id in (select visible_site_ids());
      else select site_id, seed_no into site, nm from seeds where id = pid and deleted_at is null and site_id in (select visible_site_ids()); end if;
      if site is null then raise exception 'UNKNOWN_LOT'; end if;
      if bx.id is not null then perform box_put(jsonb_build_object('box_id', bx.id, ty || '_ids', jsonb_build_array(pid)), p_at);
      elsif ty = 'block' then update blocks set last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pid and box_id is not null;
      else update seeds set last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pid and box_id is not null; end if;
    else raise exception 'UNKNOWN_LOT'; end if;
    if why is not null then skipped := skipped || jsonb_build_object('no', nm, 'why', why); continue; end if;
    if ty in ('chocolate', 'packet') then
      insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id) values (ty, pid, bx.id, site, who, (current_device()).id)
        on conflict (lot_kind, lot_id) where lot_kind <> 'held' do update set box_id = excluded.box_id, confirmed_by = excluded.confirmed_by, confirmed_at = now(), device_id = excluded.device_id; end if;
    insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id, held_at)   -- held pieces lie where their lot lies
      select 'held', bc.id, bx.id, site, who, (current_device()).id, greatest(now(), p_at) from batch_cells bc
       where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null
         and (bc.block_id = pid or bc.seed_id = pid or ty = 'packet' and (bc.block_id in (select id from blocks where box_id = pid) or bc.seed_id in (select id from seeds where box_id = pid)));
    n := n + 1; done := done || jsonb_build_object('no', nm, 'box_no', bx.box_no);
  end loop;
  if n = 0 and bx.id is not null then raise exception 'NOTHING_TO_PLACE (%)', coalesce((select string_agg((x->>'no') || ': ' || (x->>'why'), ', ') from jsonb_array_elements(skipped) x), 'the pieces are not in stock now'); end if;
  return jsonb_build_object('placed', n, 'box_no', bx.box_no, 'lots', done, 'skipped', skipped, 'made', made);
end $$;

-- ── 3. a batch that moved: PE20/PE22-MAY03 (on PE20, started on PE22), PE20-MAY03 and PE22-MAY03 all find it. The last machine is where it started
select pg_temp.patch('public.pe_parse(text)', 'fst text', $q$declare q text := upper(pe_clean(p_q)); m text[];$q$, $q$declare q text := upper(pe_clean(p_q)); fst text; m text[];$q$);
select pg_temp.patch('public.pe_parse(text)', '/* 0180 pair */', $q$  q := m[2];
  m := regexp_match(q, '^(JAN|$q$, $q$  q := m[2];
  loop   /* 0180 pair */
    m := regexp_match(q, '^([A-Z]{1,3}\d{1,3})[\s·/-]+(.+)$'); exit when m is null or not exists (select 1 from machines where pe_machine(code) = pe_machine(m[1]));
    fst := pe_machine(m[1]); q := m[2]; end loop;
  m := regexp_match(q, '^(JAN|$q$);
select pg_temp.patch('public.pe_parse(text)', '''first'', fst', $q$'machine', mc, 'key', ky,$q$, $q$'machine', mc, 'first', fst, 'key', ky,$q$);
select pg_temp.patch('public.pe_lookup(text, text, integer)', '''first''', $q$  mc := q->>'machine';$q$, $q$  mc := coalesce(q->>'first', q->>'machine');   -- 0180: the pair is PE20/PE22, on / started on$q$);
select pg_temp.patch('public.pe_lookup(text, text, integer)', '/* 0180 pair */', $q$   where b.key = q->>'key' and (q->>'yy' is null or b.yy = q->>'yy')$q$, $q$   where b.key = q->>'key' and (q->>'yy' is null or b.yy = q->>'yy') and (q->>'first' is null or b.machine = q->>'first') /* 0180 pair */$q$);

-- ── 4. the new save: it checks the Admin's PIN itself
select pg_temp.patch('public.sync_required_permission(text)', 'box.place', $q$when 'box.confirm' then '*'$q$, $q$when 'box.confirm' then '*' when 'box.place' then '*'$q$);
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'box.place', $q$  if p_kind = 'box.confirm' then return box_confirm(p, p_at); end if;$q$, $q$  if p_kind = 'box.place' then return box_place(p, p_at); end if;   -- 0180
  if p_kind in ('box.put', 'box.edit') then perform vault_guard(p_kind, p); end if;
  if p_kind = 'box.confirm' then return box_confirm(p, p_at); end if;$q$);

do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('vault_box', 'vault_box_no', 'vault_guard', 'box_place', 'laser_cancel_back_to_box') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
end $$;

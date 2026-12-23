-- 0156 (owner 23-12-2026): Final Blocks: the owner's private master packets. Finished, separated blocks from many batches in one packet, with exact
-- pieces and carats for its label. PRIVATE: only a person flagged is_owner may see that a packet exists.
--   * no table here can be read by any signed-in device: RLS on, no policy, no grant. Everything goes through the owner_packet_* functions below,
--     and each one checks packet_owner() itself. sync_apply and its OWNER_READ_ONLY list are not touched.
--   * NO trg_audit on these tables: audit_log is readable by every admin. The packets keep their own history (master_packet_history).
--   * nothing outside these tables changes (owner: "keep packets completely private from staff"): a block in a packet, sold or not, keeps its status,
--     stays in factory stock and gets no piece event. The packet number does not use next_number(), whose counters others may read.
-- Carats: the exact numeric(10,4) weights are added, then rounded ONCE to 3 decimals, and sent as text so no phone does float maths on them.

create table if not exists public.master_packets (
  id uuid primary key,                               -- made on the phone: a second tap or a retry never makes a second packet
  packet_no text not null unique,                    -- MP/0001
  title text not null default 'FINAL BLOCKS' check (length(title) between 1 and 60),
  status text not null default 'open' check (status in ('open', 'closed', 'sold')),
  buyer text check (length(buyer) <= 120), note text check (length(note) <= 500),
  created_at timestamptz not null default now(), created_by uuid references public.people(id),
  updated_at timestamptz not null default now(), closed_at timestamptz, sold_at timestamptz
);
create table if not exists public.master_packet_items (
  packet_id uuid not null references public.master_packets(id),
  block_id uuid not null unique references public.blocks(id),   -- one block, one packet: refused by the database itself
  block_no text not null, code text, batch_id uuid, batch_no text, cell_no int,
  weight numeric(10,4),                              -- as it was when added / last updated; frozen once the packet is closed
  added_at timestamptz not null default now(), added_by uuid references public.people(id),
  primary key (packet_id, block_id)
);
create table if not exists public.master_packet_history (
  id bigint generated always as identity primary key,
  packet_id uuid not null references public.master_packets(id),
  at timestamptz not null default now(), person_id uuid references public.people(id),
  action text not null, detail jsonb not null default '{}'
);
create index if not exists master_packet_history_idx on public.master_packet_history(packet_id, id desc);
alter table public.master_packets enable row level security;
alter table public.master_packet_items enable row level security;
alter table public.master_packet_history enable row level security;
revoke all on public.master_packets, public.master_packet_items, public.master_packet_history from public, anon, authenticated;
revoke all on sequence public.master_packet_history_id_seq from public, anon, authenticated;

-- ── helpers (never callable from a phone) ──
/* the signed-in owner, or an error; every function below starts with it */
create or replace function public.packet_owner() returns uuid language plpgsql stable security definer set search_path = public as $$
declare me uuid := current_person_id();
begin
  if me is null or not coalesce((select is_owner and role = 'admin' from people where id = me), false) then raise exception 'NOT_ALLOWED'; end if;
  return me;
end $$;
/* a block's present place: its latest batch cell (as owner_issue does) */
create or replace function public.packet_blocks_now(p_blocks uuid[])
returns table (block_id uuid, block_no text, code text, status text, weight numeric, length numeric, width numeric, height numeric, color text, batch_id uuid, batch_no text, machine text, run text, cell_no int)
language sql stable security definer set search_path = public as $$
  select k.id, k.block_no, k.short_code, case when k.deleted_at is null then k.status else 'deleted' end, k.weight, k.length, k.width, k.height, (select name from colors where id = k.color_id),
         b.id, b.batch_no, (select code from machines where id = b.ident_machine_id), b.ident_run, bc.cell_no
    from blocks k
    left join (select distinct on (c.block_id) c.block_id, c.batch_id, c.cell_no from batch_cells c
                where c.block_id is not null and c.held_at_cycle is null order by c.block_id, c.created_at desc) bc on bc.block_id = k.id
    left join batches b on b.id = bc.batch_id
   where k.id = any (p_blocks) $$;
/* the packet, locked for a change */
create or replace function public.packet_lock(p_id uuid, p_open boolean) returns master_packets language plpgsql security definer set search_path = public as $$
declare m master_packets;
begin
  select * into m from master_packets where id = p_id for update;
  if m.id is null then raise exception 'PACKET_NOT_FOUND'; end if;
  if p_open and m.status <> 'open' then raise exception 'PACKET_NOT_OPEN'; end if;
  return m;
end $$;
create or replace function public.packet_log(p_id uuid, p_who uuid, p_action text, p_detail jsonb) returns void language sql security definer set search_path = public as $$
  insert into master_packet_history(packet_id, person_id, action, detail) values (p_id, p_who, p_action, coalesce(p_detail, '{}'));
  update master_packets set updated_at = now() where id = p_id; $$;

-- ── read ──
create or replace function public.owner_packet_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform packet_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'packet_no', m.packet_no, 'title', m.title, 'status', m.status, 'buyer', m.buyer,
      'pcs', t.pcs, 'carats', t.carats, 'batches', t.batches, 'created_at', m.created_at, 'closed_at', m.closed_at, 'sold_at', m.sold_at) order by m.created_at desc, m.packet_no desc)
    from master_packets m cross join lateral (select count(*) pcs, round(coalesce(sum(i.weight), 0), 3)::text carats, count(distinct i.batch_id) batches
      from master_packet_items i where i.packet_id = m.id) t), '[]'::jsonb);
end $$;

/* flags per block, on an open packet only: 'no_weight', 'changed' (weight corrected since it was added), 'gone' (no longer a finished block) */
create or replace function public.owner_packet_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m master_packets; res jsonb;
begin
  perform packet_owner();
  select * into m from master_packets where id = p_id;
  if m.id is null then raise exception 'PACKET_NOT_FOUND'; end if;
  select jsonb_build_object('pcs', count(*), 'carats', round(coalesce(sum(i.weight), 0), 3)::text,
      'items', coalesce(jsonb_agg(jsonb_build_object('block_id', i.block_id, 'block_no', i.block_no, 'code', i.code, 'batch_id', i.batch_id, 'batch_no', i.batch_no, 'cell_no', i.cell_no,
        'machine', n.machine, 'run', n.run, 'weight', i.weight::text, 'now_weight', n.weight::text, 'length', n.length, 'width', n.width, 'height', n.height, 'color', n.color,
        'flag', case when m.status <> 'open' then null when n.status is null or n.status not in ('finished', 'issued') then 'gone'
                     when coalesce(n.weight, 0) <= 0 then 'no_weight' when n.weight is distinct from i.weight then 'changed' end)
        order by i.batch_no nulls last, i.cell_no nulls last, i.block_no), '[]'::jsonb)) into res
    from master_packet_items i left join packet_blocks_now(array(select block_id from master_packet_items where packet_id = p_id)) n on n.block_id = i.block_id
   where i.packet_id = p_id;
  return to_jsonb(m) - 'created_by' || res || jsonb_build_object('history', coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
    select jsonb_build_object('id', h.id, 'at', h.at, 'by', p.name, 'action', h.action, 'detail', h.detail) x
      from master_packet_history h left join people p on p.id = h.person_id where h.packet_id = p_id order by h.id desc limit 100) z), '[]'::jsonb));
end $$;

/* finished, separated blocks in no packet ('issued' = already handed to an owner on an OI slip: still a finished block) */
create or replace function public.owner_packet_stock() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform packet_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('block_id', n.block_id, 'block_no', n.block_no, 'code', n.code, 'status', n.status, 'weight', n.weight::text,
      'length', n.length, 'width', n.width, 'height', n.height, 'color', n.color, 'batch_id', n.batch_id, 'batch_no', n.batch_no, 'machine', n.machine, 'run', n.run, 'cell_no', n.cell_no)
      order by n.batch_no desc nulls last, n.cell_no, n.block_no)
    from packet_blocks_now(coalesce((select array_agg(k.id) from blocks k where k.status in ('finished', 'issued') and k.deleted_at is null
      and not exists (select 1 from master_packet_items i where i.block_id = k.id)), '{}')) n), '[]'::jsonb);
end $$;

-- ── change ──
/* { id, title, buyer, note }: makes the packet, or changes its words. The title is on the label, so only while open. A key left out stays as it is. */
create or replace function public.owner_packet_save(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := packet_owner(); m master_packets; pid uuid := nullif(p->>'id', '')::uuid; ttl text := nullif(trim(p->>'title'), ''); n int;
begin
  if pid is null then raise exception 'PACKET_NOT_FOUND'; end if;
  if length(ttl) > 60 or length(trim(p->>'buyer')) > 120 or length(trim(p->>'note')) > 500 then raise exception 'TEXT_TOO_LONG'; end if;
  perform pg_advisory_xact_lock(hashtext('master_packets'));   -- one number at a time
  select * into m from master_packets where id = pid for update;
  if m.id is null then
    select coalesce(max(substr(packet_no, 4)::int), 0) + 1 into n from master_packets;
    insert into master_packets(id, packet_no, title, buyer, note, created_by)
    values (pid, 'MP/' || case when n < 10000 then lpad(n::text, 4, '0') else n::text end, coalesce(ttl, 'FINAL BLOCKS'), nullif(trim(p->>'buyer'), ''), nullif(trim(p->>'note'), ''), me) returning * into m;
    perform packet_log(pid, me, 'created', jsonb_build_object('title', m.title));
  else
    if p ? 'title' and coalesce(ttl, 'FINAL BLOCKS') <> m.title and m.status <> 'open' then raise exception 'PACKET_NOT_OPEN'; end if;
    update master_packets set title = case when p ? 'title' then coalesce(ttl, 'FINAL BLOCKS') else title end,
      buyer = case when p ? 'buyer' then nullif(trim(p->>'buyer'), '') else buyer end, note = case when p ? 'note' then nullif(trim(p->>'note'), '') else note end where id = pid;
    if exists (select 1 from master_packets x where x.id = pid and (x.title, x.buyer, x.note) is distinct from (m.title, m.buyer, m.note)) then
      perform packet_log(pid, me, 'edited', (select jsonb_build_object('title', x.title, 'buyer', x.buyer, 'note', x.note) from master_packets x where x.id = pid)); end if;
  end if;
  return jsonb_build_object('id', pid, 'packet_no', m.packet_no);
end $$;

/* all or nothing. A block already in THIS packet is skipped (a retry after a lost answer) */
create or replace function public.owner_packet_add(p_id uuid, p_blocks uuid[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := packet_owner(); m master_packets := packet_lock(p_id, true); ids uuid[]; bad text; n int;
begin
  select array_agg(distinct x) into ids from unnest(p_blocks) x where x is not null and not exists (select 1 from master_packet_items where packet_id = p_id and block_id = x);
  if ids is null then return jsonb_build_object('added', 0); end if;
  if cardinality(ids) > 2000 then raise exception 'TOO_MANY_BLOCKS'; end if;
  perform 1 from blocks where id = any (ids) order by id for share;
  select string_agg(i.block_no || ' (' || o.packet_no || ')', ', ') into bad from master_packet_items i join master_packets o on o.id = i.packet_id where i.block_id = any (ids);
  if bad is not null then raise exception 'BLOCK_IN_PACKET %', bad; end if;
  if (select count(*) from blocks where id = any (ids) and status in ('finished', 'issued') and deleted_at is null) <> cardinality(ids) then raise exception 'BLOCK_NOT_FINISHED'; end if;
  insert into master_packet_items(packet_id, block_id, block_no, code, batch_id, batch_no, cell_no, weight, added_by)
    select p_id, b.block_id, b.block_no, b.code, b.batch_id, b.batch_no, b.cell_no, b.weight, me from packet_blocks_now(ids) b;
  get diagnostics n = row_count;
  perform packet_log(p_id, me, 'added', (select jsonb_build_object('pcs', count(*), 'carats', round(coalesce(sum(weight), 0), 3)::text, 'blocks', jsonb_agg(block_no order by block_no))
    from master_packet_items where packet_id = p_id and block_id = any (ids)));
  return jsonb_build_object('added', n);
exception when unique_violation then raise exception 'BLOCK_IN_PACKET';   -- two phones at the same moment
end $$;

create or replace function public.owner_packet_remove(p_id uuid, p_blocks uuid[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := packet_owner(); m master_packets := packet_lock(p_id, true); d jsonb;
begin
  with x as (delete from master_packet_items where packet_id = p_id and block_id = any (p_blocks) returning block_no, weight)
    select jsonb_build_object('pcs', count(*), 'carats', round(coalesce(sum(weight), 0), 3)::text, 'blocks', jsonb_agg(block_no order by block_no)) into d from x;
  if (d->>'pcs')::int > 0 then perform packet_log(p_id, me, 'removed', d); end if;
  return jsonb_build_object('removed', (d->>'pcs')::int);
end $$;

/* take today's weights of the blocks (a weight was corrected or added after the block went in) */
create or replace function public.owner_packet_refresh(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := packet_owner(); m master_packets := packet_lock(p_id, true); d jsonb;
begin
  with old as (select i.block_id, i.weight from master_packet_items i where i.packet_id = p_id),
       up as (update master_packet_items i set weight = k.weight from blocks k where i.packet_id = p_id and k.id = i.block_id and k.weight is distinct from i.weight returning i.block_id, i.block_no, i.weight)
    select jsonb_agg(jsonb_build_object('block', up.block_no, 'from', old.weight::text, 'to', up.weight::text) order by up.block_no) into d from up join old using (block_id);
  if d is not null then perform packet_log(p_id, me, 'weights', jsonb_build_object('changes', d)); end if;
  return jsonb_build_object('updated', coalesce(jsonb_array_length(d), 0));
end $$;

/* open → closed → sold; closed → open; sold → open only with a reason. Closing needs blocks, each with a weight that is still right */
create or replace function public.owner_packet_status(p_id uuid, p_status text, p_reason text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := packet_owner(); m master_packets := packet_lock(p_id, false); why text := nullif(trim(p_reason), ''); flags text[]; g jsonb;
begin
  if m.status = p_status then return jsonb_build_object('status', m.status); end if;   -- a second tap
  if (m.status, p_status) not in (('open', 'closed'), ('closed', 'sold'), ('closed', 'open'), ('sold', 'open')) then raise exception 'BAD_PACKET_STEP'; end if;
  if m.status = 'sold' and why is null then raise exception 'REASON_REQUIRED'; end if;
  g := owner_packet_get(p_id);
  if m.status = 'open' then
    if (g->>'pcs')::int = 0 then raise exception 'PACKET_EMPTY'; end if;
    select array_agg(distinct x->>'flag') into flags from jsonb_array_elements(g->'items') x where x->>'flag' is not null;
    if 'gone' = any (flags) then raise exception 'BLOCK_NOT_FINISHED'; elsif 'no_weight' = any (flags) then raise exception 'WEIGHT_MISSING'; elsif 'changed' = any (flags) then raise exception 'WEIGHT_CHANGED'; end if;
  end if;
  update master_packets set status = p_status, closed_at = case p_status when 'closed' then now() when 'open' then null else closed_at end,
    sold_at = case p_status when 'sold' then now() else null end where id = p_id;
  perform packet_log(p_id, me, case p_status when 'open' then 'reopened' else p_status end, jsonb_strip_nulls(jsonb_build_object('pcs', g->'pcs', 'carats', g->'carats', 'reason', why)));
  return jsonb_build_object('status', p_status);
end $$;

revoke all on function public.packet_owner(), public.packet_blocks_now(uuid[]), public.packet_lock(uuid, boolean), public.packet_log(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.owner_packet_list(), public.owner_packet_get(uuid), public.owner_packet_stock(), public.owner_packet_save(jsonb), public.owner_packet_add(uuid, uuid[]),
  public.owner_packet_remove(uuid, uuid[]), public.owner_packet_refresh(uuid), public.owner_packet_status(uuid, text, text) from public, anon;
grant execute on function public.owner_packet_list(), public.owner_packet_get(uuid), public.owner_packet_stock(), public.owner_packet_save(jsonb), public.owner_packet_add(uuid, uuid[]),
  public.owner_packet_remove(uuid, uuid[]), public.owner_packet_refresh(uuid), public.owner_packet_status(uuid, text, text) to authenticated;

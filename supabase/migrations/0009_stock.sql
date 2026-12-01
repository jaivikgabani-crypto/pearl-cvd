-- Pearl CVD · Phase 3 · purchases, numbering, piece_events ledger, scrap, stock, scan-to-history

-- ───────────────────────── purchases ─────────────────────────
create table purchases (
  id uuid primary key default gen_random_uuid(),
  purchase_no text not null unique,          -- PUR/281126/0276
  purchase_code text not null unique,        -- PS276 (used inside seed numbers)
  site_id uuid not null references sites(id),
  party_id uuid references parties(id),
  purchase_date date not null,
  kind text not null check (kind in ('seed','moly','consumable')),
  consumable_id uuid references consumables(id),
  total_pcs int not null default 0,
  weight_ct numeric(10,3), price_ct numeric(12,2), total_value numeric(14,2),
  location text, notes text
);
select app_std_table('purchases');

create table purchase_lines (                -- consumables (gas, parts…) and any non-piece items
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  item text not null, qty numeric(12,3) not null, unit text, rate numeric(12,2), value numeric(14,2)
);
select app_std_table('purchase_lines');

alter table seeds  add column if not exists purchase_id uuid references purchases(id);
alter table molies add column if not exists purchase_id uuid references purchases(id);
alter table seeds  add column if not exists scrap_reason text;
alter table blocks add column if not exists scrap_reason text;
alter table molies add column if not exists scrap_reason text;

do $$
declare t text;
begin
  foreach t in array array['purchases','purchase_lines'] loop
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create policy purchases_read on purchases for select to authenticated using (site_id in (select visible_site_ids()));
create policy purchase_lines_read on purchase_lines for select to authenticated using (purchase_id in (select id from purchases));

-- continue Kodllin's purchase counter (PUR/…/0275 → 0276) and moly counters per type
insert into number_sequences(kind, scope, last_value) values ('purchase_no', '', 275) on conflict do nothing;
insert into number_sequences(kind, scope, last_value)
select 'moly_no', t.code, max(coalesce(nullif(regexp_replace(m.moly_no, '^.*/(\d+)$', '\1'), m.moly_no)::int, 0))
from molies m join moly_types t on t.id = m.moly_type_id where m.moly_no ~ '/\d+$' group by t.code
on conflict (kind, scope) do update set last_value = greatest(number_sequences.last_value, excluded.last_value);

-- ───────────────────────── piece_events: the genealogy ledger ─────────────────────────
-- One row per movement/measurement of a seed, block or chocolate. Written by triggers, so no code path can skip it.
-- A function can name the event precisely with set_config('app.event_type', 'faced', true) (used by laser in Phase 4).
create table piece_events (
  id bigint generated always as identity primary key,
  piece_type text not null check (piece_type in ('seed','block','chocolate')),
  piece_id uuid not null,
  piece_no text,
  event_type text not null,                  -- purchased, imported, created, loaded, grown, consumed, scrapped, measured, issued, received, faced, cut, seed_removed, polished, unscrapped …
  at timestamptz not null default now(),
  from_status text, to_status text,
  weight numeric(10,4), length numeric(8,2), width numeric(8,2), height numeric(8,2),
  batch_id uuid, cycle_id uuid, purchase_id uuid, ref_table text, ref_id uuid,
  site_id uuid, note text,
  person_id uuid, device_id uuid
);
create index on piece_events (piece_type, piece_id, at);
create index on piece_events (batch_id);
alter table piece_events enable row level security;
create policy piece_events_read on piece_events for select to authenticated using (site_id in (select visible_site_ids()));

create or replace function app_piece_event() returns trigger language plpgsql security definer set search_path = public as $$
declare
  ptype text := case tg_table_name when 'seeds' then 'seed' when 'blocks' then 'block' else 'chocolate' end;
  pno text; ev text := nullif(current_setting('app.event_type', true), '');
  j jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  bid uuid; cid uuid; w numeric;
begin
  pno := coalesce(j->>'seed_no', j->>'block_no', j->>'chocolate_no');
  if tg_op = 'UPDATE' then
    if (o->>'status') is not distinct from (j->>'status')
       and (o->>'weight') is not distinct from (j->>'weight') and (o->>'current_weight') is not distinct from (j->>'current_weight')
       and (o->>'length') is not distinct from (j->>'length') and (o->>'width') is not distinct from (j->>'width')
       and (o->>'height') is not distinct from (j->>'height') and ev is null then
      return new;    -- nothing that matters for genealogy changed
    end if;
  end if;
  if ev is null then
    ev := case
      when tg_op = 'INSERT' and (j->>'kodllin_id') is not null then 'imported'
      when tg_op = 'INSERT' and (j->>'purchase_id') is not null then 'purchased'
      when tg_op = 'INSERT' and ptype = 'chocolate' then 'grown'
      when tg_op = 'INSERT' then 'created'
      when j->>'status' = 'scrapped' and o->>'status' <> 'scrapped' then 'scrapped'
      when o->>'status' = 'scrapped' and j->>'status' <> 'scrapped' then 'unscrapped'
      when j->>'status' in ('in_batch','in_machine') and o->>'status' not in ('in_batch','in_machine') then 'loaded'
      when j->>'status' = 'consumed' and ptype <> 'chocolate' then 'grown_into_chocolate'
      when j->>'status' = 'consumed' then 'consumed'
      when j->>'status' = 'completed' then 'completed'
      when (o->>'status') is distinct from (j->>'status') then 'status_changed'
      else 'measured' end;
  end if;
  -- context: which batch / cycle
  if ptype = 'chocolate' then
    bid := (j->>'batch_id')::uuid;
    cid := case when ev = 'grown' then (j->>'origin_cycle_id')::uuid
                else (select c.id from cycles c where c.input_chocolate_id = new.id order by c.cycle_no desc limit 1) end;
  elsif ev in ('loaded','grown_into_chocolate') then
    select bc.batch_id into bid from batch_cells bc where (ptype = 'seed' and bc.seed_id = new.id) or (ptype = 'block' and bc.block_id = new.id)
     order by bc.created_at desc limit 1;
    if ev = 'grown_into_chocolate' then
      select c.id into cid from cycles c where c.batch_id = bid and c.is_final order by c.cycle_no desc limit 1;
    end if;
  end if;
  w := coalesce((j->>'current_weight')::numeric, (j->>'weight')::numeric);
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, length, width, height,
                           batch_id, cycle_id, purchase_id, site_id, note, person_id, device_id)
  values (ptype, new.id, pno, ev, now(), o->>'status', j->>'status', w, (j->>'length')::numeric, (j->>'width')::numeric, (j->>'height')::numeric,
          bid, cid, (j->>'purchase_id')::uuid, (j->>'site_id')::uuid, nullif(current_setting('app.event_note', true), ''),
          current_person_id(), (current_device()).id);
  return new;
end $$;
create trigger trg_piece_event after insert or update on seeds for each row execute function app_piece_event();
create trigger trg_piece_event after insert or update on blocks for each row execute function app_piece_event();
create trigger trg_piece_event after insert or update on chocolates for each row execute function app_piece_event();

-- Backfill: one 'imported' event per piece already in the system (Kodllin snapshot), at its creation time.
insert into piece_events(piece_type, piece_id, piece_no, event_type, at, to_status, weight, length, width, height, site_id, note)
select 'seed', id, seed_no, 'imported', created_at, status, weight, length, width, height, site_id, 'Kodllin snapshot 01-12-2026' from seeds
union all
select 'block', id, block_no, 'imported', created_at, status, weight, length, width, height, site_id, 'Kodllin snapshot 01-12-2026' from blocks
union all
select 'chocolate', id, chocolate_no, 'grown', created_at, status, coalesce(current_weight, weight), length, width, height, site_id, null from chocolates;

-- ───────────────────────── create purchase (office, online) ─────────────────────────
-- Seed numbers follow Kodllin: DDMMYY/L/W/<band>/SC01/PS<n>_<k>; molies: <type code>/<nnnn> per type.
create or replace function create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := gen_random_uuid(); seq bigint; pdate date := (p->>'purchase_date')::date; site uuid := (p->>'site_id')::uuid;
        pcode text; pno text; it jsonb; k int := 0; sb size_bands; mt moly_types; n int; i int; tw numeric := 0; made jsonb := '[]'::jsonb;
        sno text; bc text; mno text; cons uuid;
begin
  if not has_role('admin','supervisor') then raise exception 'ONLY_ADMIN_OR_SUPERVISOR'; end if;
  if site is null or site not in (select visible_site_ids()) then raise exception 'SITE_NOT_ALLOWED'; end if;
  if p->>'kind' not in ('seed','moly','consumable') then raise exception 'BAD_KIND'; end if;
  if pdate is null then raise exception 'DATE_REQUIRED'; end if;
  seq := next_number('purchase_no');
  pcode := 'PS' || seq; pno := 'PUR/' || to_char(pdate, 'DDMMYY') || '/' || lpad(seq::text, 4, '0');
  select id into cons from consumables where name = case p->>'kind' when 'seed' then 'Seed' when 'moly' then 'Moly' else 'Cylinder' end;
  insert into purchases(id, purchase_no, purchase_code, site_id, party_id, purchase_date, kind, consumable_id, price_ct, location, notes)
  values (pid, pno, pcode, site, nullif(p->>'party_id','')::uuid, pdate, p->>'kind', coalesce(nullif(p->>'consumable_id','')::uuid, cons),
          jnum(p,'price_ct'), nullif(p->>'location',''), nullif(p->>'notes',''));

  if p->>'kind' = 'seed' then
    for it in select value from jsonb_array_elements(coalesce(p->'seeds','[]'::jsonb)) loop
      k := k + 1;
      select * into sb from size_bands where id = (it->>'size_band_id')::uuid;
      if sb.id is null then raise exception 'SIZE_BAND_REQUIRED (row %)', k; end if;
      if jnum(it,'weight') is null or jnum(it,'weight') <= 0 then raise exception 'WEIGHT_REQUIRED (row %)', k; end if;
      sno := to_char(pdate, 'DDMMYY') || '/' || sb.label || '/SC01/' || pcode || '_' || k;
      bc := '1' || lpad(next_number('barcode_seed')::text, 9, '0');
      insert into seeds(seed_no, barcode, lot_no, site_id, size_band_id, color_id, stress_id, weight, length, width, height, purchase_id, status)
      values (sno, bc, nullif(it->>'lot_no',''), site, sb.id, nullif(it->>'color_id','')::uuid, nullif(it->>'stress_id','')::uuid,
              jnum(it,'weight'), jnum(it,'length'), jnum(it,'width'), jnum(it,'height'), pid, 'available');
      tw := tw + jnum(it,'weight');
      made := made || jsonb_build_array(jsonb_build_object('no', sno, 'barcode', bc, 'weight', jnum(it,'weight')));
    end loop;
    if k = 0 then raise exception 'NO_SEEDS'; end if;
  elsif p->>'kind' = 'moly' then
    select * into mt from moly_types where id = (p->>'moly_type_id')::uuid;
    n := coalesce((p->>'qty')::int, 0);
    if mt.id is null or n < 1 or n > 500 then raise exception 'MOLY_TYPE_AND_QTY_REQUIRED'; end if;
    for i in 1..n loop
      mno := mt.code || '/' || lpad(next_number('moly_no', mt.code)::text, 4, '0');
      insert into molies(moly_no, moly_type_id, site_id, status, purchase_id) values (mno, mt.id, site, 'available', pid);
      made := made || jsonb_build_array(jsonb_build_object('no', mno));
    end loop;
    k := n;
  else
    for it in select value from jsonb_array_elements(coalesce(p->'lines','[]'::jsonb)) loop
      k := k + 1;
      insert into purchase_lines(purchase_id, item, qty, unit, rate, value)
      values (pid, it->>'item', jnum(it,'qty'), nullif(it->>'unit',''), jnum(it,'rate'), coalesce(jnum(it,'value'), jnum(it,'qty') * jnum(it,'rate')));
    end loop;
  end if;
  update purchases set total_pcs = k, weight_ct = nullif(tw, 0),
         total_value = coalesce(jnum(p,'total_value'), case when jnum(p,'price_ct') is not null then round(tw * jnum(p,'price_ct'), 2) end,
                                (select sum(value) from purchase_lines where purchase_id = pid))
   where id = pid;
  return jsonb_build_object('purchase_id', pid, 'purchase_no', pno, 'purchase_code', pcode, 'items', made);
end $$;

-- ───────────────────────── scrap / unscrap (supervisor) ─────────────────────────
create or replace function scrap_piece(p_type text, p_id uuid, p_reason text, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not has_role('admin','supervisor') then raise exception 'ONLY_ADMIN_OR_SUPERVISOR'; end if;
  if not p_undo and nullif(trim(p_reason), '') is null then raise exception 'REASON_REQUIRED'; end if;
  perform set_config('app.event_note', coalesce(p_reason, ''), true);
  if p_type = 'seed' then
    select status into cur from seeds where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update seeds set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'block' then
    select status into cur from blocks where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update blocks set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'moly' then
    select status into cur from molies where id = p_id and site_id in (select visible_site_ids()) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    update molies set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  else raise exception 'BAD_TYPE'; end if;
  perform set_config('app.event_note', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── stock summaries ─────────────────────────
create or replace function stock_summary() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'seeds_by_band', coalesce((select jsonb_agg(x order by x->>'band') from (
        select jsonb_build_object('band', coalesce(sb.label, '—'), 'pcs', count(*), 'weight', round(sum(s.weight), 3),
               'min_stock', null) x
        from seeds s left join size_bands sb on sb.id = s.size_band_id
        where s.status = 'available' and s.site_id in (select visible_site_ids()) group by sb.label) q), '[]'::jsonb),
    'molies_by_type', coalesce((select jsonb_agg(x order by x->>'type') from (
        select jsonb_build_object('type', coalesce(t.code, '—'), 'available', count(*) filter (where m.status = 'available'),
               'in_use', count(*) filter (where m.status = 'in_use'), 'scrapped', count(*) filter (where m.status = 'scrapped')) x
        from molies m left join moly_types t on t.id = m.moly_type_id where m.site_id in (select visible_site_ids()) group by t.code) q), '[]'::jsonb),
    'totals', jsonb_build_object(
      'seeds', (select jsonb_object_agg(status, n) from (select status, count(*) n from seeds where site_id in (select visible_site_ids()) group by status) a),
      'blocks', (select jsonb_object_agg(status, n) from (select status, count(*) n from blocks where site_id in (select visible_site_ids()) group by status) a),
      'chocolates', (select jsonb_object_agg(status, n) from (select status, count(*) n from chocolates where site_id in (select visible_site_ids()) group by status) a),
      'molies', (select jsonb_object_agg(status, n) from (select status, count(*) n from molies where site_id in (select visible_site_ids()) group by status) a)))
$$;

-- ───────────────────────── piece history (scan) ─────────────────────────
-- Find by number or barcode across seeds, blocks, chocolates; return details, events, photos, parent/child links.
create or replace function piece_history(p_query text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(p_query); s seeds; b blocks; c chocolates; res jsonb;
begin
  select * into s from seeds where (seed_no = q or barcode = q) and site_id in (select visible_site_ids()) limit 1;
  if s.id is not null then
    return jsonb_build_object('type', 'seed', 'piece', to_jsonb(s) || jsonb_build_object(
        'size_band', (select label from size_bands where id = s.size_band_id), 'color', (select code from colors where id = s.color_id),
        'stress', (select code from stress_types where id = s.stress_id),
        'purchase', (select jsonb_build_object('purchase_no', purchase_no, 'date', purchase_date, 'party', (select name from parties where id = party_id)) from purchases where id = s.purchase_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'seed' and e.piece_id = s.id),
      'batches', (select coalesce(jsonb_agg(jsonb_build_object('batch_no', bt.batch_no, 'cell_no', bc.cell_no, 'machine', m.code, 'status', bt.status) order by bt.loaded_at), '[]'::jsonb)
                  from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.seed_id = s.id),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where seed_id = s.id),
      'photos', '[]'::jsonb);
  end if;
  select * into b from blocks where (block_no = q or barcode = q) and site_id in (select visible_site_ids()) limit 1;
  if b.id is not null then
    return jsonb_build_object('type', 'block', 'piece', to_jsonb(b) || jsonb_build_object(
        'size_band', (select label from size_bands where id = b.size_band_id), 'color', (select code from colors where id = b.color_id),
        'stress', (select code from stress_types where id = b.stress_id),
        'parent', (select jsonb_build_object('type', 'block', 'no', block_no) from blocks where id = b.parent_block_id),
        'seed', (select jsonb_build_object('type', 'seed', 'no', seed_no, 'status', status) from seeds where id = b.seed_id),
        'chocolate', (select jsonb_build_object('type', 'chocolate', 'no', chocolate_no) from chocolates where id = b.chocolate_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'block' and e.piece_id = b.id),
      'batches', (select coalesce(jsonb_agg(jsonb_build_object('batch_no', bt.batch_no, 'cell_no', bc.cell_no, 'machine', m.code, 'status', bt.status) order by bt.loaded_at), '[]'::jsonb)
                  from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.block_id = b.id),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where parent_block_id = b.id),
      'photos', '[]'::jsonb);
  end if;
  select * into c from chocolates where (chocolate_no = q or barcode = q or chocolate_no = 'CH_' || q) and site_id in (select visible_site_ids()) limit 1;
  if c.id is not null then
    return jsonb_build_object('type', 'chocolate', 'piece', to_jsonb(c) || jsonb_build_object(
        'batch', (select jsonb_build_object('batch_no', bt.batch_no, 'machine', m.code) from batches bt join machines m on m.id = bt.machine_id where bt.id = c.batch_id),
        'color', (select code from colors where id = c.color_id), 'stress', (select code from stress_types where id = c.stress_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'chocolate' and e.piece_id = c.id),
      'batches', '[]'::jsonb,
      'cycles', (select coalesce(jsonb_agg(jsonb_build_object('cycle_no', cy.cycle_no, 'run_no', cy.run_no, 'start_at', cy.start_at, 'end_at', cy.end_at,
                    'avg_growth_rate', cy.avg_growth_rate, 'mkb_pct', cy.mkb_pct, 'net_weight', cy.net_weight, 'is_final', cy.is_final) order by cy.cycle_no), '[]'::jsonb)
                 from cycles cy where cy.batch_id = c.batch_id and cy.cycle_no <= coalesce((select cycle_no from cycles where id = c.origin_cycle_id), 9999)),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where chocolate_id = c.id),
      'photos', (select coalesce(jsonb_agg(jsonb_build_object('path', storage_path, 'kind', kind, 'taken_at', taken_at) order by taken_at), '[]'::jsonb)
                 from photos where entity_type = 'cycle' and entity_id in (select id from cycles where batch_id = c.batch_id)));
  end if;
  return null;
end $$;

-- search for the stock lists (paged)
create or replace function stock_search(p_type text, p_q text default '', p_status text default 'available', p_band uuid default null, p_limit int default 100, p_offset int default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  select case p_type
    when 'seed' then (select jsonb_build_object('total', (select count(*) from seeds s where s.site_id in (select visible_site_ids()) and (p_status = 'all' or s.status = p_status)
                        and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q) and (p_band is null or s.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', s.id, 'no', s.seed_no, 'barcode', s.barcode, 'status', s.status, 'weight', s.weight, 'length', s.length, 'width', s.width,
                 'height', s.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'lot', s.lot_no) r
          from seeds s left join size_bands sb on sb.id = s.size_band_id left join colors co on co.id = s.color_id left join stress_types st on st.id = s.stress_id
          where s.site_id in (select visible_site_ids()) and (p_status = 'all' or s.status = p_status)
            and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q) and (p_band is null or s.size_band_id = p_band)
          order by s.created_at desc, s.seed_no desc limit p_limit offset p_offset) x)
    when 'block' then (select jsonb_build_object('total', (select count(*) from blocks b where b.site_id in (select visible_site_ids()) and (p_status = 'all' or b.status = p_status)
                        and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q) and (p_band is null or b.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', b.id, 'no', b.block_no, 'barcode', b.barcode, 'status', b.status, 'weight', b.weight, 'length', b.length, 'width', b.width,
                 'height', b.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'grow_count', b.grow_count, 'seed_separated', b.seed_separated) r
          from blocks b left join size_bands sb on sb.id = b.size_band_id left join colors co on co.id = b.color_id left join stress_types st on st.id = b.stress_id
          where b.site_id in (select visible_site_ids()) and (p_status = 'all' or b.status = p_status)
            and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q) and (p_band is null or b.size_band_id = p_band)
          order by b.created_at desc, b.block_no desc limit p_limit offset p_offset) x)
    when 'chocolate' then (select jsonb_build_object('total', (select count(*) from chocolates c where c.site_id in (select visible_site_ids()) and (p_status = 'all' or c.status = p_status)
                        and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'barcode', c.barcode, 'status', c.status, 'weight', coalesce(c.current_weight, c.weight),
                 'length', c.length, 'width', c.width, 'height', c.height, 'batch', bt.batch_no, 'pieces', c.total_pieces) r
          from chocolates c left join batches bt on bt.id = c.batch_id
          where c.site_id in (select visible_site_ids()) and (p_status = 'all' or c.status = p_status)
            and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q)
          order by c.created_at desc limit p_limit offset p_offset) x)
    when 'moly' then (select jsonb_build_object('total', (select count(*) from molies m where m.site_id in (select visible_site_ids()) and (p_status = 'all' or m.status = p_status)
                        and (p_q = '' or m.moly_no ilike '%' || p_q || '%')),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', m.id, 'no', m.moly_no, 'status', m.status, 'type', t.code) r
          from molies m left join moly_types t on t.id = m.moly_type_id
          where m.site_id in (select visible_site_ids()) and (p_status = 'all' or m.status = p_status) and (p_q = '' or m.moly_no ilike '%' || p_q || '%')
          order by m.moly_no limit p_limit offset p_offset) x)
  end
$$;

revoke all on function create_purchase(jsonb), scrap_piece(text, uuid, text, boolean), stock_summary(), piece_history(text),
  stock_search(text, text, text, uuid, int, int) from public, anon;
grant execute on function create_purchase(jsonb), scrap_piece(text, uuid, text, boolean), stock_summary(), piece_history(text),
  stock_search(text, text, text, uuid, int, int) to authenticated;

-- Pearl Exim is the supplier on Kodllin's seed purchases.
insert into parties(name, kind) select 'Pearl Exim', 'supplier' where not exists (select 1 from parties where name = 'Pearl Exim');

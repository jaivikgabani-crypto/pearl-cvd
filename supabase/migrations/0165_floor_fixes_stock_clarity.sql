-- 0165 · floor fixes and stock clarity (owner 24-12-2026)
-- 1. A cycle never starts without a moly: the batch must have at least one real moly (the top moly). Typed stacking text is only a note.
-- 2. A moly marked "in use" that is on no live batch (61 from Kodllin) can be picked again; the phone shows a small "was marked in use" tag.
-- 3. A piece cannot hang over a moly in real life, so the holder-circle rule is gone from every save; the piece count, one piece per place and valid
--    row / place numbers are still checked. The holder Ø now always follows the top moly.
-- 4. Held pieces are one thing everywhere: piece_holds() (same rule as the hold box) feeds the stock list, filter, sliders, totals and the piece page.
-- Additive for phones on the old version: `where` keeps its shape (who = machine, job = batch), the reason and decision are new fields.

-- ── one moly rule ──
create or replace function public.moly_is_free(p_moly uuid, p_batch uuid default null)
 returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from molies m where m.id = p_moly and m.deleted_at is null
    and (m.status = 'available' or (m.status = 'in_use' and not exists (
      select 1 from batch_molies x join batches y on y.id = x.batch_id
       where x.moly_id = m.id and x.batch_id is distinct from p_batch and y.deleted_at is null and y.status in ('loaded', 'growing'))))) $$;
revoke all on function public.moly_is_free(uuid, uuid) from public, anon, authenticated;

-- ── one hold rule ──
create or replace function public.piece_holds(p_type text)
 returns table(piece_id uuid, batch_id uuid, cell_id uuid, held_at_cycle integer, reason text, decision text)
 language sql stable security definer set search_path to 'public' as $$
  select coalesce(bc.seed_id, bc.block_id), bc.batch_id, bc.id, bc.held_at_cycle, bc.hold_reason, bc.hold_decision
    from batch_cells bc join batches b on b.id = bc.batch_id
   where bc.held_at_cycle is not null and bc.released_at is null and b.deleted_at is null
     and case p_type when 'seed' then bc.seed_id is not null when 'block' then bc.block_id is not null else false end $$;
revoke all on function public.piece_holds(text) from public, anon, authenticated;
create index if not exists batch_cells_active_hold on public.batch_cells (batch_id) where held_at_cycle is not null and released_at is null;

create or replace function public.piece_hold(p_type text, p_id uuid)
 returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('k', 'hold', 'job', b.batch_no, 'who', (select mm.code from cycles cy join machines mm on mm.id = cy.machine_id where cy.batch_id = b.id and cy.deleted_at is null and cy.cycle_no < h.held_at_cycle order by cy.cycle_no desc limit 1),
      'at', coalesce((select max(e.at) from piece_events e where e.piece_id = p_id and e.batch_id = b.id and e.event_type = 'held'), (select cy.start_at from cycles cy where cy.batch_id = b.id and cy.cycle_no = h.held_at_cycle and cy.deleted_at is null limit 1)),
      'reason', h.reason, 'decision', h.decision, 'cycle', h.held_at_cycle, 'batch_id', b.id)
    from piece_holds(p_type) h join batches b on b.id = h.batch_id where h.piece_id = p_id order by h.held_at_cycle desc limit 1 $$;
revoke all on function public.piece_hold(text, uuid) from public, anon, authenticated;


-- where a piece is: held first
create or replace function public.piece_where(p_type text, p_id uuid, p_status text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    case when p_type in ('seed', 'block') then piece_hold(p_type, p_id) end,   -- 0165: held pieces lie in the hold box, not in the batch
    (select jsonb_build_object('k', 'laser', 'job', j.job_no, 'who', coalesce(pe.name, pa.name), 'at', j.issued_at)
       from laser_job_inputs i join laser_jobs j on j.id = i.job_id
       left join people pe on pe.id = coalesce(j.issued_to_person, j.taken_by) left join parties pa on pa.id = j.issued_to_party
      where i.piece_type = p_type and i.piece_id = p_id and i.status = 'pending' and i.deleted_at is null and j.status = 'issued' and j.deleted_at is null
      order by j.issued_at desc limit 1),
    (select jsonb_build_object('k', 'polish', 'job', j.job_no, 'who', pe.name, 'at', j.issued_at)
       from polish_job_pieces p join polish_jobs j on j.id = p.job_id left join people pe on pe.id = j.issued_to
      where p.piece_type = p_type and p.piece_id = p_id and not coalesce(p.held, false) and j.status = 'issued' and j.deleted_at is null
      order by j.issued_at desc limit 1),
    (select jsonb_build_object('k', 'issued', 'job', o.issue_no, 'who', pa.name, 'at', o.issued_at)
       from owner_issue_pieces op join owner_issues o on o.id = op.issue_id left join parties pa on pa.id = o.party_id
      where op.piece_type = p_type and op.piece_id = p_id and o.status = 'issued' and o.deleted_at is null
      order by o.issued_at desc limit 1),
    (select jsonb_build_object('k', 'batch', 'job', b.batch_no, 'who', coalesce((select mm.code from cycles cy join machines mm on mm.id = cy.machine_id where cy.batch_id = b.id and cy.end_at is null and cy.deleted_at is null order by cy.start_at desc limit 1), m.code), 'at', b.loaded_at)
       from batch_cells bc join batches b on b.id = bc.batch_id left join machines m on m.id = b.machine_id
      where p_type in ('seed', 'block') and ((p_type = 'seed' and bc.seed_id = p_id) or (p_type = 'block' and bc.block_id = p_id)) and bc.released_at is null and bc.deleted_at is null and b.deleted_at is null
        and b.status not in ('completed', 'cancelled') and p_status = 'in_batch'
      order by bc.created_at desc limit 1),
    (select jsonb_build_object('k', 'batch', 'job', b.batch_no, 'who', coalesce((select mm.code from cycles cy join machines mm on mm.id = cy.machine_id where cy.batch_id = b.id and cy.end_at is null and cy.deleted_at is null order by cy.start_at desc limit 1), m.code), 'at', b.loaded_at)
       from chocolates c join batches b on b.id = c.batch_id left join machines m on m.id = b.machine_id
      where p_type = 'chocolate' and c.id = p_id and p_status = 'in_machine'))
$function$;

-- stock list: status 'on_hold'; a held piece is no longer listed as in batch / at polish
create or replace function public.stock_search_f_core(p_type text, p_q text, p_status text, p_band uuid, p_f jsonb, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case p_type
    when 'seed' then (select jsonb_build_object('total', (select count(*) from seeds s where s.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then s.status = 'available' when 'on_hold' then s.id = any(array(select piece_id from piece_holds('seed')))
                          else s.status = p_status and s.id <> all(array(select piece_id from piece_holds('seed'))) end
                        and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_id_ok(s.id, p_f) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', s.id, 'where', case when s.status <> 'available' then piece_where('seed', s.id, s.status) end, 'no', s.seed_no, 'barcode', s.barcode, 'status', s.status, 'weight', s.weight, 'length', s.length, 'width', s.width,
                 'height', s.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'lot', s.lot_no, 'grade', s.grade, 'since', s.created_at, 'party', (select pa.name from purchases pu join parties pa on pa.id = pu.party_id where pu.id = s.purchase_id),
                 'bought', (select pu.purchase_date from purchases pu where pu.id = s.purchase_id), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'seed' and pe.piece_id = s.id order by pe.at desc limit 1)) r
          from seeds s left join size_bands sb on sb.id = s.size_band_id left join colors co on co.id = s.color_id left join stress_types st on st.id = s.stress_id
          where s.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then s.status = 'available' when 'on_hold' then s.id = any(array(select piece_id from piece_holds('seed')))
                          else s.status = p_status and s.id <> all(array(select piece_id from piece_holds('seed'))) end
            and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_id_ok(s.id, p_f) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)
          order by s.created_at desc, s.seed_no desc limit p_limit offset p_offset) x)
    when 'block' then (select jsonb_build_object('total', (select count(*) from blocks b where b.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then b.status = 'available' when 'on_hold' then b.id = any(array(select piece_id from piece_holds('block')))
                          else b.status = p_status and b.id <> all(array(select piece_id from piece_holds('block'))) end
                        and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_id_ok(b.id, p_f) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', b.id, 'where', case when b.status <> 'available' then piece_where('block', b.id, b.status) end, 'no', b.block_no, 'barcode', b.barcode, 'status', b.status, 'weight', b.weight, 'length', b.length, 'width', b.width,
                 'height', b.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'grow_count', b.grow_count, 'seed_separated', b.seed_separated, 'grade', b.grade, 'since', b.created_at,
                 'from_seed', (select coalesce(sd.short_code, sd.seed_no) from seeds sd where sd.id = b.seed_id),
                 'grown', (select count(*) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id and pe.event_type = 'grown'), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id order by pe.at desc limit 1)) r
          from blocks b left join size_bands sb on sb.id = b.size_band_id left join colors co on co.id = b.color_id left join stress_types st on st.id = b.stress_id
          where b.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then b.status = 'available' when 'on_hold' then b.id = any(array(select piece_id from piece_holds('block')))
                          else b.status = p_status and b.id <> all(array(select piece_id from piece_holds('block'))) end
            and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_id_ok(b.id, p_f) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)
          order by b.created_at desc, b.block_no desc limit p_limit offset p_offset) x)
    when 'chocolate' then (select jsonb_build_object('total', (select count(*) from chocolates c where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
                        and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_id_ok(c.id, p_f) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', c.id, 'where', case when c.status <> 'available' then piece_where('chocolate', c.id, c.status) end, 'no', c.chocolate_no, 'barcode', c.barcode, 'status', c.status, 'weight', coalesce(c.current_weight, c.weight),
                 'length', c.length, 'width', c.width, 'height', c.height, 'batch', bt.batch_no, 'pieces', c.total_pieces, 'first_weight', c.weight, 'since', c.created_at, 'color', co.code, 'stress', st.code, 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'chocolate' and pe.piece_id = c.id order by pe.at desc limit 1)) r
          from chocolates c left join batches bt on bt.id = c.batch_id left join colors co on co.id = c.color_id left join stress_types st on st.id = c.stress_id
          where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
            and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_id_ok(c.id, p_f) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)
          order by c.created_at desc limit p_limit offset p_offset) x)
    when 'moly' then (select jsonb_build_object('total', (select count(*) from molies m where m.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or m.status = p_status)
                        and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', m.id, 'no', m.moly_no, 'status', m.status, 'type', t.code) r
          from molies m left join moly_types t on t.id = m.moly_type_id
          where m.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or m.status = p_status) and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)
          order by m.moly_no limit p_limit offset p_offset) x)
  end
$function$;

create or replace function public.stock_ranges(p_type text, p_status text DEFAULT 'available'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; ps float8[] := array(select g / 100.0 from generate_series(0, 100) g);
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  if p_type = 'seed' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by weight)), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from seeds where site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then status = 'available' when 'on_hold' then id = any(array(select piece_id from piece_holds('seed')))
              else status = p_status and id <> all(array(select piece_id from piece_holds('seed'))) end;
  elsif p_type = 'block' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by weight)), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from blocks where site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then status = 'available' when 'on_hold' then id = any(array(select piece_id from piece_holds('block')))
              else status = p_status and id <> all(array(select piece_id from piece_holds('block'))) end;
  elsif p_type = 'chocolate' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by coalesce(current_weight, weight))), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from chocolates where site_id = any(array(select visible_site_ids())) and (p_status = 'all' or status = p_status);
  else r := '{}'::jsonb;
  end if;
  return r;
end $function$;

create or replace function public.stock_summary_core()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'seeds_by_band', coalesce((select jsonb_agg(x order by x->>'band') from (
        select jsonb_build_object('band', coalesce(sb.label, '—'), 'pcs', count(*), 'weight', round(sum(s.weight), 3),
               'min_stock', null) x
        from seeds s left join size_bands sb on sb.id = s.size_band_id
        where s.status = 'available' and s.site_id = any(array(select visible_site_ids())) group by sb.label) q), '[]'::jsonb),
    'molies_by_type', coalesce((select jsonb_agg(x order by x->>'type') from (
        select jsonb_build_object('type', coalesce(t.code, '—'), 'available', count(*) filter (where m.status = 'available'),
               'in_use', count(*) filter (where m.status = 'in_use'), 'scrapped', count(*) filter (where m.status = 'scrapped')) x
        from molies m left join moly_types t on t.id = m.moly_type_id where m.site_id = any(array(select visible_site_ids())) group by t.code) q), '[]'::jsonb),
    'totals', jsonb_build_object(
      'seeds', (select jsonb_object_agg(status, n) from (select case when status <> 'available' and id = any(array(select piece_id from piece_holds('seed'))) then 'on_hold' else status end status, count(*) n from seeds where site_id = any(array(select visible_site_ids())) group by 1) a),
      'blocks', (select jsonb_object_agg(status, n) from (select case when status <> 'available' and id = any(array(select piece_id from piece_holds('block'))) then 'on_hold' else status end status, count(*) n from blocks where site_id = any(array(select visible_site_ids())) group by 1) a),
      'chocolates', (select jsonb_object_agg(status, n) from (select status, count(*) n from chocolates where site_id = any(array(select visible_site_ids())) group by status) a),
      'molies', (select jsonb_object_agg(status, n) from (select status, count(*) n from molies where site_id = any(array(select visible_site_ids())) group by status) a)))
$function$;

-- the piece page: hold status and reason
create or replace function public.piece_history(p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; h jsonb;
begin if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  r := piece_history_v2(p_query);
  if r->>'type' in ('seed', 'block') and nullif(r #>> '{piece,id}', '') is not null then h := piece_hold(r->>'type', (r #>> '{piece,id}')::uuid); end if;
  return case when h is null then r else r || jsonb_build_object('hold', h) end;
end $function$;

-- ── layouts: count, one piece per place, valid numbers; no holder circle ──
create or replace function public.layout_check(p_cells jsonb, p_holder numeric)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare c record;
begin
  for c in select (v->>'row')::int r, (v->>'col')::int k, (v->>'x')::numeric x, (v->>'y')::numeric y, count(*) over (partition by v->>'row', v->>'col') same from jsonb_array_elements(p_cells) v loop
    if c.r is null or c.k is null or c.r not between 1 and 60 or c.k not between 1 and 60 then raise exception 'CELL_OUTSIDE_GRID (row %, place %)', c.r, c.k; end if;
    if c.same > 1 then raise exception 'SPOT_TAKEN (row %, place %)', c.r, c.k; end if;
    if c.x is null or c.y is null then raise exception 'CELL_PLACE_MISSING (row %, place %)', c.r, c.k; end if;   -- 0165: no holder-circle rule
  end loop;
end $function$;

create or replace function public.floor_batch_load_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare st machine_state; m machines; bid uuid := (p->>'batch_id')::uuid; c jsonb; n int; i int := 0;
        ss int := round((p->>'seed_size')::numeric)::int; placed boolean := coalesce(jsonb_typeof(p #> '{cells,0,x}') = 'number', false);   /* layout_check */ hs int := (p->>'holder_size')::int; g int;
        sd seeds; bl blocks; tw numeric := 0; bno text; mid uuid; v_site uuid; on_machine boolean := nullif(p->>'machine_id', '') is not null;
begin
  if exists (select 1 from batches where id = bid) then
    return (select jsonb_build_object('batch_id', id, 'batch_no', batch_no) from batches where id = bid);
  end if;
  if on_machine then   -- old app: loaded straight onto a cleaned machine
    st := floor_machine((p->>'machine_id')::uuid);
    select * into m from machines where id = st.machine_id; v_site := m.site_id;
    if st.state <> 'available' then raise exception 'LOAD_NEEDS_AVAILABLE (machine is %; finish the cleaning checklist first)', st.state; end if;
    if st.batch_id is not null and exists (select 1 from batches where id = st.batch_id and status in ('loaded','growing')) then
      raise exception 'MACHINE_ALREADY_HAS_A_BATCH';
    end if;
  else
    v_site := (current_device()).site_id;
    if v_site is null or v_site <> all(array(select visible_site_ids())) then raise exception 'NO_SITE_FOR_THIS_DEVICE'; end if;
  end if;
  if ss is null or hs is null or ss < 1 or hs > 200 or ss >= hs then raise exception 'SEED_SIZE_MUST_BE_LESS_THAN_HOLDER_SIZE (1-200)'; end if;
  n := jsonb_array_length(coalesce(p->'cells', '[]'::jsonb));
  if n = 0 then raise exception 'BATCH_HAS_NO_PIECES'; end if;
  g := hs / ss;

  bno := 'P' || next_number('batch_no');   -- simple batch number (owner 05-12-2026): no machine prefix, a batch moves between machines
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, deposition_area_pct, layout_diagonal_mm,
                      no_of_moly, moly_stacking_text, seed_size, holder_size, notes, loaded_at)
  values (bid, bno, m.id, v_site, nullif(p->>'recipe_id','')::uuid, 'batch', jnum(p,'deposition_area_pct'), jnum(p,'layout_diagonal_mm'),
          jsonb_array_length(coalesce(p->'moly_ids','[]'::jsonb)), nullif(p->>'moly_stacking_text',''), ss, hs, nullif(p->>'notes',''), p_at);

  if placed then perform layout_check(p->'cells', hs); update batches set layout = p->'layout' where id = bid; end if;
  for i in 1..n loop
    if not exists (select 1 from jsonb_array_elements(p->'cells') where (value->>'cell_no')::int = i) then raise exception 'CELLS_MUST_BE_NUMBERED_1_TO_N_WITHOUT_GAPS (expected %)', i; end if; end loop;
  i := 0;
  -- 0153: row order decides the number, whatever the phone sent: left → right, top → bottom
  for c in select value from jsonb_array_elements(p->'cells') order by (value->>'row')::int, (value->>'col')::int loop
    i := i + 1;
    if placed then null;
    elsif (c->>'row')::int not between 1 and g or (c->>'col')::int not between 1 and g then raise exception 'CELL_OUTSIDE_GRID (cell %)', i; end if;
    if c->>'piece_type' = 'seed' then
      select * into sd from seeds where id = (c->>'piece_id')::uuid for update;
      if sd.id is null then raise exception 'UNKNOWN_SEED (cell %)', i; end if;
      if sd.site_id <> v_site then raise exception 'SEED_ON_OTHER_SITE %', sd.seed_no; end if;
      if sd.status <> 'available' then raise exception 'SEED_NOT_AVAILABLE % (is %)', sd.seed_no, sd.status; end if;
      -- size and ct as in stock (owner 16-12-2026: only purchase, cycle end, laser and polish change them); start_* from the phone is ignored
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, x_mm, y_mm)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, jnum(c, 'x'), jnum(c, 'y'));
      update seeds set status = 'in_batch' where id = sd.id;
      tw := tw + coalesce(sd.weight, 0);
    else
      select * into bl from blocks where id = (c->>'piece_id')::uuid for update;
      if bl.id is null then raise exception 'UNKNOWN_BLOCK (cell %)', i; end if;
      if bl.site_id <> v_site then raise exception 'BLOCK_ON_OTHER_SITE %', bl.block_no; end if;
      if bl.status <> 'available' then raise exception 'BLOCK_NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height, x_mm, y_mm)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, jnum(c, 'x'), jnum(c, 'y'));
      update blocks set status = 'in_batch' where id = bl.id;
      tw := tw + coalesce(bl.weight, piece_share_weight(bl.id, bid), 0);   -- 0157: never 0 ct for pieces weighed together
    end if;
  end loop;

  i := 0;
  for mid in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'moly_ids','[]'::jsonb)) loop
    i := i + 1;
    if not exists (select 1 from molies where id = mid and site_id = v_site and moly_is_free(id)) then raise exception 'MOLY_NOT_AVAILABLE'; end if;
    insert into batch_molies(batch_id, moly_id, position) values (bid, mid, i);
    update molies set status = 'in_use' where id = mid;
  end loop;

  -- 0160: a typed total always counts (0157: only when some piece had no ct); the pieces keep their own ct
  if jnum(p, 'total_weight') > 0 then tw := jnum(p, 'total_weight'); end if;
  update batches set total_pieces = n, total_weight = tw where id = bid;
  if on_machine then perform floor_set_state(m.id, 'loaded', p_at, bid, null, st.checklist_run_id); end if;
  return jsonb_build_object('batch_id', bid, 'batch_no', bno);
end $function$;

-- ── start: a real moly, always ──
create or replace function public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bid uuid; cid text := coalesce(p->>'cycle_id', ''); ph jsonb; r jsonb; c cycles; b batches; dup batches; mc text;
        fresh boolean; mids uuid[]; moid uuid; i int; hs int; signer people;
begin
  bid := coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid));
  fresh := not exists (select 1 from cycles where id = nullif(cid, '')::uuid);   -- a retry of a saved start changes nothing
  select * into b from batches where id = bid;
  if fresh and b.id is not null then
    perform batch_return_guard(b.id);   -- 0157
    -- 0146: cycle 1 cannot take another live batch's machine + run name; cycle 2+ of the same batch is never checked
    if not exists (select 1 from cycles x where x.batch_id = b.id and x.deleted_at is null) and nullif(trim(coalesce(p->>'run_no', '')), '') is not null then
      dup := run_name_taken(p->>'run_no', nullif(p->>'machine_id', '')::uuid, b.site_id, b.id);
      if dup.id is not null then
        select code into mc from machines where id = dup.ident_machine_id;
        raise exception 'RUN_NAME_TAKEN (% % is already batch %: open it to continue)', mc, dup.ident_run, coalesce(dup.batch_no, dup.id::text);
      end if;
    end if;
    -- 0146: molies confirmed at Start cycle (bottom → top, the last one is the top moly)
    if p ? 'moly_ids' and jsonb_typeof(p->'moly_ids') = 'array' then
      mids := array(select (value #>> '{}')::uuid from jsonb_array_elements(p->'moly_ids') with ordinality e(value, k) order by k);
      if mids is distinct from array(select moly_id from batch_molies where batch_id = b.id order by position) then
        foreach moid in array mids loop
          if not exists (select 1 from molies where id = moid and site_id = b.site_id and moly_is_free(id, b.id)) then
            raise exception 'MOLY_NOT_AVAILABLE (%)', coalesce((select moly_no from molies where id = moid), moid::text);
          end if;
        end loop;
        update molies set status = 'available'
         where id in (select moly_id from batch_molies where batch_id = b.id) and id <> all(mids) and status = 'in_use'
           and not exists (select 1 from batch_molies x join batches y on y.id = x.batch_id
                            where x.moly_id = molies.id and x.batch_id <> b.id and y.deleted_at is null and y.status in ('loaded', 'growing'));
        delete from batch_molies where batch_id = b.id;
        i := 0;
        foreach moid in array mids loop
          i := i + 1; insert into batch_molies(batch_id, moly_id, position) values (b.id, moid, i);
        end loop;
        update molies set status = 'in_use' where id = any(mids);
        update batches set no_of_moly = coalesce(array_length(mids, 1), 0) where id = b.id;
      end if;
    end if;
    -- 0165: never without a moly (typed stacking is a note, it does not count)
    if not exists (select 1 from batch_molies bm join molies mo on mo.id = bm.moly_id where bm.batch_id = b.id and mo.deleted_at is null) then
      raise exception 'MOLY_REQUIRED (pick the top moly before starting the cycle)'; end if;
    if nullif(trim(coalesce(p->>'moly_stacking_text', '')), '') is not null then
      update batches set moly_stacking_text = trim(p->>'moly_stacking_text') where id = b.id;
    end if;
    -- holder Ø = the top moly's Ø (0165: always; it was silently skipped when a piece crossed the circle on paper)
    hs := nullif(p->>'holder_size', '')::numeric::int;
    if hs is not null and hs is distinct from b.holder_size and hs > coalesce(b.seed_size, 0) and hs <= 200 then update batches set holder_size = hs where id = b.id; end if;
  end if;
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then
    if bid is not null and not exists (select 1 from cycles where batch_id = bid) then
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  r := floor_cycle_start_main(p, p_at);
  select * into c from cycles where id = nullif(cid, '')::uuid;
  -- 0146: the operator who signed with their PIN on a shared phone is the starter (never the read-only owner)
  if fresh and c.id is not null then
    select * into signer from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active and pe.deleted_at is null
       and coalesce(pe.is_owner, false) = false;
    if signer.id is not null then update cycles set started_by = signer.id, started_by_name = signer.name where id = c.id; end if;
  end if;
  if c.id is not null and c.batch_id is not null
     and not exists (select 1 from cycles x where x.batch_id = c.batch_id and x.deleted_at is null and x.id <> c.id and x.cycle_no < c.cycle_no) then
    select * into b from batches where id = c.batch_id;
    if b.ident_run is null and nullif(trim(c.run_no), '') is not null then
      update batches set (ident_machine_id, ident_run) = (select ri.machine_id, ri.run from run_ident(c.run_no, c.machine_id, b.site_id) ri) where id = b.id;
    elsif b.ident_run is not null and nullif(trim(c.run_no), '') is null then
      update cycles set run_no = case when b.ident_machine_id = c.machine_id then b.ident_run
                                      else (select code from machines where id = b.ident_machine_id) || '/' || b.ident_run end where id = c.id;
    end if;
  end if;
  return r;
end $function$;

-- the phone's moly picker: also the ones only marked in use
create or replace function public.floor_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_signed', (select coalesce(jsonb_agg(jsonb_build_object('step_no', rs.step_no, 'at', rs.done_at, 'by', pe.name) order by rs.done_at desc), '[]'::jsonb)
                             from checklist_run_steps rs left join people pe on pe.id = rs.done_by where rs.run_id = s.checklist_run_id and rs.deleted_at is null),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', floor_batch_json(s.batch_id), 'prep', case when s.cycle_id is null then jsonb_build_object('stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'batch_id', cs.batch_id, 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs  where cs.machine_id = m.id and cs.cycle_id is null and cs.deleted_at is null and cs.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity')),'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t  where t.machine_id = m.id and t.cycle_id is null and t.deleted_at is null and t.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity'))) end,
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'start_at', c.start_at, 'input_type', c.input_type, 'shutdown_at', c.shutdown_at, 'shutdown_reason_id', c.shutdown_reason_id, 'shutdown_note', c.shutdown_note, 'deposition_hours', cycle_deposition_hours(c.id), 'segments', (select coalesce(jsonb_agg(jsonb_build_object('seq', sg.seq, 'start_at', sg.start_at, 'end_at', sg.end_at, 'end_reason', sg.end_reason, 'note', sg.note) order by sg.seq), '[]'::jsonb) from cycle_segments sg where sg.cycle_id = c.id), 'stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs where cs.cycle_id = c.id and cs.deleted_at is null), 'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t where t.cycle_id = c.id and t.deleted_at is null), 'latest_defect', (select jsonb_build_object('at', dr.at, 'defects', dr.defects, 'events', dr.events, 'note', dr.note) from defect_reports dr where dr.cycle_id = c.id order by dr.at desc limit 1),
                     -- up to 8 different remarks that name a defect, serious words first, so a newer "ok" reading never hides an older crack
                     'defect_remarks', (select coalesce(jsonb_agg(jsonb_build_object('at', q.at, 'remark', q.remark) order by q.at desc), '[]'::jsonb) from (
                        select max(rr.taken_at) at, trim(rr.remark) remark from readings rr
                         where rr.machine_id = m.id and rr.taken_at >= c.start_at and rr.deleted_at is null and coalesce(rr.cycle_id, c.id) = c.id
                           and rr.remark ~* 'crack|break|broken|mov|heat|hot|arc|trip|dot|grit|inclusion|cloud|poly|rim|dull|red|brown|black|flicker|unstable'
                         group by trim(rr.remark) order by (trim(rr.remark) ~* 'crack|break|broken|mov|heat|hot|arc|trip') desc, max(rr.taken_at) desc limit 8) q),
                     -- every defect report of this cycle by piece (cell id), and what was marked "not there" (0153)
                     'defect_log', (select coalesce(jsonb_agg(jsonb_build_object('id', dr.id, 'at', dr.at, 'by', pe.name, 'defects', dr.defects, 'cells', dr.defect_cell_ids, 'note', dr.note) order by dr.at), '[]'::jsonb)
                                      from defect_reports dr left join people pe on pe.id = dr.person_id where dr.cycle_id = c.id and dr.deleted_at is null and (dr.defects <> '{}'::jsonb or dr.defect_cell_ids <> '{}'::jsonb)),
                     'defect_clears', (select coalesce(jsonb_agg(jsonb_build_object('cell_id', dc.cell_id, 'defect', dc.defect, 'at', dc.at, 'by', pe.name, 'note', dc.note) order by dc.at), '[]'::jsonb)
                                         from defect_clears dc left join people pe on pe.id = dc.person_id where dc.cycle_id = c.id and dc.deleted_at is null),
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', coalesce(c.weight_entering, case when c.input_type = 'batch' then /* rule of batch_weight_now() */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = c.batch_id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = c.batch_id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               /* 0160 */ (select nullif(greatest(b0.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b0.id and held_at_cycle is not null), 0), 0), 0)
                  from batches b0 where b0.id = c.batch_id and not exists (select 1 from cycles x where x.batch_id = b0.id and x.status = 'completed' and x.deleted_at is null)),
               (select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end))
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', run_seq_max(m.id),
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    -- batches not growing right now: new ones (never started) and ones waiting for their next cycle
    'batches', coalesce((select jsonb_agg(floor_batch_json(b.id) || jsonb_build_object('final', b.status = 'completed', 'held_by', (select mm.code from machine_state ms join machines mm on mm.id = ms.machine_id where ms.batch_id = b.id limit 1))
                  order by b.loaded_at desc)
                from batches b where (b.status in ('loaded','growing') or (b.status = 'completed' and (exists (select 1 from cycles fc join chocolates fch on fch.id = fc.output_chocolate_id where fc.batch_id = b.id and fc.status = 'completed' and fc.deleted_at is null and fch.status in ('available', 'at_laser') and fc.cycle_no = (select max(fc2.cycle_no) from cycles fc2 where fc2.batch_id = b.id and fc2.status = 'completed' and fc2.deleted_at is null)) or exists (select 1 from laser_jobs lj where lj.batch_id = b.id and lj.status = 'issued' and lj.deleted_at is null) or exists (select 1 from polish_jobs pj where pj.batch_id = b.id and pj.status = 'issued' and pj.deleted_at is null)))) and b.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  -- hide old IMPORTED (Kodllin) batches never closed: app batches always show, however long they wait between cycles (PE17 waited 32 and 44 days)
                  and (b.kodllin_id is null or b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  -- a chocolate cut into blocks (used up) ends the batch; a chocolate SEPARATED into its pieces (output = pieces) does not
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))), '[]'::jsonb),
    'final_requests', final_requests(),
    'recipes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from recipes where deleted_at is null), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code,
                  'uses', (select count(*) from cycles c where c.end_reason_id = r.id and c.end_at > now() - interval '60 days')) order by r.name)
                from closure_reasons r where r.active), '[]'::jsonb),
    'checklist_steps', coalesce((select jsonb_agg(jsonb_build_object('step_no', cs.step_no, 'title', cs.title) order by cs.step_no)
                from checklist_steps cs join checklist_templates t on t.id = cs.template_id
                where t.name = 'Machine Cleaning' and t.active and (t.site_id = (current_device()).site_id or t.site_id is null)), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb),
    'molies', coalesce((select jsonb_agg(jsonb_build_object('id', mo.id, 'moly_no', mo.moly_no, 'kind', t.kind, 'diameter', t.diameter,
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code, 'was_used', case when mo.status = 'in_use' then true end) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.site_id = any(array(select visible_site_ids())) and moly_is_free(mo.id)), '[]'::jsonb)
  )
$function$;

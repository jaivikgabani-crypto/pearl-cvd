-- 0172 · Stock control tower, moly register and the Admin correction toolkit (owner 24-12-2026)
-- 1. stock_tower(): one answer for the strip on /stock (OK box, machines, hold, laser and polish, final) and the one-tap views; stock_search_f understands f.view.
-- 2. cycle_molies: which molies a cycle really used, from now on; moly_register(): every moly with its cycles, hours, where it is, and the ones only marked in use.
-- 3. admin.fix: an Admin (never the owner) puts a mistake right with their PIN and a reason. What was there before and after is kept for good in admin_overrides.
-- Additive: old phones keep working.

alter table public.admin_overrides add column if not exists entity_type text, add column if not exists entity_id uuid, add column if not exists entity_no text, add column if not exists pcs int;
alter table public.admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table public.admin_overrides add constraint admin_overrides_kind_check check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced', 'handover_receipt', 'result_edit', 'final_approval', 'laser_entry', 'polish_entry', 'fix_pieces', 'fix_moly', 'fix_batch_name', 'fix_batch_moly', 'fix_cycle_no', 'cancel_start', 'cancel_batch', 'cancel_laser', 'cancel_polish'));

create table if not exists public.cycle_molies (cycle_id uuid not null references public.cycles(id), moly_id uuid not null references public.molies(id), position int not null default 0, primary key (cycle_id, moly_id));
create index if not exists cycle_molies_moly on public.cycle_molies(moly_id);
alter table public.cycle_molies enable row level security;
drop policy if exists cycle_molies_read on public.cycle_molies;
create policy cycle_molies_read on public.cycle_molies for select to authenticated using (cycle_id in (select id from public.cycles where site_id in (select visible_site_ids())));
revoke all on public.cycle_molies from anon, authenticated; grant select on public.cycle_molies to authenticated;
-- what is known today: the molies on the batches' own (not imported) cycles
insert into public.cycle_molies(cycle_id, moly_id, position) select c.id, bm.moly_id, bm.position from public.batch_molies bm join public.cycles c on c.batch_id = bm.batch_id and c.deleted_at is null and c.kodllin_id is null and c.status <> 'cancelled' on conflict do nothing;

-- pieces whose status says they are somewhere, but nothing holds them there (a batch cancelled by hand, a finished batch, a job that is closed)
create or replace function public.stuck_pieces(p_type text) returns table(piece_id uuid, why text) language sql stable security definer set search_path to 'public' as $function$
  with x as (select id, status from seeds where p_type = 'seed' and deleted_at is null and status in ('in_batch', 'at_laser', 'at_polish', 'issued') and site_id = any(array(select visible_site_ids()))
             union all select id, status from blocks where p_type = 'block' and deleted_at is null and status in ('in_batch', 'at_laser', 'at_polish', 'issued') and site_id = any(array(select visible_site_ids()))),
  cell as (select coalesce(bc.seed_id, bc.block_id) id, b.status, b.deleted_at, b.id batch_id, bc.held_at_cycle, bc.released_at from batch_cells bc join batches b on b.id = bc.batch_id where bc.deleted_at is null),
  -- in a batch that waits or grows, on hold, or still joined in a final chocolate nobody has separated yet
  inb as (select id from cell where released_at is null and deleted_at is null and (status in ('loaded', 'growing') or held_at_cycle is not null)
          union select c.id from cell c join chocolates ch on ch.batch_id = c.batch_id and ch.status in ('available', 'at_laser', 'in_machine') and ch.deleted_at is null where c.status = 'completed' and c.released_at is null and c.deleted_at is null),
  las as (select i.piece_id id from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.status = 'pending' and i.deleted_at is null and j.status in ('issued', 'partly_received') and j.deleted_at is null),
  pol as (select p.piece_id id from polish_job_pieces p join polish_jobs j on j.id = p.job_id where j.deleted_at is null and (j.status = 'issued' or j.acid_status = 'pending')),
  hand as (select (e->>'id')::uuid id from handovers h, jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e where h.status in ('pending_receipt', 'rejected') and h.deleted_at is null),
  iss as (select op.piece_id id from owner_issue_pieces op join owner_issues o on o.id = op.issue_id where o.status = 'issued' and o.deleted_at is null)
  select x.id, case x.status when 'in_batch' then case when exists (select 1 from cell where cell.id = x.id and cell.status = 'completed' and cell.deleted_at is null) then 'its batch is finished' else 'its batch was cancelled' end
      when 'at_laser' then 'no open laser job has it' when 'at_polish' then 'no open polish job has it' else 'no open issue has it' end
    from x where x.id <> all(array(select id from hand)) and case x.status when 'in_batch' then x.id <> all(array(select id from inb)) when 'at_laser' then x.id <> all(array(select id from las))
      when 'at_polish' then x.id <> all(array(select id from pol)) else x.id <> all(array(select id from iss)) end $function$;
revoke all on function public.stuck_pieces(text) from public, anon, authenticated;

-- the one-tap views of /stock. away = at laser or polish; polish7 = back from polish in the last 7 days; old60 = in stock and untouched for 60 days; held14 = on hold for 14 days; nospec = no weight or height
create or replace function public.stock_view(p_type text, p_view text) returns setof uuid language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
begin
  if p_view = 'stuck' then return query select piece_id from stuck_pieces(p_type);
  elsif p_view = 'away' then return query select id from seeds where p_type = 'seed' and status in ('at_laser', 'at_polish') and deleted_at is null union all select id from blocks where p_type = 'block' and status in ('at_laser', 'at_polish') and deleted_at is null
    union all select id from chocolates where p_type = 'chocolate' and status = 'at_laser' and deleted_at is null;
  elsif p_view = 'polish7' then return query select distinct p.piece_id from polish_job_pieces p join polish_jobs j on j.id = p.job_id where p.piece_type = p_type and not coalesce(p.held, false) and j.status = 'received' and j.deleted_at is null and j.received_at > now() - interval '7 days'
      and (exists (select 1 from seeds s where s.id = p.piece_id and s.status = 'available') or exists (select 1 from blocks b where b.id = p.piece_id and b.status = 'available'));
  elsif p_view = 'old60' then return query select x.id from (select id, created_at from seeds where p_type = 'seed' and status = 'available' and deleted_at is null union all select id, created_at from blocks where p_type = 'block' and status = 'available' and deleted_at is null
      union all select id, created_at from chocolates where p_type = 'chocolate' and status = 'available' and deleted_at is null) x where x.created_at < now() - interval '60 days' and not exists (select 1 from piece_events e where e.piece_id = x.id and e.at > now() - interval '60 days');
  elsif p_view = 'held14' then return query select h.piece_id from piece_holds(p_type) h join batch_cells bc on bc.id = h.cell_id
     where coalesce((select max(e.at) from piece_events e where e.piece_id = h.piece_id and e.batch_id = h.batch_id and e.event_type = 'held'), bc.updated_at) < now() - interval '14 days';
  elsif p_view = 'nospec' then return query select id from seeds where p_type = 'seed' and status in ('available', 'finished') and deleted_at is null and (coalesce(weight, 0) <= 0 or coalesce(height, 0) <= 0)
    union all select id from blocks where p_type = 'block' and status in ('available', 'finished') and deleted_at is null and (coalesce(weight, 0) <= 0 or coalesce(height, 0) <= 0)
    union all select id from chocolates where p_type = 'chocolate' and status = 'available' and deleted_at is null and (coalesce(current_weight, weight, 0) <= 0 or coalesce(height, 0) <= 0);
  end if;
end $function$;
revoke all on function public.stock_view(text, text) from public, anon, authenticated;

create or replace function public.stock_tower() returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
declare v uuid[] := array(select visible_site_ids()); r jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  with held as (select 'seed' t, piece_id from piece_holds('seed') union all select 'block', piece_id from piece_holds('block')),
  p as (select 'seed' t, id, status, weight ct from seeds where site_id = any(v) union all select 'block', id, status, weight from blocks where site_id = any(v)
        union all select 'chocolate', id, status, coalesce(current_weight, weight) from chocolates where site_id = any(v)),
  k as (select p.t, p.ct, case when p.status = 'available' then 'ok' when p.t <> 'chocolate' and exists (select 1 from held h where h.piece_id = p.id) then 'hold' when p.status in ('in_batch', 'in_machine') then 'machines'
          when p.status in ('at_laser', 'at_polish') then 'away' when p.status in ('finished', 'completed') then 'final' end tile, p.status from p),
  a as (select tile, t, count(*) n, round(coalesce(sum(ct), 0), 2) ct from k where tile is not null group by 1, 2),
  vw as (select w.view, y.t, count(*) n from (values ('polish7'), ('old60'), ('held14'), ('nospec'), ('stuck')) w(view) cross join (values ('seed'), ('block'), ('chocolate')) y(t) cross join lateral stock_view(y.t, w.view) s(id) join p on p.id = s.id and p.t = y.t group by 1, 2)
  select jsonb_build_object('tiles', (select jsonb_object_agg(tile, o) from (select tile, jsonb_object_agg(t, jsonb_build_object('n', n, 'ct', ct)) o from a group by tile) z),
    'views', coalesce((select jsonb_object_agg(view, o) from (select view, jsonb_object_agg(t, n) o from vw group by view) z), '{}'::jsonb),
    'laser', (select count(*) from k where status = 'at_laser'), 'polish', (select count(*) from k where status = 'at_polish'),
    'running', (select count(distinct machine_id) from cycles where status = 'running' and end_at is null and shutdown_at is null and deleted_at is null and site_id = any(v)),
    'machines', (select count(*) from machines where site_id = any(v) and deleted_at is null and code like 'PE%'), 'at', now()) into r;
  return r;
end $function$;
revoke all on function public.stock_tower() from public, anon; grant execute on function public.stock_tower() to authenticated;

-- /stock: f.view narrows the list to one of the views (0172)
create or replace function public.stock_search_f_core(p_type text, p_q text, p_status text, p_band uuid, p_f jsonb, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET jit TO 'off'
AS $function$
  select case p_type
    when 'seed' then (select jsonb_build_object('total', (select count(*) from seeds s where s.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then s.status = 'available' when 'on_hold' then s.id = any(array(select piece_id from piece_holds('seed')))
                          else s.status = p_status and s.id <> all(array(select piece_id from piece_holds('seed'))) end
                        and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_id_ok(s.id, p_f) and (p_f->>'view' is null or s.id = any(array(select stock_view('seed', p_f->>'view')))) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', s.id, 'where', case when s.status <> 'available' then piece_where('seed', s.id, s.status) end, 'no', s.seed_no, 'barcode', s.barcode, 'status', s.status, 'weight', s.weight, 'length', s.length, 'width', s.width,
                 'height', s.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'lot', s.lot_no, 'grade', s.grade, 'since', s.created_at, 'party', (select pa.name from purchases pu join parties pa on pa.id = pu.party_id where pu.id = s.purchase_id),
                 'bought', (select pu.purchase_date from purchases pu where pu.id = s.purchase_id), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'seed' and pe.piece_id = s.id order by pe.at desc limit 1)) r
          from seeds s left join size_bands sb on sb.id = s.size_band_id left join colors co on co.id = s.color_id left join stress_types st on st.id = s.stress_id
          where s.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then s.status = 'available' when 'on_hold' then s.id = any(array(select piece_id from piece_holds('seed')))
                          else s.status = p_status and s.id <> all(array(select piece_id from piece_holds('seed'))) end
            and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_id_ok(s.id, p_f) and (p_f->>'view' is null or s.id = any(array(select stock_view('seed', p_f->>'view')))) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)
          order by s.created_at desc, s.seed_no desc limit p_limit offset p_offset) x)
    when 'block' then (select jsonb_build_object('total', (select count(*) from blocks b where b.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then b.status = 'available' when 'on_hold' then b.id = any(array(select piece_id from piece_holds('block')))
                          else b.status = p_status and b.id <> all(array(select piece_id from piece_holds('block'))) end
                        and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_id_ok(b.id, p_f) and (p_f->>'view' is null or b.id = any(array(select stock_view('block', p_f->>'view')))) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', b.id, 'where', case when b.status <> 'available' then piece_where('block', b.id, b.status) end, 'no', b.block_no, 'barcode', b.barcode, 'status', b.status, 'weight', b.weight, 'length', b.length, 'width', b.width,
                 'height', b.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'grow_count', b.grow_count, 'seed_separated', b.seed_separated, 'grade', b.grade, 'since', b.created_at,
                 'from_seed', (select coalesce(sd.short_code, sd.seed_no) from seeds sd where sd.id = b.seed_id),
                 'grown', (select count(*) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id and pe.event_type = 'grown'), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id order by pe.at desc limit 1)) r
          from blocks b left join size_bands sb on sb.id = b.size_band_id left join colors co on co.id = b.color_id left join stress_types st on st.id = b.stress_id
          where b.site_id = any(array(select visible_site_ids())) and case p_status when 'all' then true when 'available' then b.status = 'available' when 'on_hold' then b.id = any(array(select piece_id from piece_holds('block')))
                          else b.status = p_status and b.id <> all(array(select piece_id from piece_holds('block'))) end
            and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_id_ok(b.id, p_f) and (p_f->>'view' is null or b.id = any(array(select stock_view('block', p_f->>'view')))) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)
          order by b.created_at desc, b.block_no desc limit p_limit offset p_offset) x)
    when 'chocolate' then (select jsonb_build_object('total', (select count(*) from chocolates c where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
                        and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_id_ok(c.id, p_f) and (p_f->>'view' is null or c.id = any(array(select stock_view('chocolate', p_f->>'view')))) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', c.id, 'where', case when c.status <> 'available' then piece_where('chocolate', c.id, c.status) end, 'no', c.chocolate_no, 'barcode', c.barcode, 'status', c.status, 'weight', coalesce(c.current_weight, c.weight),
                 'length', c.length, 'width', c.width, 'height', c.height, 'batch', bt.batch_no, 'pieces', c.total_pieces, 'first_weight', c.weight, 'since', c.created_at, 'color', co.code, 'stress', st.code, 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'chocolate' and pe.piece_id = c.id order by pe.at desc limit 1)) r
          from chocolates c left join batches bt on bt.id = c.batch_id left join colors co on co.id = c.color_id left join stress_types st on st.id = c.stress_id
          where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
            and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_id_ok(c.id, p_f) and (p_f->>'view' is null or c.id = any(array(select stock_view('chocolate', p_f->>'view')))) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)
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
;

-- every moly: size, state, where it is, the cycles and hours it has carried in this app. free = marked in use although no live batch has it (Kodllin import): it can be given back
create or replace function public.moly_register() returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'moly_no', m.moly_no, 'kind', t.kind, 'diameter', t.diameter, 'thickness', t.thickness, 'button', t.button_details, 'code', t.code, 'status', m.status, 'why', m.scrap_reason,
      'free', m.status = 'in_use' and b.id is null, 'batch_id', b.id, 'batch_no', b.batch_no, 'machine', b.machine, 'run', b.run, 'growing', b.growing,
      'cycles', coalesce(u.n, 0), 'hours', u.h, 'last_at', u.last_at, 'last_machine', u.mc) order by t.diameter desc nulls last, m.moly_no)
    from molies m left join moly_types t on t.id = m.moly_type_id
    left join lateral (select y.id, y.batch_no, coalesce(im.code, mm.code) machine, y.ident_run run, exists (select 1 from cycles c where c.batch_id = y.id and c.status = 'running' and c.end_at is null and c.deleted_at is null) growing
                         from batch_molies x join batches y on y.id = x.batch_id left join machines im on im.id = y.ident_machine_id left join machines mm on mm.id = y.machine_id
                        where x.moly_id = m.id and y.deleted_at is null and y.status in ('loaded', 'growing') order by y.loaded_at desc limit 1) b on true
    left join lateral (select count(*) n, round(sum(c.run_hours), 0) h, max(coalesce(c.end_at, c.start_at)) last_at, (array_agg(mc.code order by c.start_at desc))[1] mc
                         from cycle_molies cm join cycles c on c.id = cm.cycle_id and c.deleted_at is null and c.status <> 'cancelled' left join machines mc on mc.id = c.machine_id where cm.moly_id = m.id) u on true
   where m.deleted_at is null and m.site_id = any(array(select visible_site_ids()))), '[]'::jsonb);
end $function$;
revoke all on function public.moly_register() from public, anon; grant execute on function public.moly_register() to authenticated;

-- one line in the log that cannot be changed
create or replace function public.admin_log(p_id uuid, p_kind text, p_site uuid, p_reason text, p_at timestamptz, p_old jsonb, p_new jsonb, p_type text, p_entity uuid, p_no text, p_pcs int default null, p_machine uuid default null, p_cycle uuid default null, p_field text default null)
returns void language sql security definer set search_path to 'public' as $function$
  insert into admin_overrides(id, site_id, kind, machine_id, cycle_id, field, old_value, new_value, reason, at, person_id, device_id, entity_type, entity_id, entity_no, pcs)
  values (p_id, p_site, p_kind, p_machine, p_cycle, p_field, p_old, p_new, p_reason, p_at, current_person_id(), (current_device()).id, p_type, p_entity, p_no, p_pcs) $function$;
revoke all on function public.admin_log(uuid, text, uuid, text, timestamptz, jsonb, jsonb, text, uuid, text, int, uuid, uuid, text) from public, anon, authenticated;

-- what really holds a piece, in words, or null
create or replace function public.piece_busy(p_type text, p_id uuid) returns text language plpgsql stable security definer set search_path to 'public' as $function$
declare w text;
begin
  select 'at the laser on ' || j.job_no || ': receive or cancel that job' into w from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.piece_id = p_id and i.status = 'pending' and i.deleted_at is null and j.status in ('issued', 'partly_received') and j.deleted_at is null limit 1; if w is not null then return w; end if;
  select 'at polish on ' || coalesce(j.job_no, 'an open job') || ': receive or cancel that job' into w from polish_job_pieces p join polish_jobs j on j.id = p.job_id where p.piece_id = p_id and (j.status = 'issued' or j.acid_status = 'pending') and j.deleted_at is null limit 1; if w is not null then return w; end if;
  select 'issued on ' || o.issue_no || ': cancel that issue' into w from owner_issue_pieces op join owner_issues o on o.id = op.issue_id where op.piece_id = p_id and o.status = 'issued' and o.deleted_at is null limit 1; if w is not null then return w; end if;
  select 'in a handover nobody has accepted yet' into w from handovers h where h.status in ('pending_receipt', 'rejected') and h.deleted_at is null and h.pieces @> jsonb_build_array(jsonb_build_object('id', p_id)) limit 1; if w is not null then return w; end if;
  if p_type = 'chocolate' then
    select 'growing in cycle ' || c.cycle_no into w from cycles c where c.input_chocolate_id = p_id and c.status = 'running' and c.deleted_at is null limit 1; return w; end if;
  select case when bc.held_at_cycle is not null then 'on hold from ' || b.batch_no || ': release it from the hold box' else 'in batch ' || b.batch_no || ': take it out there, or cancel that batch' end into w
    from batch_cells bc join batches b on b.id = bc.batch_id where coalesce(bc.seed_id, bc.block_id) = p_id and bc.released_at is null and bc.deleted_at is null and b.deleted_at is null and (b.status in ('loaded', 'growing') or bc.held_at_cycle is not null) order by bc.created_at desc limit 1;
  return w;
end $function$;
revoke all on function public.piece_busy(text, uuid) from public, anon, authenticated;

-- admin.fix {override_id, op, reason, signed_by, …}: one correction, all or nothing
create or replace function public.admin_fix(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_id uuid := coalesce(nullif(p->>'override_id', '')::uuid, gen_random_uuid()); op text := coalesce(p->>'op', ''); why text := nullif(trim(coalesce(p->>'reason', '')), ''); sites uuid[] := array(select visible_site_ids());
  s jsonb := coalesce(p->'set', '{}'::jsonb); v_type text := p->>'type'; ids uuid[]; pid uuid; j jsonb; o jsonb; nw jsonb; olds jsonb := '[]'; news jsonb := '[]'; st text; w text; n int := 0; no_ text; site uuid; h numeric; ct numeric;
  b batches; c cycles; m molies; ms machine_state; mids uuid[]; bc record; d int; f int; dup batches; mc text; v_run text; was jsonb; dia int; v_mach uuid;
begin
  if exists (select 1 from admin_overrides where id = v_id) then return jsonb_build_object('override_id', v_id, 'already', true); end if;
  if not is_plain_admin() or signer_of(p) is distinct from current_person_id() then raise exception 'ADMIN_ONLY (an Admin, not the owner, makes corrections, with their own PIN)'; end if;
  if why is null then raise exception 'REASON_REQUIRED (one line: why)'; end if;

  if op = 'pieces' then   -- status, weight, size, colour of one piece or many
    if v_type not in ('seed', 'block', 'chocolate') then raise exception 'BAD_PIECE_TYPE'; end if;
    ids := array(select distinct (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'ids', '[]'::jsonb)));
    if cardinality(ids) = 0 then raise exception 'FIX_NOTHING (pick at least one piece)'; end if; if cardinality(ids) > 500 then raise exception 'FIX_TOO_MANY (500 pieces at a time)'; end if;
    s := (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(s) where key in ('status', 'weight', 'length', 'width', 'height', 'color_id', 'stress_id') and value <> 'null'::jsonb);
    if s = '{}'::jsonb then raise exception 'FIX_NOTHING (nothing is changed yet)'; end if;
    st := s->>'status';
    if st is not null and not (st = any(case when v_type = 'chocolate' then array['available', 'consumed'] else array['available', 'finished', 'consumed', 'scrapped'] end)) then raise exception 'FIX_STATUS (a piece can be set to in stock, final, used up or scrapped)'; end if;
    if coalesce(jnum(s, 'weight'), 1) not between 0.001 and 5000 or coalesce(jnum(s, 'height'), 1) not between 0.01 and 100 or coalesce(jnum(s, 'length'), 1) not between 0.1 and 250 or coalesce(jnum(s, 'width'), 1) not between 0.1 and 250 then
      raise exception 'FIX_SIZE (check the numbers: one of them cannot be right)'; end if;
    if cardinality(ids) > 1 and s ?| array['weight', 'length', 'width'] then raise exception 'FIX_ONE_BY_ONE (weight, length and width are corrected piece by piece)'; end if;
    perform app_event(null); perform set_config('app.event_note', 'Corrected by ' || (select name from people where id = current_person_id()) || ': ' || why, true);
    foreach pid in array ids loop
      if v_type = 'seed' then select to_jsonb(x) into j from seeds x where id = pid and deleted_at is null and site_id = any(sites) for update;
      elsif v_type = 'block' then select to_jsonb(x) into j from blocks x where id = pid and deleted_at is null and site_id = any(sites) for update;
      else select to_jsonb(x) || jsonb_build_object('weight', coalesce(x.current_weight, x.weight)) into j from chocolates x where id = pid and deleted_at is null and site_id = any(sites) for update; end if;
      if j is null then raise exception 'UNKNOWN_PIECE'; end if;
      no_ := coalesce(j->>'seed_no', j->>'block_no', j->>'chocolate_no'); site := (j->>'site_id')::uuid;
      -- only what really changes
      nw := (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(s) e where case when e.key in ('weight', 'length', 'width', 'height') then jnum(s, e.key) is distinct from jnum(j, e.key) else e.value #>> '{}' is distinct from j->>e.key end);
      if nw = '{}'::jsonb then continue; end if;
      if nw ? 'status' or nw ? 'weight' then w := piece_busy(v_type, pid);
        if w is not null and (nw ? 'status' or w !~ '^(in batch|on hold)') then raise exception 'PIECE_BUSY (% is %)', no_, w; end if; end if;
      if v_type = 'seed' then
        update seeds set status = coalesce(nw->>'status', status), weight = coalesce(jnum(nw, 'weight'), weight), length = coalesce(jnum(nw, 'length'), length), width = coalesce(jnum(nw, 'width'), width), height = coalesce(jnum(nw, 'height'), height),
          color_id = coalesce((nw->>'color_id')::uuid, color_id), stress_id = coalesce((nw->>'stress_id')::uuid, stress_id), scrap_reason = case when nw->>'status' = 'scrapped' then why when nw ? 'status' then null else scrap_reason end where id = pid;
      elsif v_type = 'block' then
        update blocks set status = coalesce(nw->>'status', status), weight = coalesce(jnum(nw, 'weight'), weight), length = coalesce(jnum(nw, 'length'), length), width = coalesce(jnum(nw, 'width'), width), height = coalesce(jnum(nw, 'height'), height),
          size_band_id = case when nw ? 'height' then coalesce(band_for_height(jnum(nw, 'height')), size_band_id) else size_band_id end,
          color_id = coalesce((nw->>'color_id')::uuid, color_id), stress_id = coalesce((nw->>'stress_id')::uuid, stress_id), scrap_reason = case when nw->>'status' = 'scrapped' then why when nw ? 'status' then null else scrap_reason end where id = pid;
      else
        update chocolates set status = coalesce(nw->>'status', status), current_weight = coalesce(jnum(nw, 'weight'), current_weight), length = coalesce(jnum(nw, 'length'), length), width = coalesce(jnum(nw, 'width'), width), height = coalesce(jnum(nw, 'height'), height),
          color_id = coalesce((nw->>'color_id')::uuid, color_id), stress_id = coalesce((nw->>'stress_id')::uuid, stress_id) where id = pid;
      end if;
      -- a piece waiting in a batch that never grew: the batch was made with the wrong figures, they follow
      if v_type <> 'chocolate' and nw ?| array['weight', 'length', 'width', 'height'] then
        for bc in select x.id, x.batch_id, x.start_weight from batch_cells x join batches y on y.id = x.batch_id where coalesce(x.seed_id, x.block_id) = pid and x.released_at is null and x.held_at_cycle is null and x.deleted_at is null and y.status = 'loaded' and y.deleted_at is null
                    and not exists (select 1 from cycles cy where cy.batch_id = y.id and cy.deleted_at is null) loop
          update batch_cells set start_weight = coalesce(jnum(nw, 'weight'), start_weight), start_length = coalesce(jnum(nw, 'length'), start_length), start_width = coalesce(jnum(nw, 'width'), start_width), start_height = coalesce(jnum(nw, 'height'), start_height) where id = bc.id;
          if nw ? 'weight' then update batches set total_weight = coalesce(total_weight, 0) + jnum(nw, 'weight') - coalesce(bc.start_weight, 0) where id = bc.batch_id; end if;
        end loop;
      end if;
      o := (select jsonb_object_agg(k, coalesce(j->k, 'null'::jsonb)) from jsonb_object_keys(nw) k);
      -- colours and stress are kept by name, the log is read by people
      select coalesce(jsonb_object_agg(case e.key when 'color_id' then 'colour' when 'stress_id' then 'stress' else e.key end, case e.key when 'color_id' then to_jsonb((select code from colors where id = (e.value #>> '{}')::uuid)) when 'stress_id' then to_jsonb((select code from stress_types where id = (e.value #>> '{}')::uuid)) else e.value end), '{}'::jsonb) into o from jsonb_each(o) e;
      select jsonb_object_agg(case e.key when 'color_id' then 'colour' when 'stress_id' then 'stress' else e.key end, case e.key when 'color_id' then to_jsonb((select code from colors where id = (e.value #>> '{}')::uuid)) when 'stress_id' then to_jsonb((select code from stress_types where id = (e.value #>> '{}')::uuid)) else e.value end) into nw from jsonb_each(nw) e;
      olds := olds || jsonb_build_array(jsonb_build_object('no', no_) || o); news := news || jsonb_build_array(jsonb_build_object('no', no_) || nw); n := n + 1;
    end loop;
    perform set_config('app.event_note', '', true);
    if n = 0 then raise exception 'FIX_NOTHING (it is already so)'; end if;
    perform admin_log(v_id, 'fix_pieces', site, why, p_at, olds, news, v_type, case when n = 1 then pid end, olds->0->>'no', n);
    return jsonb_build_object('override_id', v_id, 'changed', n);

  elsif op = 'moly' then   -- give back molies that are only marked in use, or take worn ones out
    st := s->>'status'; if st not in ('available', 'scrapped') or st is null then raise exception 'FIX_STATUS (a moly can be set to free or out of use)'; end if;
    for pid in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'ids', '[]'::jsonb)) loop
      select * into m from molies where id = pid and deleted_at is null and site_id = any(sites) for update; if m.id is null then raise exception 'UNKNOWN_MOLY'; end if;
      if m.status = st then continue; end if;
      if m.status = 'in_use' and not moly_is_free(m.id, null) then raise exception 'MOLY_ON_A_BATCH (% is on a batch that waits or grows: change the molies of that batch)', m.moly_no; end if;
      update molies set status = st, scrap_reason = case when st = 'scrapped' then why end where id = m.id;
      olds := olds || jsonb_build_array(jsonb_build_object('no', m.moly_no, 'status', m.status)); news := news || jsonb_build_array(jsonb_build_object('no', m.moly_no, 'status', st)); n := n + 1; site := m.site_id; no_ := m.moly_no;
    end loop;
    if n = 0 then raise exception 'FIX_NOTHING (it is already so)'; end if;
    perform admin_log(v_id, 'fix_moly', site, why, p_at, olds, news, 'moly', case when n = 1 then pid end, no_, n);
    return jsonb_build_object('override_id', v_id, 'changed', n);
  end if;

  -- everything below is about one batch
  if op = 'cancel_start' then select * into c from cycles where id = nullif(p->>'cycle_id', '')::uuid and deleted_at is null for update; if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if; end if;
  select * into b from batches where id = coalesce(c.batch_id, nullif(p->>'batch_id', '')::uuid) and deleted_at is null and site_id = any(sites) for update; if b.id is null then raise exception 'UNKNOWN_BATCH'; end if;

  if op = 'batch_name' then   -- the machine and run it is called by; its cycles follow
    v_run := upper(regexp_replace(trim(coalesce(p->>'run', '')), '^.*/', '')); v_mach := coalesce(nullif(p->>'machine_id', '')::uuid, b.ident_machine_id);
    if v_run = '' or length(v_run) > 24 or v_mach is null then raise exception 'FIX_RUN_NAME (type the run name, e.g. DEC02-26, and pick its machine)'; end if;
    if v_run is not distinct from b.ident_run and v_mach is not distinct from b.ident_machine_id then raise exception 'FIX_NOTHING (it is already called so)'; end if;
    dup := run_name_taken(v_run, v_mach, b.site_id, b.id);
    if dup.id is not null and not exists (select 1 from batch_chain(b.id) ch where ch.id = dup.id) then raise exception 'RUN_NAME_TAKEN (% % is already batch %: open it to continue)', (select code from machines where id = dup.ident_machine_id), dup.ident_run, dup.batch_no; end if;
    was := jsonb_build_object('machine', (select code from machines where id = b.ident_machine_id), 'run', b.ident_run); mc := (select code from machines where id = v_mach);
    update cycles cy set run_no = case when cy.machine_id = v_mach then v_run else mc || '/' || v_run end where cy.batch_id = b.id and cy.deleted_at is null and cy.kodllin_id is null
      and (b.ident_run is null or cy.run_no is null or upper(regexp_replace(cy.run_no, '^.*/', '')) = upper(regexp_replace(b.ident_run, '^.*/', '')));
    update batches set ident_machine_id = v_mach, ident_run = v_run where id = b.id;
    perform admin_log(v_id, 'fix_batch_name', b.site_id, why, p_at, was, jsonb_build_object('machine', mc, 'run', v_run), 'batch', b.id, b.batch_no, null, v_mach);
    return jsonb_build_object('override_id', v_id, 'batch_id', b.id);

  elsif op = 'batch_moly' then   -- the molies that are really under it, bottom to top
    if b.status not in ('loaded', 'growing') then raise exception 'BATCH_NOT_WAITING (is %)', b.status; end if;
    mids := array(select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(p->'moly_ids', '[]'::jsonb)) with ordinality e(value, k) order by k);
    if cardinality(mids) = 0 then raise exception 'MOLY_REQUIRED (pick the top moly)'; end if;
    if mids = array(select moly_id from batch_molies where batch_id = b.id order by position) then raise exception 'FIX_NOTHING (these molies are already on it)'; end if;
    foreach pid in array mids loop
      if not exists (select 1 from molies where id = pid and site_id = b.site_id) or not moly_is_free(pid, b.id) then raise exception 'MOLY_NOT_AVAILABLE (%)', coalesce((select moly_no from molies where id = pid), pid::text); end if; end loop;
    was := (select jsonb_agg(x.moly_no order by bm.position) from batch_molies bm join molies x on x.id = bm.moly_id where bm.batch_id = b.id);
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id) and id <> all(mids) and status = 'in_use' and moly_is_free(id, b.id);
    delete from batch_molies where batch_id = b.id; insert into batch_molies(batch_id, moly_id, position) select b.id, x, k from unnest(mids) with ordinality u(x, k);
    update molies set status = 'in_use' where id = any(mids);
    -- the cycle that grows on them now
    select * into c from cycles where batch_id = b.id and status = 'running' and deleted_at is null order by cycle_no desc limit 1;
    if c.id is not null then delete from cycle_molies where cycle_id = c.id; insert into cycle_molies(cycle_id, moly_id, position) select c.id, x, k from unnest(mids) with ordinality u(x, k); end if;
    dia := (select t.diameter::int from molies x join moly_types t on t.id = x.moly_type_id where x.id = mids[cardinality(mids)]);
    update batches set no_of_moly = cardinality(mids), holder_size = case when dia > coalesce(seed_size, 0) and dia <= 200 then dia else holder_size end where id = b.id;
    perform admin_log(v_id, 'fix_batch_moly', b.site_id, why, p_at, jsonb_build_object('molies', was, 'holder', b.holder_size), jsonb_build_object('molies', (select jsonb_agg(x.moly_no order by k) from unnest(mids) with ordinality u(i, k) join molies x on x.id = u.i), 'holder', (select holder_size from batches where id = b.id)),
      'batch', b.id, b.batch_no, null, coalesce(c.machine_id, b.ident_machine_id), c.id);
    return jsonb_build_object('override_id', v_id, 'batch_id', b.id);

  elsif op = 'cycle_shift' then   -- its first cycle here was really cycle N: all its numbers move together
    f := (select min(cycle_no) from cycles where batch_id = b.id and deleted_at is null and status <> 'cancelled'); d := (p->>'first')::int - f;
    if f is null then raise exception 'NO_CYCLE_YET (this batch has no cycle)'; end if;
    if d is null or f + d not between 1 and 60 then raise exception 'FIX_CYCLE_NO (type the real number of its first cycle here, 1 to 60)'; end if; if d = 0 then raise exception 'FIX_NOTHING (it is already so)'; end if;
    if f + d <= batch_history_last(b.id) then raise exception 'FIX_CYCLE_NO (cycles 1 to % are already in its earlier history)', batch_history_last(b.id); end if;
    was := (select jsonb_agg(cycle_no order by cycle_no) from cycles where batch_id = b.id and deleted_at is null and status <> 'cancelled');
    update cycles set cycle_no = cycle_no + 1000 where batch_id = b.id and cycle_no > 0; update cycles set cycle_no = cycle_no - 1000 + d where batch_id = b.id and cycle_no > 1000 - 100;
    update batch_cells set held_at_cycle = held_at_cycle + d, added_at_cycle = added_at_cycle + d where batch_id = b.id and (held_at_cycle is not null or added_at_cycle is not null);
    update polish_jobs set after_cycle = after_cycle + d where batch_id = b.id and after_cycle is not null; update batch_continuations set after_cycle = after_cycle + d where batch_id = b.id;
    update batches set former_nos = (select jsonb_agg(x || jsonb_build_object('at_cycle', (x->>'at_cycle')::int + d, 'from_cycle', (x->>'from_cycle')::int + d, 'to_cycle', (x->>'to_cycle')::int + d)) from jsonb_array_elements(former_nos) x) where id = b.id and jsonb_array_length(coalesce(former_nos, '[]'::jsonb)) > 0;
    perform admin_log(v_id, 'fix_cycle_no', b.site_id, why, p_at, jsonb_build_object('cycles', was), jsonb_build_object('cycles', (select jsonb_agg(cycle_no order by cycle_no) from cycles where batch_id = b.id and deleted_at is null and status <> 'cancelled')), 'batch', b.id, b.batch_no, null, b.ident_machine_id);
    return jsonb_build_object('override_id', v_id, 'batch_id', b.id, 'shift', d);

  elsif op = 'cancel_start' then   -- started by mistake (wrong batch, wrong machine): as if it never started
    if c.status <> 'running' or c.end_at is not null then raise exception 'START_HAS_RESULT (this cycle already has a result: correct the result instead)'; end if;
    if c.start_entered_at < p_at - interval '24 hours' then raise exception 'START_TOO_OLD (it was started more than a day ago: shut it down and enter the result)'; end if;
    update chocolates set status = 'available' where id = c.input_chocolate_id and status = 'in_machine';
    delete from cycle_cell_heights where cycle_id = c.id;   -- its start heights were worked out, nothing measured is lost
    update run_plans set closed_at = p_at, closed_by = current_person_id(), closed_how = 'cancelled' where cycle_id = c.id and closed_at is null and deleted_at is null;
    update cycles set status = 'cancelled', deleted_at = p_at, end_remark = 'Start cancelled: ' || why, cycle_no = least(0, (select min(cycle_no) from cycles where batch_id = b.id)) - 1 where id = c.id;
    f := (select count(*) from cycles where batch_id = b.id and deleted_at is null and status <> 'cancelled');
    -- without another cycle it waits as before; its next start gives it its machine and run name
    update batches set status = case when f = 0 then 'loaded' else 'growing' end, ident_machine_id = case when f = 0 then null else ident_machine_id end, ident_run = case when f = 0 then null else ident_run end where id = b.id;
    select * into ms from machine_state where machine_id = c.machine_id;
    if ms.cycle_id = c.id then perform floor_set_state(c.machine_id, (case when coalesce((p->>'clean')::boolean, false) then 'prep_needed' else 'available' end)::machine_state_t, p_at, null, null, case when coalesce((p->>'clean')::boolean, false) then null else ms.checklist_run_id end, 'Start cancelled: ' || why); end if;
    perform admin_log(v_id, 'cancel_start', b.site_id, why, p_at, jsonb_build_object('machine', (select code from machines where id = c.machine_id), 'run', c.run_no, 'cycle', c.cycle_no, 'start_at', c.start_at), jsonb_build_object('machine_is', case when coalesce((p->>'clean')::boolean, false) then 'needs cleaning' else 'ready' end), 'batch', b.id, b.batch_no, b.total_pieces, c.machine_id);
    return jsonb_build_object('override_id', v_id, 'batch_id', b.id);

  elsif op = 'cancel_batch' then   -- made by mistake and never grown: its pieces and molies go back
    if exists (select 1 from cycles where batch_id = b.id and deleted_at is null and status <> 'cancelled') then raise exception 'BATCH_HAS_GROWN (cancel the mistaken start first; a batch that has grown is never cancelled)'; end if;
    if b.status <> 'loaded' then raise exception 'BATCH_NOT_WAITING (is %)', b.status; end if;
    if exists (select 1 from laser_jobs where batch_id = b.id and status in ('issued', 'partly_received') and deleted_at is null) then raise exception 'AT_LASER (receive the pieces from the laser first)'; end if;
    if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued' and deleted_at is null) then raise exception 'ALREADY_AT_POLISH (receive the pieces from polish first)'; end if;
    perform app_event('unloaded'); perform set_config('app.event_note', 'Batch ' || b.batch_no || ' cancelled: ' || why, true);
    with g as (update batch_cells set released_at = p_at, released_to = 'stock' where batch_id = b.id and released_at is null and deleted_at is null returning seed_id, block_id),
      u1 as (update seeds set status = 'available' where status = 'in_batch' and id in (select seed_id from g) returning 1), u2 as (update blocks set status = 'available' where status = 'in_batch' and id in (select block_id from g) returning 1)
      select (select count(*) from u1) + (select count(*) from u2) into n;
    perform app_event(null); perform set_config('app.event_note', '', true);
    was := (select jsonb_agg(x.moly_no order by bm.position) from batch_molies bm join molies x on x.id = bm.moly_id where bm.batch_id = b.id);
    update batches set status = 'cancelled', deleted_at = p_at, notes = concat_ws(' · ', nullif(notes, ''), 'Cancelled: ' || why) where id = b.id;
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id) and status = 'in_use' and moly_is_free(id, null);
    update machine_state set batch_id = null, state = case when state = 'loaded' then 'available'::machine_state_t else state end where batch_id = b.id;
    perform admin_log(v_id, 'cancel_batch', b.site_id, why, p_at, jsonb_strip_nulls(jsonb_build_object('machine', (select code from machines where id = b.ident_machine_id), 'run', b.ident_run, 'pieces', b.total_pieces, 'molies', was)), jsonb_build_object('back in stock', n), 'batch', b.id, b.batch_no, n, b.ident_machine_id);
    return jsonb_build_object('override_id', v_id, 'batch_id', b.id, 'back', n);
  end if;
  raise exception 'BAD_ACTION (%)', op;
end $function$;
revoke all on function public.admin_fix(jsonb, timestamptz) from public, anon, authenticated;

-- the log shows what it was about, before and after
create or replace function public.admin_overrides_list(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when (select role = 'admin' from people where id = current_person_id()) then coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', o.id, 'kind', o.kind, 'field', o.field, 'old', o.old_value, 'new', o.new_value, 'reason', o.reason, 'at', o.at,
      'machine', m.code, 'type', o.entity_type, 'id_of', o.entity_id, 'no', o.entity_no, 'pcs', o.pcs, 'cycle_id', o.cycle_id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'by', pe.name) x
    from admin_overrides o left join machines m on m.id = o.machine_id left join cycles c on c.id = o.cycle_id left join people pe on pe.id = o.person_id
    order by o.at desc limit greatest(1, least(p_limit, 1000))) q), '[]'::jsonb) else '[]'::jsonb end $function$;
;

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
      if dup.id is not null and not exists (select 1 from batch_chain(b.id) ch where ch.id = dup.id) then   -- 0170: the run it goes on from is no other batch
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
    if bid is not null and not exists (select 1 from cycles where batch_id = bid and deleted_at is null) then   -- 0172: a cancelled start does not count
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  r := floor_cycle_start_main(p, p_at);
  select * into c from cycles where id = nullif(cid, '')::uuid;
  -- 0170: cycles 1-3 are in the linked history: this one is cycle 4
  if fresh and c.id is not null and c.cycle_no = 1 and batch_history_last(c.batch_id) >= 1 then
    update cycles set cycle_no = batch_history_last(c.batch_id) + 1 where id = c.id returning * into c; r := r || jsonb_build_object('cycle_no', c.cycle_no);
  end if;
  -- 0172: the molies this cycle grows on
  if fresh and c.id is not null then insert into cycle_molies(cycle_id, moly_id, position) select c.id, moly_id, position from batch_molies where batch_id = c.batch_id on conflict do nothing; end if;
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
;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'history.sheet' then 'admin.manage' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage' when 'hold.decide' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'admin.fix' then '*'   -- 0172: a plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;
;

create or replace function public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare need text := sync_required_permission(p_kind); r jsonb; v_ask boolean := false; v_ok uuid;
begin
  -- deny by default: an action nobody gave a right to is refused, never let through
  if need is null then raise exception 'UNKNOWN_KIND %', p_kind; end if;
  -- the owner only looks (0149): one gate for every action, with the few the owner is meant to do
  if coalesce((select is_owner from people where id = current_person_id()), false)
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall', 'history.link', 'history.sheet') then   -- 0171: the record of the past
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  if p_kind = 'admin.fix' then return admin_fix(p, p_at); end if;
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.send' then return laser_send(p, p_at); end if;       -- 0157: work + group photo + destination, in one save
  if p_kind = 'laser.resend' then return laser_resend(p, p_at); end if;
  if p_kind = 'polish.send' then return polish_send(p, p_at); end if;     -- 0159: heights + total ct + group photo, to the Lab Office
  if p_kind = 'polish.resend' then return polish_resend(p, p_at); end if;
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); perform laser_return_moves_on(p, p_at); end if;
  if p_kind = 'laser.output' then r := laser_output(p, p_at); perform return_after(p_kind, p, p_at); return r; end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'result.edit' then return result_edit(p, p_at); end if;
  if p_kind in ('final.approve', 'final.keep') then return final_decide(p_kind, p, p_at); end if;
  -- Final needs an Admin (0149): signed on the spot with the Admin's PIN, else it is saved as a request and the batch stays usable
  if p_kind = 'batch.finish' and not is_plain_admin() then return final_request(p, p_at); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) then
    v_ok := final_approver(p);
    if v_ok is null then v_ask := true; p := p || '{"is_final": false}'::jsonb; end if;
  end if;
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  -- 0172: a laser or polish issue an Admin cancels is in the log too
  if p_kind in ('laser.cancel', 'polish.cancel') and is_plain_admin() and not coalesce((r->>'already')::boolean, false) then
    perform admin_log(gen_random_uuid(), case p_kind when 'laser.cancel' then 'cancel_laser' else 'cancel_polish' end, coalesce(l.site_id, o.site_id), p->>'reason', p_at, jsonb_build_object('job', coalesce(l.job_no, o.job_no), 'issued', coalesce(l.issued_at, o.issued_at)),
      jsonb_build_object('back in stock', coalesce(r->'cancelled', r->'stock_back')), case p_kind when 'laser.cancel' then 'laser' else 'polish' end, (p->>'job_id')::uuid, coalesce(l.job_no, o.job_no), coalesce((r->>'cancelled')::int, (r->>'stock_back')::int))
      from (select 1) z left join laser_jobs l on p_kind = 'laser.cancel' and l.id = (p->>'job_id')::uuid left join polish_jobs o on p_kind = 'polish.cancel' and o.id = (p->>'job_id')::uuid;
  end if;
  perform pr3_after(p_kind, p, r);
  perform signer_after(p_kind, p);
  perform return_after(p_kind, p, p_at);
  if v_ask and not coalesce((r->>'already')::boolean, false) then
    update cycles set final_requested_at = p_at, final_requested_by = coalesce(ended_by, current_person_id()) where id = (p->>'cycle_id')::uuid;
    r := r || '{"final_pending": true}'::jsonb;
  elsif v_ok is not null and not coalesce((r->>'already')::boolean, false) then
    perform final_log((p->>'cycle_id')::uuid, v_ok, 'approve', 'Approved with the Admin PIN at Result', p_at);
  elsif p_kind = 'cycle.start' then   -- grown again: an open Final request is answered by the start itself
    update cycles set final_requested_at = null, final_requested_by = null
     where final_requested_at is not null and batch_id = (select batch_id from cycles where id = nullif(p->>'cycle_id', '')::uuid);
  end if;
  return r;
end $function$;
;

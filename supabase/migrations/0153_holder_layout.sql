-- 0153 (23-12-2026): one holder layout for every screen (owner: "Unified Holder Layout System"). Adds only; no existing cell number changes here (that is 0154).
--  1. batches.layout / layout_version, batch_cells.x_mm / y_mm : the real rows on the moly (4-6-6-6-6-4), half-cell offsets included.
--  2. defect_reports.defect_cell_ids : a defect belongs to the PIECE (batch_cells.id), not to a number, so it stays right when numbers change.
--  3. batch_layout_renumber() : numbers always run left → right, top → bottom; everything that stores a cell number moves with it and the
--                               layout before the change is kept in batch_layout_log.
--  4. layout_guard() : a form opened before the numbers changed cannot save by number (heights would land on the wrong piece).
--                      A defect report from such a form is not refused: its numbers are read with the layout it was opened with.
--  5. defect.clear ("not there") and layout.correct : Shift Incharge or an Admin, never the owner.
--  6. a new piece may take the place of a held one (the old unique rule counted held pieces too and refused it).
-- Safe to run twice.

-- ── 0. helper used only inside this file (as in 0149): replace one text in a function's live definition; stops if the text is not there
create or replace function public._m0153_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0153: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. columns, tables
alter table public.batches add column if not exists layout_version integer not null default 0;
alter table public.batches add column if not exists layout jsonb;            -- { rows: [4,6,6,6,6,4], size: 10 }; null = the old square grid
alter table public.batch_cells add column if not exists x_mm numeric(7,2);   -- centre of the cell, mm from the holder's centre (y grows to the front)
alter table public.batch_cells add column if not exists y_mm numeric(7,2);
alter table public.defect_reports add column if not exists defect_cell_ids jsonb not null default '{}'::jsonb;   -- { dots: [cell id, …], any: [cell id] }

alter table public.batch_cells drop constraint if exists batch_cells_batch_id_row_col_key;
create unique index if not exists batch_cells_spot on public.batch_cells(batch_id, "row", col) where held_at_cycle is null and deleted_at is null;

create table if not exists public.batch_layout_log (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), batch_id uuid not null references public.batches(id),
  version integer not null, reason text not null, cells jsonb not null, layout jsonb, at timestamptz not null default now(), person_id uuid references public.people(id),
  unique (batch_id, version));
comment on table public.batch_layout_log is 'The holder layout as it was at `version`, written just before it changed: cells = [{id, no, row, col, x, y, held}]';
create table if not exists public.defect_clears (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), batch_id uuid not null references public.batches(id),
  cycle_id uuid references public.cycles(id), cell_id uuid not null references public.batch_cells(id), defect text not null, note text,
  at timestamptz not null, person_id uuid references public.people(id));
create index if not exists defect_clears_cycle on public.defect_clears(cycle_id);
do $$ declare t text; begin
  foreach t in array array['batch_layout_log', 'defect_clears'] loop
    perform app_std_table(t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (site_id in (select visible_site_ids()))', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ── 2. defects belong to pieces
-- numbers → cell ids. p_map: { "no": cell id }. Cells marked without a defect go under "any".
create or replace function public.defect_ids(p_map jsonb, p_cells int[], p_defect_cells jsonb) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, ids), '{}'::jsonb) from (
    select k, jsonb_agg(p_map->(no::text) order by no) ids from (
      select e.key k, v::int no from jsonb_each(case when jsonb_typeof(p_defect_cells) = 'object' then p_defect_cells else '{}'::jsonb end) e, jsonb_array_elements_text(e.value) v
      union
      select 'any', c from unnest(p_cells) c
       where not exists (select 1 from jsonb_each(case when jsonb_typeof(p_defect_cells) = 'object' then p_defect_cells else '{}'::jsonb end) e, jsonb_array_elements_text(e.value) v where v::int = c)) q
     where p_map ? (no::text) group by k) z $$;

update public.defect_reports d set defect_cell_ids = defect_ids(m.map, d.cells, d.defect_cells)
  from (select batch_id, jsonb_object_agg(cell_no::text, id) map from public.batch_cells group by batch_id) m
 where m.batch_id = d.batch_id and d.defect_cell_ids = '{}'::jsonb and (cardinality(d.cells) > 0 or d.defect_cells <> '{}'::jsonb);

create or replace function public.defect_report(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(nullif(p->>'report_id', '')::uuid, gen_random_uuid()); st machine_state; m machines; c cycles; b batches; d jsonb := coalesce(p->'defects', '{}'::jsonb);
        v_cells int[]; v_dc jsonb; v_map jsonb; v_ids jsonb := '{}'::jsonb; v_ver int := coalesce(nullif(p->>'layout_version', '')::int, 0);
begin
  if exists (select 1 from defect_reports where id = rid) then return jsonb_build_object('report_id', rid, 'already', true); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid;
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  select * into st from machine_state where machine_id = m.id;
  if st.cycle_id is not null then select * into c from cycles where id = st.cycle_id; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'BAD_DEFECTS'; end if;
  if d = '{}'::jsonb and coalesce(jsonb_array_length(p->'events'), 0) = 0 and nullif(trim(p->>'note'), '') is null then raise exception 'EMPTY_REPORT (nothing was reported)'; end if;
  v_cells := coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb)) x), '{}');
  v_dc := case when jsonb_typeof(p->'defect_cells') = 'object' then p->'defect_cells' else '{}'::jsonb end;
  if c.batch_id is not null and (cardinality(v_cells) > 0 or v_dc <> '{}'::jsonb) then
    -- 0153: which pieces are meant: the numbers of the layout the form was opened with (an older form is read with the layout of its time)
    select * into b from batches where id = c.batch_id for update;
    if v_ver < b.layout_version then
      select jsonb_object_agg(x->>'no', x->'id') into v_map from batch_layout_log l, jsonb_array_elements(l.cells) x where l.batch_id = b.id and l.version = v_ver; end if;
    if v_map is null then select jsonb_object_agg(cell_no::text, id) into v_map from batch_cells where batch_id = b.id; end if;
    v_ids := defect_ids(coalesce(v_map, '{}'::jsonb), v_cells, v_dc);
    if v_ver < b.layout_version then   -- saved with today's numbers
      v_cells := array(select distinct bc.cell_no from jsonb_each(v_ids) e, jsonb_array_elements_text(e.value) i join batch_cells bc on bc.id = i::uuid order by 1);
      v_dc := coalesce((select jsonb_object_agg(k, nos) from (select e.key k, jsonb_agg(bc.cell_no order by bc.cell_no) nos
                          from jsonb_each(v_ids) e, jsonb_array_elements_text(e.value) i join batch_cells bc on bc.id = i::uuid where e.key <> 'any' group by e.key) q), '{}'::jsonb);
    end if;
  end if;
  insert into defect_reports(id, site_id, machine_id, cycle_id, batch_id, at, defects, cells, defect_cells, defect_cell_ids, events, note, plan, plan_hours, person_id, device_id)
  values (rid, m.site_id, m.id, c.id, c.batch_id, p_at, d, v_cells, v_dc, v_ids,
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'events', '[]'::jsonb)) x), '{}'),
          nullif(trim(p->>'note'), ''), nullif(p->>'plan', ''), nullif(p->>'plan_hours', '')::numeric, current_person_id(), (current_device()).id);
  perform floor_add_photos(p->'photos', m.site_id, 'defect_report', rid, 'defect');
  return jsonb_build_object('report_id', rid, 'machine', m.code);
end $$;

-- ── 3. numbers run left → right, top → bottom
-- Gives the pieces on the holder 1…n in row order (held ones after them) and moves every stored number with its piece. Does nothing when the
-- order is already right (gaps left by held pieces are fine), unless p_force. Heights and defects are kept by cell id: they are not touched.
create or replace function public.batch_layout_renumber(p_batch uuid, p_reason text, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b batches; v_map jsonb;
begin
  select * into b from batches where id = p_batch for update;
  if b.id is null then raise exception 'BATCH_NOT_FOUND'; end if;
  if not p_force and not exists (select 1 from (select cell_no, lag(cell_no) over (order by "row", col) prev from batch_cells
                                   where batch_id = b.id and held_at_cycle is null and deleted_at is null) q where prev > cell_no) then return null; end if;
  -- the layout as it was (layout.correct writes it itself, before it moves the pieces)
  perform batch_layout_keep(b.id, p_reason);
  select jsonb_object_agg(cell_no::text, n) into v_map from (
    select cell_no, row_number() over (order by off, case when off then cell_no else "row" end, col) n
      from (select cell_no, "row", col, held_at_cycle is not null or deleted_at is not null off from batch_cells where batch_id = b.id) x) y;
  update batch_cells set cell_no = cell_no + 100000 where batch_id = b.id;   -- in two steps: a number is never held twice
  update batch_cells set cell_no = (v_map->>((cell_no - 100000)::text))::int where batch_id = b.id;

  update defect_reports d set
    cells = array(select coalesce((v_map->>(x::text))::int, x) from unnest(d.cells) x order by 1),
    defect_cells = coalesce((select jsonb_object_agg(e.key, (select coalesce(jsonb_agg(coalesce((v_map->>v)::int, v::int) order by coalesce((v_map->>v)::int, v::int)), '[]'::jsonb) from jsonb_array_elements_text(e.value) v))
                               from jsonb_each(d.defect_cells) e), '{}'::jsonb)
   where d.batch_id = b.id and (cardinality(d.cells) > 0 or d.defect_cells <> '{}'::jsonb);
  update polish_job_pieces pp set cell_no = bc.cell_no from batch_cells bc
   where bc.id = pp.cell_id and bc.batch_id = b.id and (v_map->>(pp.cell_no::text))::int = bc.cell_no;
  update laser_job_outputs o set cell_no = (v_map->>(o.cell_no::text))::int
    from laser_job_inputs i left join chocolates ch on ch.id = i.piece_id
   where i.id = o.input_id and o.cell_no is not null and v_map ? (o.cell_no::text)
     and (ch.batch_id = b.id or (ch.id is null and exists (select 1 from laser_jobs j where j.id = o.job_id and j.batch_id = b.id)));
  update owner_issue_pieces set cell_no = (v_map->>(cell_no::text))::int where batch_id = b.id and cell_no is not null and v_map ? (cell_no::text);
  update batch_continuations k set
    heights = coalesce((select jsonb_object_agg(coalesce(v_map->>e.key, e.key), e.value) from jsonb_each(case when jsonb_typeof(k.heights) = 'object' then k.heights else '{}'::jsonb end) e), '{}'::jsonb),
    hold = coalesce((select jsonb_agg(case when v_map ? (h->>'cell_no') then h || jsonb_build_object('cell_no', (v_map->>(h->>'cell_no'))::int) else h end)
                       from jsonb_array_elements(case when jsonb_typeof(k.hold) = 'array' then k.hold else '[]'::jsonb end) h), '[]'::jsonb)
   where k.batch_id = b.id;
  update batches set layout_version = layout_version + 1 where id = b.id;
  return v_map;
end $$;

-- keeps a copy of the layout at its present version (once per version)
create or replace function public.batch_layout_keep(p_batch uuid, p_reason text) returns void language sql security definer set search_path = public as $$
  insert into batch_layout_log(site_id, batch_id, version, reason, cells, layout, person_id)
  select b.site_id, b.id, b.layout_version, p_reason,
         (select jsonb_agg(jsonb_build_object('id', bc.id, 'no', bc.cell_no, 'row', bc."row", 'col', bc.col, 'x', bc.x_mm, 'y', bc.y_mm, 'held', bc.held_at_cycle is not null or bc.deleted_at is not null) order by bc.cell_no)
            from batch_cells bc where bc.batch_id = b.id), b.layout, current_person_id()
    from batches b where b.id = p_batch
  on conflict (batch_id, version) do nothing $$;

-- ── 4. a form opened before the numbers changed cannot save by number
create or replace function public.layout_guard(p_kind text, p jsonb) returns void language plpgsql stable security definer set search_path = public as $$
declare bid uuid; b batches;
        num_list constant text[] := array['heights', 'rows', 'cells', 'hold', 'add', 'piece_sides'];
begin
  if p_kind not in ('cycle.start', 'cycle.end', 'batch.continue', 'laser.receive_separate', 'laser.receive_pkt_chocolate', 'polish.issue', 'polish.receive', 'result.edit', 'final.details') then return; end if;
  -- only when it names pieces by number or by place
  if not exists (select 1 from unnest(num_list) k where jsonb_typeof(p->k) in ('array', 'object') and p->k not in ('[]'::jsonb, '{}'::jsonb)) then return; end if;
  if p_kind = 'cycle.start' and exists (select 1 from cycles where id = nullif(p->>'cycle_id', '')::uuid) then return; end if;   -- a retry of a saved start
  bid := case
    when p_kind in ('cycle.end', 'result.edit') then (select batch_id from cycles where id = nullif(p->>'cycle_id', '')::uuid)
    when p_kind = 'polish.receive' then (select batch_id from polish_jobs where id = nullif(p->>'job_id', '')::uuid)
    when p_kind in ('laser.receive_separate', 'laser.receive_pkt_chocolate') then (select ch.batch_id from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.id = nullif(p->>'input_id', '')::uuid)
    when p_kind = 'cycle.start' then coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid))
    else nullif(p->>'batch_id', '')::uuid end;
  select * into b from batches where id = bid;
  if b.id is not null and coalesce(nullif(p->>'layout_version', '')::int, 0) <> b.layout_version then
    raise exception 'LAYOUT_CHANGED (the piece numbers of % changed after this form was opened: go back, open it again and check the numbers)', coalesce(b.batch_no, 'this batch'); end if;
end $$;

-- ── 5. Shift Incharge or Admin (never the owner)
create or replace function public.layout_may_edit() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_plain_admin() or coalesce((select role = 'supervisor' and not is_owner from people where id = current_person_id()), false)) then
    raise exception 'ROLE_LOCKED (only a shift incharge or an admin can do this)'; end if;
end $$;

-- "not there": the defect leaves the live map, the report stays in the history. { clear_id, cell_id, defects: ['dots'], note? }
create or replace function public.defect_clear(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare bc batch_cells; b batches; cid uuid; k text; n int := 0;
begin
  perform layout_may_edit();
  select * into bc from batch_cells where id = nullif(p->>'cell_id', '')::uuid;
  if bc.id is null then raise exception 'UNKNOWN_PIECE'; end if;
  select * into b from batches where id = bc.batch_id;
  if b.site_id <> all(array(select visible_site_ids())) then raise exception 'BATCH_ON_OTHER_SITE'; end if;
  select id into cid from cycles where batch_id = b.id and status = 'running' and deleted_at is null order by cycle_no desc limit 1;
  if cid is null then raise exception 'CYCLE_NOT_RUNNING'; end if;
  for k in select distinct jsonb_array_elements_text(case when jsonb_typeof(p->'defects') = 'array' then p->'defects' else '[]'::jsonb end) loop
    if not exists (select 1 from defect_reports d where d.cycle_id = cid and d.deleted_at is null and d.defect_cell_ids->k @> to_jsonb(bc.id)) then raise exception 'DEFECT_NOT_REPORTED (nobody reported % on piece %)', k, bc.cell_no; end if;
    insert into defect_clears(site_id, batch_id, cycle_id, cell_id, defect, note, at, person_id, device_id)
    values (b.site_id, b.id, cid, bc.id, k, nullif(trim(p->>'note'), ''), greatest(p_at, now()), current_person_id(), (current_device()).id);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NOTHING_CHANGED'; end if;
  return jsonb_build_object('cell_id', bc.id, 'cleared', n);
end $$;

-- the real rows, set from the plotting photo: { batch_id, layout_version, layout: {rows, size}, cells: [{cell_id, row, col, x, y}] }.
-- Every piece on the holder must be in the list once; heights and defects go with the piece, the numbers are counted again.
create or replace function public.layout_correct(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; n int; v_n int; x jsonb;
begin
  perform layout_may_edit();
  select * into b from batches where id = nullif(p->>'batch_id', '')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then raise exception 'BATCH_NOT_FOUND'; end if;
  if b.status not in ('loaded', 'growing') then raise exception 'BATCH_FINISHED (its layout is history now)'; end if;
  if coalesce(nullif(p->>'layout_version', '')::int, 0) <> b.layout_version then
    raise exception 'LAYOUT_CHANGED (the piece numbers of % changed after this form was opened: go back, open it again and check the numbers)', coalesce(b.batch_no, 'this batch'); end if;
  if jsonb_typeof(p->'cells') is distinct from 'array' then raise exception 'LAYOUT_INCOMPLETE (no pieces were sent)'; end if;
  select count(*) into n from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null;
  select count(distinct bc.id) into v_n from jsonb_array_elements(p->'cells') c join batch_cells bc on bc.id = (c->>'cell_id')::uuid and bc.batch_id = b.id and bc.held_at_cycle is null and bc.deleted_at is null;
  if n = 0 or v_n <> n or jsonb_array_length(p->'cells') <> n then raise exception 'LAYOUT_INCOMPLETE (% of % pieces have a place)', v_n, n; end if;
  perform layout_check(p->'cells', b.holder_size);
  perform batch_layout_keep(b.id, 'Layout corrected from the plotting photo');
  update batch_cells set "row" = -("row"), col = -(col) where batch_id = b.id and held_at_cycle is null and deleted_at is null;   -- free every place first
  for x in select value from jsonb_array_elements(p->'cells') loop
    update batch_cells set "row" = (x->>'row')::int, col = (x->>'col')::int, x_mm = jnum(x, 'x'), y_mm = jnum(x, 'y') where id = (x->>'cell_id')::uuid; end loop;
  update batches set layout = p->'layout' where id = b.id;
  perform batch_layout_renumber(b.id, 'Layout corrected from the plotting photo', true);
  return jsonb_build_object('batch_id', b.id, 'layout_version', b.layout_version + 1);
end $$;

-- places with x / y: rows and places 1…60, no two pieces on one place, every centre on the holder
create or replace function public.layout_check(p_cells jsonb, p_holder numeric) returns void language plpgsql immutable set search_path = public as $$
declare c record;
begin
  for c in select (v->>'row')::int r, (v->>'col')::int k, (v->>'x')::numeric x, (v->>'y')::numeric y, count(*) over (partition by v->>'row', v->>'col') same from jsonb_array_elements(p_cells) v loop
    if c.r is null or c.k is null or c.r not between 1 and 60 or c.k not between 1 and 60 then raise exception 'CELL_OUTSIDE_GRID (row %, place %)', c.r, c.k; end if;
    if c.same > 1 then raise exception 'SPOT_TAKEN (row %, place %)', c.r, c.k; end if;
    if c.x is null or c.y is null or sqrt(c.x * c.x + c.y * c.y) > p_holder / 2.0 then raise exception 'CELL_OUTSIDE_HOLDER_CIRCLE (row %, place %)', c.r, c.k; end if;
  end loop;
end $$;

revoke all on function public.defect_ids(jsonb, int[], jsonb), public.defect_report(jsonb, timestamptz), public.batch_layout_renumber(uuid, text, boolean), public.batch_layout_keep(uuid, text),
  public.layout_guard(text, jsonb), public.layout_may_edit(), public.defect_clear(jsonb, timestamptz), public.layout_correct(jsonb, timestamptz), public.layout_check(jsonb, numeric) from public, anon, authenticated;

-- ── 6. Make a batch: seed sizes like 8.5, the real rows (x / y), numbers counted by the server
select _m0153_patch('public.floor_batch_load_core(jsonb, timestamptz)', 'layout_check', 'ss int := (p->>''seed_size'')::int;',
  'ss int := round((p->>''seed_size'')::numeric)::int; placed boolean := coalesce(jsonb_typeof(p #> ''{cells,0,x}'') = ''number'', false);   /* layout_check */');
select _m0153_patch('public.floor_batch_load_core(jsonb, timestamptz)', '0153: row order', $o$  for c in select value from jsonb_array_elements(p->'cells') order by (value->>'cell_no')::int loop
    i := i + 1;
    if (c->>'cell_no')::int <> i then raise exception 'CELLS_MUST_BE_NUMBERED_1_TO_N_WITHOUT_GAPS (expected %)', i; end if;
    if (c->>'row')::int$o$, $n$  if placed then perform layout_check(p->'cells', hs); update batches set layout = p->'layout' where id = bid; end if;
  for i in 1..n loop
    if not exists (select 1 from jsonb_array_elements(p->'cells') where (value->>'cell_no')::int = i) then raise exception 'CELLS_MUST_BE_NUMBERED_1_TO_N_WITHOUT_GAPS (expected %)', i; end if; end loop;
  i := 0;
  -- 0153: row order decides the number, whatever the phone sent: left → right, top → bottom
  for c in select value from jsonb_array_elements(p->'cells') order by (value->>'row')::int, (value->>'col')::int loop
    i := i + 1;
    if placed then null;
    elsif (c->>'row')::int$n$);
select _m0153_patch('public.floor_batch_load_core(jsonb, timestamptz)', 'not placed and sqrt', 'if sqrt(cx * cx + cy * cy) > hs / 2.0 then', 'if not placed and sqrt(cx * cx + cy * cy) > hs / 2.0 then');
select _m0153_patch('public.floor_batch_load_core(jsonb, timestamptz)', '''seed'', sd.id, sd.weight, sd.length, sd.width, sd.height, jnum(c, ''x'')',
  $o$start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height);$o$,
  $n$start_weight, start_length, start_width, start_height, x_mm, y_mm)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, jnum(c, 'x'), jnum(c, 'y'));$n$);
select _m0153_patch('public.floor_batch_load_core(jsonb, timestamptz)', '''block'', bl.id, bl.weight, bl.length, bl.width, bl.height, jnum(c, ''x'')',
  $o$start_weight, start_length, start_width, start_height)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height);$o$,
  $n$start_weight, start_length, start_width, start_height, x_mm, y_mm)
      values (bid, i, (c->>'row')::int, (c->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, jnum(c, 'x'), jnum(c, 'y'));$n$);

-- ── 7. Start cycle: an added piece takes its place in the order; the real rows are kept
select _m0153_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'jnum(x, ''y'')) returning id into nid;
      perform app_event(''loaded''); update seeds', $o$start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, c.cycle_no) returning id into nid;$o$,
  $n$start_height, added_at_cycle, x_mm, y_mm)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, c.cycle_no, jnum(x, 'x'), jnum(x, 'y')) returning id into nid;$n$);
select _m0153_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'jnum(x, ''y'')) returning id into nid;
      perform app_event(''loaded''); update blocks', $o$start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, c.cycle_no) returning id into nid;$o$,
  $n$start_height, added_at_cycle, x_mm, y_mm)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, c.cycle_no, jnum(x, 'x'), jnum(x, 'y')) returning id into nid;$n$);
select _m0153_patch('public.floor_cycle_start_main(jsonb, timestamptz)', 'batch_layout_renumber', $o$  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;$o$,
  $n$  if jsonb_array_length(coalesce(p->'add', '[]'::jsonb)) > 0 and batch_layout_renumber(c.batch_id, 'Pieces added at cycle ' || c.cycle_no) is not null then
    r := r || '{"renumbered": true}'::jsonb; end if;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;$n$);
select _m0153_patch('public.floor_cycle_start(jsonb, timestamptz)', 'bc.x_mm', $o$select bool_and(bc.row between 1 and hs / b.seed_size and bc.col between 1 and hs / b.seed_size
                      and sqrt(power((bc.col - 0.5) * b.seed_size - hs / 2.0, 2) + power((bc.row - 0.5) * b.seed_size - hs / 2.0, 2)) <= hs / 2.0)$o$,
  $n$select bool_and(case when bc.x_mm is not null then sqrt(bc.x_mm * bc.x_mm + bc.y_mm * bc.y_mm) <= hs / 2.0 else bc.row between 1 and hs / b.seed_size and bc.col between 1 and hs / b.seed_size
                      and sqrt(power((bc.col - 0.5) * b.seed_size - hs / 2.0, 2) + power((bc.row - 0.5) * b.seed_size - hs / 2.0, 2)) <= hs / 2.0 end)$n$);

-- back from the hold box into its batch: the numbers follow the rows again
select _m0153_patch('public.hold_release(jsonb, timestamptz)', 'batch_layout_renumber', $o$    note := 'From the hold box back into '$o$,
  $n$    perform batch_layout_renumber(b.id, 'Piece back from the hold box'); select * into bc from batch_cells where id = bc.id;
    note := 'From the hold box back into '$n$);

-- ── 8. what the screens read
select _m0153_patch('public.floor_batch_json(uuid)', '''layout_version''', '''holder_size'', b.holder_size,', '''holder_size'', b.holder_size, ''layout'', b.layout, ''layout_version'', b.layout_version,');
select _m0153_patch('public.floor_batch_json(uuid)', '''start_length''', 'jsonb_build_object(''cell_no'', bc.cell_no, ''row'', bc.row, ''col'', bc.col,',
  'jsonb_build_object(''id'', bc.id, ''cell_no'', bc.cell_no, ''row'', bc.row, ''col'', bc.col, ''x'', bc.x_mm, ''y'', bc.y_mm, ''start_length'', bc.start_length,');
select _m0153_patch('public.floor_snapshot()', '''defect_log''', '                     ''start_heights'',', $n$                     -- every defect report of this cycle by piece (cell id), and what was marked "not there" (0153)
                     'defect_log', (select coalesce(jsonb_agg(jsonb_build_object('id', dr.id, 'at', dr.at, 'by', pe.name, 'defects', dr.defects, 'cells', dr.defect_cell_ids, 'note', dr.note) order by dr.at), '[]'::jsonb)
                                      from defect_reports dr left join people pe on pe.id = dr.person_id where dr.cycle_id = c.id and dr.deleted_at is null and (dr.defects <> '{}'::jsonb or dr.defect_cell_ids <> '{}'::jsonb)),
                     'defect_clears', (select coalesce(jsonb_agg(jsonb_build_object('cell_id', dc.cell_id, 'defect', dc.defect, 'at', dc.at, 'by', pe.name, 'note', dc.note) order by dc.at), '[]'::jsonb)
                                         from defect_clears dc left join people pe on pe.id = dc.person_id where dc.cycle_id = c.id and dc.deleted_at is null),
                     'start_heights',$n$);
select _m0153_patch('public.batch_result(text)', '''layout_version''', '''seed_size'', b.seed_size,', '''seed_size'', b.seed_size, ''holder_size'', b.holder_size, ''layout'', b.layout, ''layout_version'', b.layout_version,');
select _m0153_patch('public.batch_result(text)', '''x'', bc.x_mm', '''row'', bc.row, ''col'', bc.col)', '''row'', bc.row, ''col'', bc.col, ''x'', bc.x_mm, ''y'', bc.y_mm)');
select _m0153_patch('public.polish_job_json(uuid)', '''layout_version''', '''batch_no'', b.batch_no, ''after_cycle''', '''batch_no'', b.batch_no, ''layout_version'', b.layout_version, ''after_cycle''');
select _m0153_patch('public.final_board()', '''layout_version''', '''batch_no'', b.batch_no, ''cycle_no''', '''batch_no'', b.batch_no, ''layout_version'', b.layout_version, ''cycle_no''');
select _m0153_patch('public.laser_snapshot_core()', '''layout_version''', $o$                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),$o$,
  $n$                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),
                     'layout_version', (select bt.layout_version from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),$n$);

drop function public._m0153_patch(regprocedure, text, text, text);

-- ── 9. rights and the gate every save goes through (as 0149 / 0150, plus the lines marked 0153)
CREATE OR REPLACE FUNCTION public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;
CREATE OR REPLACE FUNCTION public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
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
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall') then
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); end if;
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

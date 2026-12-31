-- 0208 (owner 31-12-2026). Additive and safe to run twice. No existing row is changed by this file.
-- 1. defect_types: the "What do you see?" list of the Defect report, managed by an Admin or the Owner (Admin → Defect types).
--    Seeded with the eight the app already had, same keys, so every saved report reads as before. Never deleted: a new label or a new
--    "serious" makes a NEW row and the old one points to it (replaced_by); order and on / off change a row in place.
-- 2. batch.next: a holder Ø sent for the next cycle replaces the saved one (PR #194 kept the old one when nothing else changed).
-- 3. Run Feed alerts: a fault is one incident only while it does not clear for 2 minutes (was 15), LabVIEW alarms likewise (was 10), so
--    short blips are never added up into a "5 minutes" one; a temperature / power / pressure move that came back after 5 minutes or more
--    is kept, with its peak.
set local lock_timeout = '10s';

-- ── 1. defect types ─────────────────────────────────────────────────────────
create table if not exists public.defect_types (
  key         text primary key,
  family      text not null,   -- the built-in key this row descends from, else its own: old free-text remarks find the newest name
  label       text not null check (label = btrim(label) and char_length(label) between 1 and 30 and label !~ '[·&,;+]'),
  serious     boolean not null default false,
  sort_order  int  not null default 0,
  active      boolean not null default true,
  replaced_by text references public.defect_types(key),
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
create unique index if not exists defect_types_label on public.defect_types (lower(label)) where replaced_by is null;

alter table public.defect_types enable row level security;
revoke all on table public.defect_types from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on table public.defect_types from %I', r); end if;
  end loop;
end $$;
grant select on table public.defect_types to authenticated;
drop policy if exists defect_types_read on public.defect_types;
create policy defect_types_read on public.defect_types for select to authenticated using (is_device());   -- read only; no write policy: only the function

insert into public.defect_types (key, family, label, serious, sort_order) values
  ('dots',      'dots',      'Dots',         false, 10),
  ('inclusion', 'inclusion', 'Inclusion',    false, 20),
  ('cloud',     'cloud',     'Cloud',        false, 30),
  ('crack',     'crack',     'Crack',        true,  40),
  ('poly',      'poly',      'Poly / rim',   false, 50),
  ('move',      'move',      'Pieces moved', true,  60),
  ('heat',      'heat',      'Over heat',    true,  70),
  ('colour',    'colour',    'Dull / brown', false, 80)
on conflict do nothing;

-- p_key null = a new type (p_label required). Otherwise only what is given changes.
create or replace function public.defect_type_save(p_key text default null, p_label text default null, p_serious boolean default null,
  p_sort int default null, p_active boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare who uuid := current_person_id(); nm text := nullif(btrim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), '');
  r defect_types; n defect_types; k text;
begin
  if not exists (select 1 from people where id = who and active and deleted_at is null and (role = 'admin' or is_owner)) then
    raise exception 'ADMIN_ONLY (only an Admin or the Owner changes the defect types)'; end if;
  if (p_label is not null or p_key is null) and nm is null then raise exception 'DEFECT_LABEL_REQUIRED (type the name of the defect)'; end if;
  if char_length(nm) > 30 then raise exception 'DEFECT_LABEL_TOO_LONG (30 letters at most)'; end if;
  -- these separate the defects in a written remark ("2 pcs crack & 1 pcs dots"); "/" only in the built-in names
  if nm ~ '[·&,;+]' or (nm ~ '/' and nm not in ('Poly / rim', 'Dull / brown')) or lower(nm) ~ '(^| )and( |$)' then
    raise exception 'DEFECT_LABEL_SIGN (no · & / , ; + and no word "and": they separate the defects in a remark)'; end if;
  if p_sort is not null and (p_sort < 0 or p_sort > 9999) then raise exception 'DEFECT_ORDER (a number from 0 to 9999)'; end if;
  perform pg_advisory_xact_lock(hashtext('defect_types'));   -- two phones cannot add the same name at once

  if p_key is not null then
    select * into r from defect_types where key = p_key for update;
    if r.key is null or r.replaced_by is not null then raise exception 'UNKNOWN_DEFECT_TYPE (this type was changed meanwhile: open the list again)'; end if;
    if p_active = false and r.active and not exists (select 1 from defect_types x where x.active and x.replaced_by is null and x.key <> r.key) then
      raise exception 'DEFECT_LAST_ONE (one defect type must stay switched on)'; end if;
  end if;
  if exists (select 1 from defect_types x where x.replaced_by is null and lower(x.label) = lower(coalesce(nm, r.label)) and x.key is distinct from p_key) then
    raise exception 'DEFECT_LABEL_TAKEN (there is already a type called %, hidden ones included)', coalesce(nm, r.label); end if;

  k := 'd_' || replace(gen_random_uuid()::text, '-', '');
  if p_key is null then
    insert into defect_types (key, family, label, serious, sort_order, active, created_by, updated_by)
    values (k, k, nm, coalesce(p_serious, false), coalesce(p_sort, (select coalesce(max(sort_order), 0) + 10 from defect_types where replaced_by is null)), coalesce(p_active, true), who, who)
    returning * into n;
  elsif coalesce(nm, r.label) <> r.label or coalesce(p_serious, r.serious) <> r.serious then
    -- the old row stays as it was for the reports that used it; its label leaves the unique index before the new row takes it
    update defect_types set active = false, replaced_by = r.key, updated_at = now(), updated_by = who where key = r.key;
    insert into defect_types (key, family, label, serious, sort_order, active, created_by, updated_by)
    values (k, r.family, coalesce(nm, r.label), coalesce(p_serious, r.serious), coalesce(p_sort, r.sort_order), coalesce(p_active, r.active), who, who)
    returning * into n;
    update defect_types set replaced_by = n.key where key = r.key or replaced_by = r.key;
  else
    update defect_types set sort_order = coalesce(p_sort, sort_order), active = coalesce(p_active, active), updated_at = now(), updated_by = who
     where key = r.key returning * into n;
  end if;
  return jsonb_build_object('key', n.key, 'family', n.family, 'label', n.label, 'serious', n.serious, 'sort_order', n.sort_order, 'active', n.active);
end $$;

revoke all on function public.defect_type_save(text, text, boolean, int, boolean) from public;
do $$
declare r text;
begin
  -- the same roles as the other app functions: whoever may read the floor
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.floor_snapshot()', 'execute') then
      execute format('grant execute on function public.defect_type_save(text, text, boolean, int, boolean) to %I', r); end if;
  end loop;
end $$;

-- ── the patches (each is applied once; anything not found exactly once stops the whole file) ──
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if position(p_mark in src) > 0 then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0208: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

-- ── 2. batch.next saves a newly sent holder Ø ───────────────────────────────
select pg_temp.patch('public.batch_next(jsonb, timestamptz)', '/* 0208 holder */',
  $q$  changed := jsonb_array_length(places) > 0 and$q$,
  $q$  /* 0208 holder */
  v_wd := round(jnum(p, 'holder_size'));
  if v_wd is not null and v_wd is distinct from b.holder_size then
    if v_wd <= coalesce(jnum(p #> '{layout}', 'size'), b.seed_size, 0) or v_wd > 200 then raise exception 'HOLDER_SIZE_REQUIRED (enter the holder Ø in mm, up to 200)'; end if;
    update batches set holder_size = v_wd::int,
           deposition_area_pct = case when deposition_area_pct is null then null else least(999.99, round((
             select 100 * sum(coalesce(nullif(start_length, 0), b.seed_size) * coalesce(nullif(start_width, 0), b.seed_size)) / (pi() * power(v_wd / 2.0, 2))::numeric
               from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null), 2)) end
     where id = b.id;
  end if;
  changed := jsonb_array_length(places) > 0 and$q$);

-- ── 3. one incident = it did not clear ──────────────────────────────────────
select pg_temp.patch('public.telemetry_signals(uuid)', '/* 0208 break */',
  $q$        if p_kind is not null and first_at - p_to_at < interval '15 minutes' then
          p_to_at := last_at + interval '1 minute';$q$,
  $q$        if p_kind is not null and first_at - p_to_at < interval '2 minutes' /* 0208 break */ then
          p_to_at := last_at + interval '1 minute';$q$);
select pg_temp.patch('public.telemetry_signals(uuid)', '/* 0208 clear */',
  $q$          if p_kind is not null and first_at - p_to_at < interval '15 minutes' then
            p_to_at := last_at + interval '1 minute';$q$,
  $q$          if p_kind is not null and first_at - p_to_at < interval '2 minutes' /* 0208 clear */ then
            p_to_at := last_at + interval '1 minute';$q$);
select pg_temp.patch('public.telemetry_signals(uuid)', '/* 0208 back */',
  $q$            p_b := nv; p_to_at := r.t;
            if abs(p_b - p_a) < th then p_kind := null; end if;$q$,
  $q$            if abs(nv - p_a) < th then /* 0208 back */
              -- it came back: gone after under 5 minutes, else kept with where it went (peak)
              if first_at - p_from_at >= interval '5 minutes' then kind := p_kind; key := p_key; started_at := p_from_at; ended_at := first_at; from_v := p_a; to_v := nv; peak := p_b; raw := null; return next; end if;
              p_kind := null;
            else p_b := nv; p_to_at := r.t; end if;$q$);
select pg_temp.patch('public.run_signal(uuid)', '/* 0208 */',
  $q$> interval '10 minutes', true) as gap$q$,
  $q$> interval '2 minutes', true) /* 0208 */ as gap$q$);

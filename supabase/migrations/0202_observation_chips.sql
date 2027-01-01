-- 0202 (owner 30-12-2026): the "What do you see?" chips of the hourly reading are rows, managed by an Admin or the Owner (Admin → Observations).
-- Additive and safe to run again: one new table and one function; obs_is_okay() (0167) also learns the words of the fine chips.
-- No existing table or row is touched. The seeded rows are the chips the
-- app already had, with the same keys, so nothing changes on day 1. Run it before the app of this PR.
-- A saved reading keeps its chip keys (readings.obs_tags), so a chip is never deleted and never changes under a reading: a new label, group or
-- tone makes a NEW row (new key) and the old row points to it (replaced_by). Only the order and on / off change a row in place.
set local lock_timeout = '10s';

create table if not exists public.obs_chips (
  key         text primary key,
  grp         text not null check (grp in ('pieces', 'plasma', 'machine')),
  label       text not null check (label = btrim(label) and char_length(label) between 1 and 40 and position('·' in label) = 0),
  tone        text not null check (tone in ('ok', 'amber', 'red')),   -- ok = "all fine" (green, part of Okay); amber = watch; red = alert
  defect      text,                                                   -- the quick defect the tick also marks in the defect report
  sort_order  int  not null default 0,
  active      boolean not null default true,
  replaced_by text references public.obs_chips(key),
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
-- one label per group, switched off ones included (switch it on again instead of adding it twice)
create unique index if not exists obs_chips_label on public.obs_chips (grp, lower(label)) where replaced_by is null;

alter table public.obs_chips enable row level security;
revoke all on table public.obs_chips from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'anonymous', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on table public.obs_chips from %I', r); end if;
  end loop;
end $$;
grant select on table public.obs_chips to authenticated;
drop policy if exists obs_chips_read on public.obs_chips;
create policy obs_chips_read on public.obs_chips for select to authenticated using (is_device());   -- read only; no write policy: only the function

insert into public.obs_chips (key, grp, label, tone, defect, sort_order) values
  ('pieces_ok',       'pieces',  'Clean',                  'ok',    null,        10),
  ('dots',            'pieces',  'Minor dots',             'amber', 'dots',      20),
  ('cloud',           'pieces',  'Cloudy',                 'amber', 'cloud',     30),
  ('inclusion',       'pieces',  'Inclusion',              'amber', 'inclusion', 40),
  ('grit',            'pieces',  'Grit',                   'amber', null,        50),
  ('heat',            'pieces',  'Reddish / overheat',     'red',   'heat',      60),
  ('crack',           'pieces',  'Crack seen',             'red',   'crack',     70),
  ('move',            'pieces',  'Piece shifted',          'red',   'move',      80),
  ('uneven',          'pieces',  'Uneven growth',          'amber', null,        90),
  ('poly',            'pieces',  'Edge poly',              'amber', 'poly',     100),
  ('plasma_ok',       'plasma',  'Stable',                 'ok',    null,        10),
  ('plasma_unstable', 'plasma',  'Unstable',               'amber', null,        20),
  ('plasma_rp',       'plasma',  'High RP / arcing',       'red',   null,        30),
  ('plasma_edge',     'plasma',  'Edge hot',               'amber', null,        40),
  ('plasma_dim',      'plasma',  'Dim',                    'amber', null,        50),
  ('gas_ok',          'machine', 'Gas stable',             'ok',    null,        10),
  ('temp_up',         'machine', 'Temp rising',            'amber', null,        20),
  ('power_down',      'machine', 'Power stepped down',     'amber', null,        30),
  ('watch_vac',       'machine', 'Vacuum / chiller watch', 'amber', null,        40)
on conflict do nothing;

-- p_key null = a new chip (p_grp, p_label, p_tone required). Otherwise only what is given changes.
create or replace function public.obs_chip_save(p_key text default null, p_grp text default null, p_label text default null,
  p_tone text default null, p_sort int default null, p_active boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare who uuid := current_person_id(); nm text := nullif(btrim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), '');
  r obs_chips; n obs_chips; g text; k text;
begin
  if not exists (select 1 from people where id = who and active and deleted_at is null and (role = 'admin' or is_owner)) then
    raise exception 'ADMIN_ONLY (only an Admin or the Owner changes the observation chips)'; end if;
  if (p_label is not null or p_key is null) and nm is null then raise exception 'CHIP_LABEL_REQUIRED (type the words of the chip)'; end if;
  if char_length(nm) > 40 then raise exception 'CHIP_LABEL_TOO_LONG (40 letters at most)'; end if;
  if position('·' in coalesce(nm, '')) > 0 then raise exception 'CHIP_LABEL_DOT (the sign · separates the chips in a saved reading)'; end if;
  if p_grp is not null and p_grp not in ('pieces', 'plasma', 'machine') then raise exception 'CHIP_GROUP (Pieces, Plasma or Machine)'; end if;
  if p_tone is not null and p_tone not in ('ok', 'amber', 'red') then raise exception 'CHIP_TONE (fine, watch or alert)'; end if;
  if p_sort is not null and (p_sort < 0 or p_sort > 9999) then raise exception 'CHIP_ORDER (a number from 0 to 9999)'; end if;
  perform pg_advisory_xact_lock(hashtext('obs_chips'));   -- two phones cannot add the same words at once

  if p_key is null then
    if p_grp is null or p_tone is null then raise exception 'CHIP_GROUP (pick the group and the kind of the chip)'; end if;
  else
    select * into r from obs_chips where key = p_key for update;
    if r.key is null or r.replaced_by is not null then raise exception 'UNKNOWN_CHIP (this chip was changed meanwhile: open the list again)'; end if;
  end if;
  g := coalesce(p_grp, r.grp);
  if exists (select 1 from obs_chips x where x.grp = g and x.replaced_by is null and lower(x.label) = lower(coalesce(nm, r.label)) and x.key is distinct from p_key) then
    raise exception 'CHIP_LABEL_TAKEN (this group already has a chip called %, switched off ones included)', coalesce(nm, r.label); end if;

  k := 'c_' || replace(gen_random_uuid()::text, '-', '');
  if p_key is null then
    insert into obs_chips (key, grp, label, tone, sort_order, active, created_by, updated_by)
    values (k, g, nm, p_tone, coalesce(p_sort, (select coalesce(max(sort_order), 0) + 10 from obs_chips where grp = g and replaced_by is null)), coalesce(p_active, true), who, who)
    returning * into n;
  elsif coalesce(nm, r.label) <> r.label or g <> r.grp or coalesce(p_tone, r.tone) <> r.tone then
    -- the old row stays as it was for the readings that ticked it; its label leaves the unique index before the new row takes it
    update obs_chips set active = false, replaced_by = r.key, updated_at = now(), updated_by = who where key = r.key;
    insert into obs_chips (key, grp, label, tone, defect, sort_order, active, created_by, updated_by)
    values (k, g, coalesce(nm, r.label), coalesce(p_tone, r.tone), case when g = 'pieces' and coalesce(p_tone, r.tone) <> 'ok' then r.defect end,
            coalesce(p_sort, r.sort_order), coalesce(p_active, r.active), who, who)
    returning * into n;
    update obs_chips set replaced_by = n.key where key = r.key or replaced_by = r.key;
  else
    update obs_chips set sort_order = coalesce(p_sort, sort_order), active = coalesce(p_active, active), updated_at = now(), updated_by = who
     where key = r.key returning * into n;
  end if;
  return jsonb_build_object('key', n.key, 'grp', n.grp, 'label', n.label, 'tone', n.tone, 'sort_order', n.sort_order, 'active', n.active);
end $$;

revoke all on function public.obs_chip_save(text, text, text, text, int, boolean) from public;
do $$
declare r text;
begin
  -- the same roles as the other app functions: whoever may read the floor
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.floor_snapshot()', 'execute') then
      execute format('grant execute on function public.obs_chip_save(text, text, text, text, int, boolean) to %I', r); end if;
  end loop;
end $$;

-- "nothing wrong" for the hand-over (0167): the same words as before, plus the words a fine chip is saved as ("Pieces …", "Plasma …", its label),
-- so a new fine chip is not handed to the next shift as news. For the seeded chips the answer is the same as before.
create or replace function public.obs_is_okay(p text) returns boolean language sql stable set search_path = public as $$
  select coalesce(trim(p), '') = '' or not exists (select 1 from unnest(string_to_array(p, ' · ')) x
    where trim(x) !~* '^(ok(ay)?|fine|normal|good|all (ok(ay)?|good|fine)|stable|clean|pcs ok|no (issue|problem|change)s?|(plasma|gas) stable|pieces clean)[.! ]*$'
      and not exists (select 1 from obs_chips c where c.tone = 'ok' and lower(trim(x)) = lower(
        case when c.grp = 'pieces' and c.label !~* 'piece' then 'Pieces ' || c.label
             when c.grp = 'plasma' and c.label !~* 'plasma|RP' then 'Plasma ' || c.label else c.label end))) $$;

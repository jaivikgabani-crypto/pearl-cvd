-- 0182 (owner 27-12-2026, PR #155): the Pearl Exim A4 challan for gas refilling and repair.
-- 1. A refill line has a unit amount (C/Amount). A cylinder type can have a printed name and a usual amount (methane: "Methane Cylinder Empty", 15000).
-- 2. A refill has its own challan number, DDMMYYYY (India date it was sent), then -2, -3 for more the same day. CY/0001 … stays the scan number.
--    Refills sent before this stay without one. Repair challans keep their 147 series.
-- 3. Parties: what they do (gas refill, repair, both) and a second line under the name. Bhoruka is added once.
-- Only adds; safe to run again.

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0182: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.cylinder_types add column if not exists challan_name text, add column if not exists refill_rate numeric;
alter table public.cylinder_refills add column if not exists challan_no text;
create unique index if not exists cylinder_refills_challan_no on public.cylinder_refills(site_id, challan_no) where challan_no is not null;
alter table public.cylinder_refill_lines add column if not exists unit_amount numeric;
alter table public.parties add column if not exists service text, add column if not exists line2 text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cylinder_refill_lines_unit_amount_check') then
    alter table public.cylinder_refill_lines add constraint cylinder_refill_lines_unit_amount_check check (unit_amount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'parties_service_check') then
    alter table public.parties add constraint parties_service_check check (service in ('gas', 'repair', 'both'));
  end if;
end $$;

-- methane: the words and the amount of the owner's Word challan (only where nothing was set yet)
update public.cylinder_types set challan_name = 'Methane Cylinder Empty', refill_rate = 15000
 where upper(name) like 'CH4%' and challan_name is null and refill_rate is null;

-- the gas supplier, spelt as on the Word challan. One that is there already is not added again; only its empty fields are filled.
insert into public.parties(name, kind, service, gstin, address, line2)
select 'BHORUKA SPECIALTY GASES PRIVATE LIMITED', 'supplier', 'gas', '27AAKCB9481F1ZA',
       'Plot No A 1/2 Village Loni, Devkar Indapur MIDC, Pune, MAHARASHTRA 413132', 'BHURUKA GASES LIMITED KARNATAKA'
 where not exists (select 1 from public.parties where upper(trim(name)) = 'BHORUKA SPECIALTY GASES PRIVATE LIMITED');
update public.parties set service = coalesce(service, 'gas'), gstin = coalesce(nullif(trim(gstin), ''), '27AAKCB9481F1ZA'),
       address = coalesce(nullif(trim(address), ''), 'Plot No A 1/2 Village Loni, Devkar Indapur MIDC, Pune, MAHARASHTRA 413132'),
       line2 = coalesce(nullif(trim(line2), ''), 'BHURUKA GASES LIMITED KARNATAKA')
 where upper(trim(name)) = 'BHORUKA SPECIALTY GASES PRIVATE LIMITED' and deleted_at is null;

-- the next challan number of a day (India time): 27122026, then 27122026-2, -3 … A number is never used twice.
create or replace function public.cylinder_next_challan(p_site uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  with d as (select to_char(p_at at time zone 'Asia/Kolkata', 'DDMMYYYY') as day),
  used as (select max(coalesce(nullif(split_part(r.challan_no, '-', 2), '')::int, 1)) as n
             from cylinder_refills r, d where r.site_id = p_site and (r.challan_no = d.day or r.challan_no like d.day || '-%'))
  select case when used.n is null then d.day else d.day || '-' || (used.n + 1) end from d, used $$;

-- send cylinders for refilling: as 0081, plus the challan number and each line's unit amount.
-- A phone of before this change sends no amount: the type's usual one is taken. An amount left empty stays empty.
create or replace function public.cylinder_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := (p->>'refill_id')::uuid; site uuid := (current_device()).site_id; rno text; ch text; it jsonb; n int := 0; q int;
begin
  if exists (select 1 from cylinder_refills where id = rid) then return (select jsonb_build_object('refill_no', refill_no, 'challan_no', challan_no) from cylinder_refills where id = rid); end if;
  if site is null then raise exception 'NOT_A_DEVICE'; end if;
  if nullif(p->>'party_id', '') is null then raise exception 'PARTY_REQUIRED (who refills the cylinders)'; end if;
  -- one number per challan, also when two phones send at the same moment
  perform pg_advisory_xact_lock(hashtext('refill_challan' || site::text));
  ch := cylinder_next_challan(site, p_at);
  rno := 'CY/' || lpad(next_number('cylinder_refill')::text, 4, '0');
  insert into cylinder_refills(id, refill_no, challan_no, site_id, party_id, issued_at, issued_by, taken_by, vehicle_no, notes, device_id)
  values (rid, rno, ch, site, (p->>'party_id')::uuid, p_at, current_person_id(), nullif(trim(p->>'taken_by'), ''), nullif(trim(p->>'vehicle_no'), ''), nullif(trim(p->>'notes'), ''), (current_device()).id);
  for it in select value from jsonb_array_elements(coalesce(p->'lines', '[]'::jsonb)) loop
    q := coalesce((it->>'qty')::int, 0);
    if q <= 0 then continue; end if;
    if q > 200 then raise exception 'QTY_TOO_BIG (% cylinders on one line: the amount goes in C/Amount, not in Quantity)', q; end if;
    insert into cylinder_refill_lines(refill_id, cylinder_type_id, qty, cylinder_nos, unit_amount)
    values (rid, (it->>'cylinder_type_id')::uuid, q, nullif(trim(it->>'cylinder_nos'), ''),
            case when it ? 'unit_amount' then nullif(it->>'unit_amount', '')::numeric else (select refill_rate from cylinder_types where id = (it->>'cylinder_type_id')::uuid) end);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_CYLINDERS (add at least one cylinder)'; end if;
  return jsonb_build_object('refill_id', rid, 'refill_no', rno, 'challan_no', ch);
end $$;

-- the cylinder screen: as 0081, plus challan numbers, amounts, the usual amount of a type; gas parties first, repair-only ones not at all
create or replace function public.cylinder_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_sites uuid[] := array(select visible_site_ids());
begin
  if not (can('utility.entry') or can('reports.view')) then raise exception 'NOT_ALLOWED: cylinders'; end if;
  return jsonb_build_object(
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'rate', refill_rate) order by code, name) from cylinder_types where deleted_at is null and capacity is distinct from 'Generator'), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'service', service) order by (coalesce(service, '') not in ('gas', 'both')), (kind <> 'supplier'), name)
        from parties where deleted_at is null and active and (service in ('gas', 'both') or (service is null and kind in ('supplier', 'gas_supplier')))), '[]'::jsonb),
    'refills', coalesce((select jsonb_agg(x order by x->>'status' desc, x->>'issued_at' desc) from (
        select jsonb_build_object('id', r.id, 'refill_no', r.refill_no, 'challan_no', r.challan_no, 'status', r.status, 'issued_at', r.issued_at, 'received_at', r.received_at,
          'party', (select name from parties where id = r.party_id), 'taken_by', r.taken_by, 'vehicle_no', r.vehicle_no, 'notes', r.notes,
          'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'type', ct.name, 'qty', l.qty, 'nos', l.cylinder_nos, 'back', l.back_qty, 'amount', l.unit_amount) order by ct.name)
                    from cylinder_refill_lines l join cylinder_types ct on ct.id = l.cylinder_type_id where l.refill_id = r.id), '[]'::jsonb)) x
          from cylinder_refills r where r.site_id = any(v_sites) and r.deleted_at is null and (r.status = 'out' or r.received_at > now() - interval '30 days')) z), '[]'::jsonb));
end $$;

-- the challan itself: its number, what each line is called and costs, the party's second line
select pg_temp.patch('public.process_challan(text, uuid[])', '/* 0182 no */', $q$'job_no', r.refill_no, 'challan_no', null,$q$,
  $q$'job_no', r.refill_no, 'challan_no', r.challan_no /* 0182 no */,$q$);
select pg_temp.patch('public.process_challan(text, uuid[])', '/* 0182 lines */', $q$jsonb_build_object('type', ct.name, 'qty', l.qty, 'nos', l.cylinder_nos, 'back', l.back_qty)$q$,
  $q$jsonb_build_object('type', ct.name, 'qty', l.qty, 'nos', l.cylinder_nos, 'back', l.back_qty, 'name', ct.challan_name, 'amount', l.unit_amount /* 0182 lines */)$q$);
select pg_temp.patch('public.process_challan(text, uuid[])', '/* 0182 gas to */', $q$'to', (select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin)$q$,
  $q$'to', (select jsonb_build_object('name', pa.name, 'mobile', pa.mobile, 'address', pa.address, 'gstin', pa.gstin, 'line2', pa.line2 /* 0182 gas to */)$q$);
select pg_temp.patch('public.process_challan(text, uuid[])', '/* 0182 repair to */', $q$'gstin', pa.gstin) from parties pa where pa.id = r.party_id),
                         jsonb_build_object('name', r.party_name)),$q$,
  $q$'gstin', pa.gstin, 'line2', pa.line2 /* 0182 repair to */) from parties pa where pa.id = r.party_id),
                         jsonb_build_object('name', r.party_name)),$q$);

-- repair parties: a gas-only supplier is not offered, a party marked repair or both is
select pg_temp.patch('public.maintenance_board(integer)', '/* 0182 service */', $q$kind in ('repair_party', 'supplier')), '[]'::jsonb)$q$,
  $q$((kind in ('repair_party', 'supplier') and coalesce(service, '') <> 'gas') or service in ('repair', 'both')) /* 0182 service */), '[]'::jsonb)$q$);

-- the challan number goes on the green tick (0181)
drop trigger if exists note_created_challan_no on public.cylinder_refills;
create trigger note_created_challan_no after insert or update of challan_no on public.cylinder_refills for each row execute function public.note_created('challan_no');

-- ── grants: the new function and the replaced save closed; the screen's read stays for a signed-in phone
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('cylinder_next_challan', 'cylinder_issue', 'cylinder_board') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.proname = 'cylinder_board' then execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;

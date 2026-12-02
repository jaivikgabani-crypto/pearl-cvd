-- Owner 02-12-2026 (photo of the Running Sheet): Temp · Power (W) · RP · Chamber Pr. Set / Act. · Plenum Pr. Set / Act.
-- The existing chamber / plenum columns are the actual values; the set values get their own columns.
-- A reading may carry the time written on the sheet (entered later from paper), never in the future.
alter table readings add column if not exists chamber_set numeric, add column if not exists plenum_set numeric;
alter table readings drop constraint if exists readings_source_check;
alter table readings add constraint readings_source_check check (source in ('manual','plc','from_sheet'));

create or replace function floor_reading_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; rid uuid := (p->>'reading_id')::uuid; at timestamptz := coalesce((p->>'taken_at')::timestamptz, p_at);
begin
  if exists (select 1 from readings where id = rid) then return jsonb_build_object('reading_id', rid); end if;
  if at > greatest(p_at, now()) + interval '10 minutes' then raise exception 'READING_TIME_IN_FUTURE'; end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, moly_h, moly_temp, m_torr, total_pcs, size, power, ref_power,
                       chamber, chamber_set, plenum, plenum_set, h2, ch4, o2, n2, ar, temp, remark, source)
  values (rid, m.id, m.site_id, case when st.state = 'operational' then st.cycle_id end,
          coalesce(nullif(p->>'record_type',''), 'hourly'), at,
          jnum(p,'moly_h'), jnum(p,'moly_temp'), jnum(p,'m_torr'), jnum(p,'total_pcs')::int, jnum(p,'size'), jnum(p,'power'), jnum(p,'ref_power'),
          jnum(p,'chamber'), jnum(p,'chamber_set'), jnum(p,'plenum'), jnum(p,'plenum_set'), jnum(p,'h2'), jnum(p,'ch4'), jnum(p,'o2'), jnum(p,'n2'), jnum(p,'ar'), jnum(p,'temp'),
          nullif(p->>'remark',''), case when p ? 'taken_at' and abs(extract(epoch from (at - p_at))) > 600 then 'from_sheet' else 'manual' end);
  perform floor_add_photos(p->'photos', m.site_id, 'reading', rid, 'reading');
  return jsonb_build_object('reading_id', rid);
end $$;
revoke all on function floor_reading_add(jsonb, timestamptz) from public, anon, authenticated;

-- 0117: which pieces had which defect (owner 14-12-2026: "per defect, tap the pieces on the holder that have it; the count comes from the taps").
-- defect_cells: {"dots": [4, 7, 12], "crack": [3]}; cells stays the union of all marked pieces.
alter table defect_reports add column if not exists defect_cells jsonb not null default '{}'::jsonb;

create or replace function defect_report(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(nullif(p->>'report_id', '')::uuid, gen_random_uuid()); st machine_state; m machines; c cycles; d jsonb := coalesce(p->'defects', '{}'::jsonb);
begin
  if exists (select 1 from defect_reports where id = rid) then return jsonb_build_object('report_id', rid, 'already', true); end if;
  select * into m from machines where id = (p->>'machine_id')::uuid;
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  select * into st from machine_state where machine_id = m.id;
  if st.cycle_id is not null then select * into c from cycles where id = st.cycle_id; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'BAD_DEFECTS'; end if;
  if d = '{}'::jsonb and coalesce(jsonb_array_length(p->'events'), 0) = 0 and nullif(trim(p->>'note'), '') is null then raise exception 'EMPTY_REPORT (nothing was reported)'; end if;
  insert into defect_reports(id, site_id, machine_id, cycle_id, batch_id, at, defects, cells, defect_cells, events, note, plan, plan_hours, person_id, device_id)
  values (rid, m.site_id, m.id, c.id, c.batch_id, p_at, d,
          coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb)) x), '{}'),
          case when jsonb_typeof(p->'defect_cells') = 'object' then p->'defect_cells' else '{}'::jsonb end,
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'events', '[]'::jsonb)) x), '{}'),
          nullif(trim(p->>'note'), ''), nullif(p->>'plan', ''), nullif(p->>'plan_hours', '')::numeric, current_person_id(), (current_device()).id);
  perform floor_add_photos(p->'photos', m.site_id, 'defect_report', rid, 'defect');
  return jsonb_build_object('report_id', rid, 'machine', m.code);
end $$;
revoke all on function defect_report(jsonb, timestamptz) from public, anon, authenticated;

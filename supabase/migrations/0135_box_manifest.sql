-- Physical stock list of a box (owner 20-12-2026, Phase 2 BOX-1 "Hold for laser"). Additive only: one new table + one read RPC.
-- The owner's Final Stock List is the truth for what is in the box: one row per lot in the sheet's Sr No. order, with the
-- label code exactly as on the sheet (CH · PE##-MMMNN / PK · PE##-MMMNN), pcs, ct, avg H, SD date, size group and the
-- YELLOW / FINAL tag, linked to the chocolate or packet it is. Rows with kind 'block' number the blocks inside a packet
-- (B · PE##-MMMNN · 01–NN, sr null, parent = the packet row). source says where the record came from: kodllin / app / sheet.
-- Used by /boxlabels (print all labels of a box in Sr order, QR → /scan) and the reconciliation report. Re-runnable.

create table if not exists box_manifest (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references storage_boxes(id),
  sr int,
  kind text not null check (kind in ('chocolate', 'packet', 'block')),
  parent_id uuid references box_manifest(id),
  seq int,
  chocolate_id uuid references chocolates(id),
  packet_id uuid references storage_boxes(id),
  block_id uuid references blocks(id),
  code text not null,
  machine text, lot text, pcs int, ct numeric, avg_h numeric, sd_date date, size_group text, tag text,
  source text check (source in ('kodllin', 'app', 'sheet')),
  note text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz);
-- where the lot physically is, for a list that spans places (BOX-2 laser sheet: LASER / LASER BOX / LAB)
alter table box_manifest add column if not exists place text;
create unique index if not exists box_manifest_sr on box_manifest(box_id, sr) where sr is not null and deleted_at is null;
create index if not exists box_manifest_parent on box_manifest(parent_id);
alter table box_manifest enable row level security;
revoke all on box_manifest from anon, authenticated;

-- the box's list in Sr order, with what each record is now (still in the box? status, barcode for the QR)
create or replace function box_manifest_list(p_box uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'sr', m.sr, 'kind', m.kind, 'code', m.code, 'machine', m.machine, 'lot', m.lot, 'pcs', m.pcs, 'ct', m.ct,
      'avg_h', m.avg_h, 'sd_date', m.sd_date, 'size_group', m.size_group, 'tag', m.tag, 'place', m.place, 'note', m.note, 'source', m.source,
      'chocolate_id', m.chocolate_id, 'chocolate_no', ch.chocolate_no, 'barcode', ch.barcode,
      'packet_id', m.packet_id, 'packet_no', pk.box_no,
      'in_box', case when m.kind = 'chocolate' then ch.box_id = m.box_id and ch.deleted_at is null else pk.in_box_id = m.box_id and pk.active end,
      'status', ch.status,
      'blocks', (select coalesce(jsonb_agg(jsonb_build_object('seq', x.seq, 'code', x.code, 'block_no', k.block_no) order by x.seq), '[]'::jsonb)
                   from box_manifest x left join blocks k on k.id = x.block_id where x.parent_id = m.id and x.deleted_at is null))
    order by m.sr), '[]'::jsonb)
  from box_manifest m
  join storage_boxes b on b.id = m.box_id
  left join chocolates ch on ch.id = m.chocolate_id
  left join storage_boxes pk on pk.id = m.packet_id
  where m.box_id = p_box and m.sr is not null and m.deleted_at is null and b.site_id = any(array(select visible_site_ids())) $$;
revoke all on function box_manifest_list(uuid) from public, anon;
grant execute on function box_manifest_list(uuid) to authenticated;

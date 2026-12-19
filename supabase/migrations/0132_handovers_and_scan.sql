-- 0132 (owner 19-12-2026, PR #4): two-stage receiver-PIN handovers, Lab Office Vault return, 4-zone custody view, universal scan.
--  1. handovers.status: pending → pending_receipt, confirmed → accepted (+ rejected, cancelled). Step 1 = the issuer's save (PIN) opens it;
--     step 2 = the receiver's Accept with PIN (handover.confirm) or Reject / Mismatch with a 1-line reason (handover.reject: stock back to the
--     issuer). Custody and the receiver's turnaround start only at accept (handover_start). The issuer can Recall (handover.recall) while
--     pending_receipt. A plain admin (never the owner) can accept for a missing receiver: handover.override (Admin PIN + reason → admin_overrides).
--  2. Returns are handovers too: laser → lab (laser_return) after any laser.receive* / laser.output not sent on to polish, polish → lab
--     (polish_return) after polish.receive; receiver = whoever issued the job. While pending_receipt (or rejected) the pieces cannot move on.
--     A rejected return stays with the sender until resent (handover.resend).
--  3. Laser busy: laser.vault_return { id, job_id, to_person? } sends the open job's unused pieces to the Lab Office Vault (pending_receipt,
--     receiver = plain admin); accepted → laser_job_inputs.vault_status 'in_vault' (job stays open, "Reserved for Laser");
--     laser.vault_withdraw { job_id } (Laser PIN) takes them back. A piece in the vault cannot be received from the laser.
--  4. stock_zones(p_zone): live pieces + carats in the 4 physical zones; scan_lookup(p_code): where a scanned label should open.
--  Outside parties (laser_jobs.issued_to_party, owner issues to a party without a person) open no handover, as before.
-- Online-only (sync_push → sync_apply); idempotent on ids; re-runnable.

-- 1. statuses ----------------------------------------------------------------------------------------------------------------------
alter table handovers drop constraint if exists handovers_status_check;
update handovers set status = 'pending_receipt' where status = 'pending';
update handovers set status = 'accepted' where status = 'confirmed';
alter table handovers alter column status set default 'pending_receipt';
alter table handovers add constraint handovers_status_check check (status in ('pending_receipt', 'accepted', 'rejected', 'cancelled'));
alter table handovers drop constraint if exists handovers_kind_check;
alter table handovers add constraint handovers_kind_check check (kind in ('laser', 'polish', 'transfer', 'owner', 'laser_return', 'polish_return', 'vault'));
alter table handovers add column if not exists pieces jsonb;      -- returns / vault: [{type, id, no, weight, height}]
alter table handovers add column if not exists job_id uuid;       -- returns / vault: the laser or polish job
drop index if exists handovers_pending;
create index if not exists handovers_open on handovers(to_person) where status = 'pending_receipt';
create index if not exists handovers_held on handovers using gin (pieces) where status in ('pending_receipt', 'rejected');
alter table laser_job_inputs add column if not exists vault_status text check (vault_status in ('pending', 'in_vault'));

alter table admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table admin_overrides add constraint admin_overrides_kind_check
  check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced', 'handover_receipt'));

-- the old functions only differ in the status words: patch them in place (each replace must hit)
do $$ declare f text; d text; n text; pair text[];
begin
  foreach f in array array['handover_open(uuid, uuid, text, text, uuid, timestamptz)', 'handover_on_cancel()', 'handover_guard_laser_input()',
                           'handover_guard_polish_job()', 'my_handovers(uuid)'] loop
    d := pg_get_functiondef(f::regprocedure); n := d;
    foreach pair slice 1 in array array[
        array['then ''confirmed'' else ''pending'' end', 'then ''accepted'' else ''pending_receipt'' end'],
        array['where id = new.id and status = ''pending''', 'where id = new.id and status = ''pending_receipt'''],
        array['where id = new.job_id and status = ''pending''', 'where id = new.job_id and status = ''pending_receipt'''],
        array['where h.status = ''pending'' and h.deleted_at', 'where h.status = ''pending_receipt'' and h.deleted_at']] loop
      n := replace(n, pair[1], pair[2]);
    end loop;
    if n = d and position('pending_receipt' in d) = 0 then raise exception '0132: no status word patched in %', f; end if;
    if n <> d then execute n; end if;
  end loop;
end $$;

-- a piece held by an open handover (transfer lines, or a return / vault list) cannot move on
create or replace function handover_guard_piece(p_piece uuid, p_skip uuid) returns void language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  select h2.* into h from handovers h2 join dept_transfer_lines l on l.transfer_id = h2.id
   where h2.status = 'pending_receipt' and h2.kind = 'transfer' and l.piece_id = p_piece and h2.id is distinct from p_skip limit 1;
  if h.id is null then
    select * into h from handovers where status in ('pending_receipt', 'rejected') and kind in ('laser_return', 'polish_return')
      and pieces @> jsonb_build_array(jsonb_build_object('id', p_piece)) and id is distinct from p_skip limit 1;
  end if;
  if h.id is not null then raise exception '%', handover_wait_text(h); end if;
end $$;

-- custody / turnaround start: accepted time, else the issue time (old jobs, outside parties)
create or replace function handover_start(p_id uuid, p_issued timestamptz) returns timestamptz language sql stable security definer set search_path = public as $$
  select coalesce((select case when h.status = 'accepted' then h.done_at end from handovers h where h.id = p_id), p_issued) $$;

do $$ declare d text; n text;
begin
  d := pg_get_functiondef('station_efficiency(text, int)'::regprocedure);
  n := replace(replace(d, '(j.received_at - j.issued_at)', '(j.received_at - handover_start(j.id, j.issued_at))'),
               '(now() - j.issued_at)', '(now() - handover_start(j.id, j.issued_at))');
  if n <> d then execute n; elsif position('handover_start' in d) = 0 then raise exception '0132: station_efficiency not patched'; end if;
end $$;

-- receive from the laser is refused while that piece sits in the Lab Office Vault
create or replace function vault_guard_laser_input() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'received' and old.status = 'pending' and old.vault_status is not null then
    raise exception 'IN_LAB_OFFICE_VAULT (% is in the Lab Office Vault: withdraw it with the Laser PIN first)', new.piece_no; end if;
  return new;
end $$;
drop trigger if exists vault_guard on laser_job_inputs;
create trigger vault_guard before update of status on laser_job_inputs for each row execute function vault_guard_laser_input();

-- 2. accept / reject / recall / override / resend -------------------------------------------------------------------------------
create or replace function handover_get(p jsonb) returns handovers language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  select * into h from handovers where id = (p->>'id')::uuid for update;
  if h.id is null or h.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_HANDOVER'; end if;
  return h;
end $$;

-- what an accept does beyond the status (vault: the pieces are now in the Lab Office Vault)
create or replace function handover_accepted(h handovers) returns void language plpgsql security definer set search_path = public as $$
begin
  if h.kind = 'vault' then
    update laser_job_inputs set vault_status = 'in_vault' where job_id = h.job_id and vault_status = 'pending'
      and id in (select (e->>'input_id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e);
  end if;
end $$;

create or replace function handover_confirm(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); me uuid := current_person_id();
begin
  if h.status = 'accepted' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to accept)', upper(h.status); end if;
  if h.to_person is distinct from me then
    raise exception 'ONLY_RECEIVER_CAN_ACCEPT (% must accept with their own PIN)', (select name from people where id = h.to_person); end if;
  update handovers set status = 'accepted', done_at = p_at, done_by = me where id = h.id returning * into h;
  perform handover_accepted(h);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted');
end $$;

-- a plain admin accepts for a receiver who is not there: { id, reason }, logged for the owner
create or replace function handover_override(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); me uuid := current_person_id(); why text := nullif(trim(coalesce(p->>'reason', '')), '');
begin
  if h.status = 'accepted' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if not is_plain_admin() then raise exception 'ADMIN_ONLY (only an admin, not the owner, can accept for a missing receiver)'; end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to accept)', upper(h.status); end if;
  if why is null then raise exception 'REASON_REQUIRED (why the receiver cannot accept)'; end if;
  update handovers set status = 'accepted', done_at = p_at, done_by = me, reason = 'Admin override: ' || why where id = h.id returning * into h;
  insert into admin_overrides(id, site_id, kind, field, old_value, new_value, reason, at, person_id, device_id)
  values (coalesce(nullif(p->>'override_id', '')::uuid, gen_random_uuid()), h.site_id, 'handover_receipt', h.kind,
          jsonb_build_object('status', 'pending_receipt', 'to_person', h.to_person), jsonb_build_object('handover_id', h.id, 'ref_no', h.ref_no), why, p_at, me, (current_device()).id)
  on conflict (id) do nothing;
  perform handover_accepted(h);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted', 'override', true);
end $$;

-- undo an issue that never reached the receiver (reject by the receiver, or recall by the issuer): stock back with the issuer
create or replace function handover_undo(h handovers, p_note text, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare me uuid := current_person_id(); i laser_job_inputs; l dept_transfer_lines;
begin
  if h.kind = 'laser' then   -- same as a laser cancel (0063), without the supervisor right
    perform app_event('laser_cancelled');
    for i in select * from laser_job_inputs where job_id = h.id and status = 'pending' for update loop
      if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
      else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
      update laser_job_inputs set status = 'cancelled' where id = i.id;
    end loop;
    perform app_event(null);
    update laser_jobs set status = 'cancelled', cancel_reason = p_note where id = h.id;
    perform laser_back_to_batch(h.id);
  elsif h.kind = 'polish' then perform polish_cancel(jsonb_build_object('job_id', h.id, 'reason', p_note), p_at);
  elsif h.kind = 'owner' then perform owner_issue_cancel(jsonb_build_object('issue_id', h.id, 'reason', p_note), p_at);
  elsif h.kind = 'transfer' then
    perform app_event('transferred'); perform set_config('app.event_note', p_note, true);
    for l in select * from dept_transfer_lines where transfer_id = h.id loop
      if l.piece_type = 'seed' then update seeds set location_id = l.from_location_id where id = l.piece_id;
      elsif l.piece_type = 'block' then update blocks set location_id = l.from_location_id where id = l.piece_id;
      else update chocolates set location_id = l.from_location_id where id = l.piece_id; end if;
      insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, site_id, note, person_id, device_id, ref_table, ref_id)
      values (l.piece_type, l.piece_id, l.piece_no, 'transferred', p_at, l.weight, h.site_id, p_note, me, (current_device()).id, 'dept_transfers', h.id);
    end loop;
    perform app_event(null); perform set_config('app.event_note', '', true);
  elsif h.kind = 'vault' then
    update laser_job_inputs set vault_status = null where job_id = h.job_id and vault_status = 'pending';
  end if;
  -- laser_return / polish_return: nothing to undo; a rejected return stays with the sender (pieces held) until resent
end $$;

create or replace function handover_reject(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); me uuid := current_person_id(); why text := nullif(trim(coalesce(p->>'reason', '')), '');
begin
  if h.status = 'rejected' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to reject)', upper(h.status); end if;
  if h.to_person is distinct from me then
    raise exception 'ONLY_RECEIVER_CAN_REJECT (% must do it on their phone)', (select name from people where id = h.to_person); end if;
  if why is null then raise exception 'REASON_REQUIRED (what does not match)'; end if;
  update handovers set status = 'rejected', done_at = p_at, done_by = me, reason = why where id = h.id;
  perform handover_undo(h, 'Rejected by ' || (select name from people where id = me) || ': ' || why, p_at);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'rejected');
end $$;

-- the issuer takes it back before the receiver accepted: { id, reason? }
create or replace function handover_recall(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); me uuid := current_person_id();
begin
  if h.status = 'cancelled' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (only a waiting handover can be recalled)', upper(h.status); end if;
  if h.kind in ('laser_return', 'polish_return') then raise exception 'RETURN_CANNOT_BE_RECALLED (the receiver accepts or rejects it)'; end if;
  if h.from_person is distinct from me and not is_plain_admin() then raise exception 'ONLY_ISSUER_CAN_RECALL'; end if;
  update handovers set status = 'cancelled', done_at = p_at, done_by = me, reason = coalesce(nullif(trim(p->>'reason'), ''), 'Recalled') where id = h.id;
  perform handover_undo(h, 'Recalled by ' || (select name from people where id = me), p_at);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'cancelled');
end $$;

-- the sender of a rejected return sends it again (after fixing the mismatch): { id }
create or replace function handover_resend(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p);
begin
  if h.status = 'pending_receipt' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'rejected' or h.kind not in ('laser_return', 'polish_return') then raise exception 'ONLY_A_REJECTED_RETURN_CAN_BE_RESENT'; end if;
  update handovers set status = 'pending_receipt', sent_at = p_at, from_person = current_person_id(), done_at = null, done_by = null where id = h.id;
  return jsonb_build_object('id', h.id, 'status', 'pending_receipt');
end $$;

-- 3. returns + vault --------------------------------------------------------------------------------------------------------------
create or replace function handover_open_list(p_id uuid, p_site uuid, p_kind text, p_no text, p_to uuid, p_at timestamptz, p_job uuid, p_pieces jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_to is null or coalesce(jsonb_array_length(p_pieces), 0) = 0 then return; end if;
  perform handover_open(p_id, p_site, p_kind, p_no, p_to, p_at);
  update handovers set pieces = coalesce(pieces, '[]'::jsonb) || p_pieces, job_id = p_job where id = p_id;
end $$;

-- after a laser / polish receive: the lab issuer accepts the return (rows touched in this transaction = this receive)
create or replace function return_after(p_kind text, p jsonb, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare jid uuid := nullif(p->>'job_id', '')::uuid; lj laser_jobs; pj polish_jobs; pcs jsonb;
begin
  if jid is null then return; end if;
  if p_kind like 'laser.receive%' or p_kind = 'laser.output' then
    if p_kind = 'laser.output' and not exists (select 1 from jsonb_array_elements(coalesce(p->'splits', '[]'::jsonb)) s where coalesce(s->>'dest', 'lab') <> 'polish') then return; end if;
    select * into lj from laser_jobs where id = jid;
    if lj.issued_to_party is not null then return; end if;   -- outside party: exempt
    select jsonb_agg(jsonb_build_object('type', i.piece_type, 'id', i.piece_id, 'no', i.piece_no, 'input_id', i.id)) into pcs
      from laser_job_inputs i where i.job_id = jid and i.status = 'received' and i.updated_at >= now();
    perform handover_open_list(md5('laser_return' || jid || to_char(now(), 'YYYYMMDDHH24MISSUS'))::uuid, lj.site_id, 'laser_return', lj.job_no,
      coalesce(nullif(p->>'returned_to', '')::uuid, lj.issued_by), p_at, jid, pcs);
  elsif p_kind = 'polish.receive' then
    select * into pj from polish_jobs where id = jid;
    select jsonb_agg(jsonb_build_object('type', pp.piece_type, 'id', pp.piece_id, 'no', pp.piece_no, 'height', pp.height_after)) into pcs
      from polish_job_pieces pp where pp.job_id = jid;
    perform handover_open_list(md5('polish_return' || jid)::uuid, pj.site_id, 'polish_return', pj.job_no,
      coalesce(nullif(p->>'returned_to', '')::uuid, pj.issued_by), p_at, jid, pcs);
  end if;
end $$;

-- Laser busy: { id, job_id, to_person? } → unused pieces wait for the Lab Office admin
create or replace function vault_return(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare hid uuid := (p->>'id')::uuid; j laser_jobs; pcs jsonb; adm uuid;
begin
  if exists (select 1 from handovers where id = hid) then return jsonb_build_object('id', hid, 'already', true); end if;
  select * into j from laser_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_LASER_JOB'; end if;
  if j.status not in ('issued', 'partly_received') then raise exception 'LASER_JOB_NOT_OPEN'; end if;
  adm := coalesce(nullif(p->>'to_person', '')::uuid, (select id from people where role = 'admin' and not is_owner and active and deleted_at is null
    and (home_site_id = j.site_id or home_site_id is null) order by home_site_id nulls last, name limit 1));
  if adm is null then raise exception 'NO_LAB_OFFICE_ADMIN (no admin to receive it)'; end if;
  select jsonb_agg(jsonb_build_object('type', piece_type, 'id', piece_id, 'no', piece_no, 'weight', issue_weight, 'height', issue_height, 'input_id', id))
    into pcs from laser_job_inputs where job_id = j.id and status = 'pending' and vault_status is null;
  if pcs is null then raise exception 'NOTHING_UNUSED (every piece is received or already in the vault)'; end if;
  update laser_job_inputs set vault_status = 'pending' where job_id = j.id and status = 'pending' and vault_status is null;
  perform handover_open_list(hid, j.site_id, 'vault', j.job_no, adm, p_at, j.id, pcs);
  return jsonb_build_object('id', hid, 'pieces', jsonb_array_length(pcs));
end $$;

-- the laser takes its reserved pieces back from the vault (Laser PIN): { job_id }
create or replace function vault_withdraw(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update laser_job_inputs set vault_status = null where job_id = (p->>'job_id')::uuid and vault_status = 'in_vault' and status = 'pending';
  get diagnostics n = row_count;
  return jsonb_build_object('job_id', p->>'job_id', 'pieces', n);
end $$;

-- sync: 0131 + the new handover kinds and the return hook
create or replace function sync_apply(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare need text := sync_required_permission(p_kind); r jsonb;
begin
  if need is not null and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  perform station_guard(p_kind, p);
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); end if;
  if p_kind = 'laser.output' then r := laser_output(p, p_at); perform return_after(p_kind, p, p_at); return r; end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  perform pr3_after(p_kind, p, r);
  perform return_after(p_kind, p, p_at);
  return r;
end $$;
revoke all on function sync_apply(text, jsonb, timestamptz) from public, anon, authenticated;

-- my_handovers: pieces of returns / vault come from the list; issuers see their own waiting items (Recall)
create or replace function handover_list_pieces(h handovers) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg(handover_piece(e->>'type', (e->>'id')::uuid) || jsonb_strip_nulls(jsonb_build_object('no', e->>'no', 'type', e->>'type',
           'weight', (e->>'weight')::numeric, 'height', (e->>'height')::numeric)) order by e->>'no')
  from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e $$;

do $$ declare d text; n text;
begin
  d := pg_get_functiondef('my_handovers(uuid)'::regprocedure);
  if position('handover_list_pieces' in d) = 0 then
    n := replace(d, 'from owner_issue_pieces op where op.issue_id = h.id) end) j',
                    'from owner_issue_pieces op where op.issue_id = h.id) else handover_list_pieces(h) end, ''status'', h.status, ''reason'', h.reason, ''from_id'', h.from_person) j');
    n := replace(n, 'where h.status = ''pending_receipt'' and h.deleted_at',
                    'where (h.status = ''pending_receipt'' or (h.status = ''rejected'' and h.kind in (''laser_return'', ''polish_return'') and h.done_at > now() - interval ''14 days'')) and h.deleted_at');
    n := replace(n, 'when ''owner'' then (select ''For '' || pa.name',
                    'when ''laser_return'' then ''Back from laser'' when ''polish_return'' then ''Back from polish'' when ''vault'' then ''Unused stock to Lab Office Vault (reserved for laser)'' when ''owner'' then (select ''For '' || pa.name');
    if n = d then raise exception '0132: my_handovers not patched'; end if;
    execute n;
  end if;
end $$;

-- laser board: per open job, pieces waiting for / sitting in the Lab Office Vault ({ job_id: { pending, in_vault } })
create or replace function laser_snapshot() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_person_role()::text = 'polish' then raise exception 'NOT_ALLOWED (laser board: not the polish station)'; end if;
  return laser_snapshot_core() || jsonb_build_object(
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'caps', caps, 'note', note) order by sort_order) from laser_machines where active), '[]'::jsonb),
    'vault', coalesce((select jsonb_object_agg(job_id, jsonb_build_object('pending', np, 'in_vault', nv)) from (
      select i.job_id, count(*) filter (where i.vault_status = 'pending') np, count(*) filter (where i.vault_status = 'in_vault') nv
      from laser_job_inputs i join laser_jobs j on j.id = i.job_id
      where i.vault_status is not null and i.status = 'pending' and j.site_id = any(array(select visible_site_ids())) group by i.job_id) v), '{}'::jsonb),
    'vault_admins', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from people where role = 'admin' and not is_owner and active and deleted_at is null), '[]'::jsonb));
end $$;

-- 4. custody zones -----------------------------------------------------------------------------------------------------------------
create or replace function piece_ct(p_type text, p_id uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case p_type when 'seed' then (select weight from seeds where id = p_id) when 'block' then (select weight from blocks where id = p_id)
    else (select coalesce(current_weight, weight) from chocolates where id = p_id) end $$;

-- { zones: [{zone 1..4, name, pcs, ct, subs: [{sub, pcs, ct}]}], items (only for p_zone): [{zone, sub, type, id, no, ct, height, machine, run, note}] }
create or replace function stock_zones(p_zone int default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  with sites as (select visible_site_ids() sid),
  held as (select (e->>'id')::uuid id, h.kind, h.status, (select name from people where id = h.to_person) who
           from handovers h, jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e
           where h.status in ('pending_receipt', 'rejected') and h.kind in ('laser_return', 'polish_return') and h.site_id in (select sid from sites)),
  sent as (select h.id, (select name from people where id = h.to_person) who from handovers h where h.status = 'pending_receipt' and h.kind in ('laser', 'polish')
           and h.site_id in (select sid from sites)),
  cell_hold as (select coalesce(bc.seed_id, bc.block_id) id, case when bc.seed_id is not null then 'seed' else 'block' end t,
                       coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)) no
                from batch_cells bc join batches b on b.id = bc.batch_id where bc.held_at_cycle is not null and bc.released_at is null and b.site_id in (select sid from sites)),
  items as (
    -- (1) Lab Office Vault
    select 1 z, 'Available stock' sub, 'seed' t, s.id, s.seed_no no, s.weight ct, s.height h, null::text note from seeds s
      where s.status = 'available' and s.deleted_at is null and s.site_id in (select sid from sites) and s.id not in (select id from held) and s.id not in (select id from cell_hold)
    union all select 1, 'Available stock', 'block', b.id, b.block_no, b.weight, b.height, null from blocks b
      where b.status = 'available' and b.deleted_at is null and b.site_id in (select sid from sites) and b.id not in (select id from held) and b.id not in (select id from cell_hold)
    union all select 1, 'Hold box', c.t, c.id, c.no, piece_ct(c.t, c.id), null, null from cell_hold c
    union all select 1, 'Final stock', 'block', b.id, b.block_no, b.weight, b.height, null from blocks b
      where b.status = 'finished' and b.deleted_at is null and b.site_id in (select sid from sites)
    union all select 1, 'Reserved for Laser', i.piece_type, i.piece_id, i.piece_no, i.issue_weight, i.issue_height, j.job_no from laser_job_inputs i join laser_jobs j on j.id = i.job_id
      where i.status = 'pending' and i.vault_status = 'in_vault' and j.site_id in (select sid from sites)
    union all select 1, 'Sent · waiting for ' || coalesce(se.who, 'receiver'), i.piece_type, i.piece_id, i.piece_no, i.issue_weight, i.issue_height, j.job_no
      from laser_job_inputs i join laser_jobs j on j.id = i.job_id join sent se on se.id = j.id where i.status = 'pending'
    union all select 1, 'Sent · waiting for ' || coalesce(se.who, 'receiver'), pp.piece_type, pp.piece_id, pp.piece_no, piece_ct(pp.piece_type, pp.piece_id), pp.height_before, j.job_no
      from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id join sent se on se.id = j.id where j.status = 'issued'
    -- (2) Lab Floor
    union all select 2, case when b.status = 'growing' then 'Growing in reactors' else 'Layout / Loading' end, 'batch', b.id, b.batch_no,
      case when b.status = 'growing' then batch_weight_now(b.id) else b.total_weight end, null, (select code from machines where id = b.machine_id)
      from batches b where b.status in ('loaded', 'growing') and b.deleted_at is null and b.site_id in (select sid from sites)
    union all select 2, 'Post-cycle result & PE15', 'chocolate', c.id, c.chocolate_no, coalesce(c.current_weight, c.weight), c.height, null from chocolates c
      where c.status = 'available' and c.deleted_at is null and c.site_id in (select sid from sites)
    -- (3) At Laser (accepted, or no handover); returns not yet accepted by the lab
    union all select 3, coalesce(m.code || ' ' || m.name, case when j.issued_to_party is not null then 'Outside party' else 'No machine' end), i.piece_type, i.piece_id, i.piece_no,
      i.issue_weight, i.issue_height, j.job_no from laser_job_inputs i join laser_jobs j on j.id = i.job_id left join laser_machines m on m.id = j.machine_id
      where i.status = 'pending' and i.vault_status is distinct from 'in_vault' and j.status in ('issued', 'partly_received') and j.deleted_at is null
        and j.site_id in (select sid from sites) and j.id not in (select id from sent)
    union all select case when hd.kind = 'laser_return' then 3 else 4 end, case when hd.status = 'rejected' then 'Return rejected' else 'Return · waiting for ' || coalesce(hd.who, 'lab') end,
      coalesce((select 'seed' from seeds where id = hd.id), (select 'block' from blocks where id = hd.id), 'chocolate'), hd.id,
      coalesce((select seed_no from seeds where id = hd.id), (select block_no from blocks where id = hd.id), (select chocolate_no from chocolates where id = hd.id)),
      piece_ct(coalesce((select 'seed' from seeds where id = hd.id), (select 'block' from blocks where id = hd.id), 'chocolate'), hd.id), null, null from held hd
    -- (4) At Polish
    union all select 4, coalesce(g.code || ' ' || g.name, 'Ghanti not set'), pp.piece_type, pp.piece_id, pp.piece_no, piece_ct(pp.piece_type, pp.piece_id), pp.height_before, j.job_no
      from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id left join polish_ghantis g on g.id = j.ghanti_id
      where j.status = 'issued' and j.deleted_at is null and j.site_id in (select sid from sites) and j.id not in (select id from sent)
    union all select 4, 'Acid boiling', pp.piece_type, pp.piece_id, pp.piece_no, piece_ct(pp.piece_type, pp.piece_id), pp.height_after, j.job_no
      from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where j.acid_status = 'pending' and not pp.held and j.deleted_at is null and j.site_id in (select sid from sites)),
  -- a batch counts its pieces, everything else 1
  counted as (select it.*, case when it.t = 'batch' then coalesce((select total_pieces from batches where id = it.id), 0) else 1 end n from items it),
  subs as (select z, sub, sum(n)::int pcs, round(coalesce(sum(ct), 0), 2) ct from counted group by z, sub)
  select jsonb_build_object(
    'zones', (select jsonb_agg(jsonb_build_object('zone', zn.z, 'name', zn.name, 'pcs', coalesce((select sum(pcs) from subs where subs.z = zn.z), 0),
        'ct', coalesce((select sum(ct) from subs where subs.z = zn.z), 0),
        'subs', coalesce((select jsonb_agg(jsonb_build_object('sub', sub, 'pcs', pcs, 'ct', ct) order by sub) from subs where subs.z = zn.z), '[]'::jsonb)) order by zn.z)
      from (values (1, 'Lab Office Vault'), (2, 'Lab Floor'), (3, 'At Laser'), (4, 'At Polish')) zn(z, name)),
    'items', case when p_zone is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('zone', c.z, 'sub', c.sub, 'type', c.t, 'id', c.id, 'no', c.no,
        'ct', round(c.ct, 3), 'height', c.h, 'note', c.note, 'pcs', c.n) order by c.sub, c.no) from counted c where c.z = p_zone), '[]'::jsonb) end)
  into r;
  return r;
end $$;

-- 5. scan: where a label should open for the signed-in person
-- { type: seed|block|chocolate|batch|machine|packet, id, no, code?, batch_id?, handover_id?, laser_job_id?, polish_job_id? }
create or replace function scan_lookup(p_code text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := upper(trim(coalesce(p_code, ''))); me uuid := current_person_id(); t text; pid uuid; pno text; bat uuid; hid uuid; lj uuid; pj uuid;
begin
  if q = '' then return null; end if;
  select 'chocolate', id, chocolate_no, batch_id into t, pid, pno, bat from chocolates
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(chocolate_no) = q) limit 1;
  if pid is null then select 'block', id, block_no into t, pid, pno from blocks
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(block_no) = q) limit 1; end if;
  if pid is null then select 'seed', id, seed_no into t, pid, pno from seeds
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(seed_no) = q) limit 1; end if;
  if pid is null then select 'batch', id, batch_no, id into t, pid, pno, bat from batches
    where site_id in (select visible_site_ids()) and deleted_at is null and upper(batch_no) = q limit 1; end if;
  if pid is null then select 'machine', id, code into t, pid, pno from machines
    where site_id in (select visible_site_ids()) and deleted_at is null and upper(code) = q limit 1;
    if pid is not null then return jsonb_build_object('type', t, 'id', pid, 'no', pno, 'code', pno); end if; end if;
  if pid is null then select 'packet', id, box_no into t, pid, pno from storage_boxes
    where site_id in (select visible_site_ids()) and upper(box_no) = q limit 1;
    if pid is not null then return jsonb_build_object('type', t, 'id', pid, 'no', pno); end if; end if;
  if pid is null then return null; end if;
  -- open laser / polish job holding it (or the batch)
  select i.job_id into lj from laser_job_inputs i join laser_jobs j on j.id = i.job_id
    where i.status = 'pending' and j.status in ('issued', 'partly_received') and (i.piece_id = pid or j.batch_id = pid) limit 1;
  select pp.job_id into pj from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id
    where j.status = 'issued' and (pp.piece_id = pid or j.batch_id = pid) limit 1;
  -- a handover waiting for ME that holds it
  select h.id into hid from handovers h where h.status = 'pending_receipt' and h.to_person = me
    and (h.id in (lj, pj) or h.pieces @> jsonb_build_array(jsonb_build_object('id', pid))
      or exists (select 1 from dept_transfer_lines l where l.transfer_id = h.id and l.piece_id = pid)
      or exists (select 1 from owner_issue_pieces op where op.issue_id = h.id and op.piece_id = pid)) limit 1;
  return jsonb_strip_nulls(jsonb_build_object('type', t, 'id', pid, 'no', pno, 'batch_id', bat, 'handover_id', hid, 'laser_job_id', lj, 'polish_job_id', pj));
end $$;

do $$ declare f text; begin
  foreach f in array array['handover_get(jsonb)', 'handover_accepted(handovers)', 'handover_confirm(jsonb, timestamptz)', 'handover_override(jsonb, timestamptz)',
      'handover_undo(handovers, text, timestamptz)', 'handover_reject(jsonb, timestamptz)', 'handover_recall(jsonb, timestamptz)', 'handover_resend(jsonb, timestamptz)',
      'handover_open_list(uuid, uuid, text, text, uuid, timestamptz, uuid, jsonb)', 'return_after(text, jsonb, timestamptz)', 'vault_return(jsonb, timestamptz)',
      'vault_withdraw(jsonb, timestamptz)', 'handover_guard_piece(uuid, uuid)', 'handover_list_pieces(handovers)', 'piece_ct(text, uuid)', 'handover_start(uuid, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
revoke all on function stock_zones(int), scan_lookup(text) from public, anon;
grant execute on function stock_zones(int), scan_lookup(text) to authenticated;

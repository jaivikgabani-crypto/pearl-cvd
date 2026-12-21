-- 21-12-2026 hygiene after the Laser/Polish live sync (owner request, one transaction).
-- 1. Lot D (P1071 PE26 DEC01-26): the 31 pre-slice blocks → consumed (sliced via LJ/0034 into the 52 seeds of PJ/0018).
--    blocks has no notes column: the note goes on each block's piece event (piece_events.note, event 'sliced').
-- 2. PJ/0015–PJ/0020 pending handovers: sender = Deenanath (matches polish_jobs.issued_by).
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  bD    uuid := '0784e812-313d-4ef1-ae8f-b8c8a3e8ea2f';   -- P1071
  deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  satya uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  jobs  text[] := array['PJ/0015','PJ/0016','PJ/0017','PJ/0018','PJ/0019','PJ/0020'];
  n int;
begin
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = bD and k.status = 'in_batch' and k.deleted_at is null) <> 31
    then raise exception 'P1071 does not have 31 in_batch blocks'; end if;
  if (select count(*) from handovers h join polish_jobs pj on pj.id = h.id where pj.job_no = any(jobs) and h.status = 'pending_receipt' and h.to_person = satya) <> 6
    then raise exception 'PJ/0015-0020 handovers are not 6 pending to Satyaban'; end if;

  perform app_event('sliced');
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: Sliced via LJ/0034 into 52 seeds for PJ/0018', true);
  update blocks k set status = 'consumed'
    from batch_cells bc where bc.batch_id = bD and bc.block_id = k.id and k.status = 'in_batch' and k.deleted_at is null;
  get diagnostics n = row_count;
  if n <> 31 then raise exception 'consumed % blocks, expected 31', n; end if;
  perform app_event(null);
  perform set_config('app.event_note', '', true);

  update handovers h set from_person = deena
    from polish_jobs pj where pj.id = h.id and pj.job_no = any(jobs) and h.status = 'pending_receipt';
  get diagnostics n = row_count;
  if n <> 6 then raise exception 'updated % handovers, expected 6', n; end if;
end $$;
commit;

-- 25-12-2026: MT/0012 on PE02 closed at 25-12-2026 00:00 IST (owner confirmation), with the app's own maintenance_end, as MT/0003:
-- ticket gets ended_at / ended_by / end_note, PE02 goes down -> prep_needed (the cleaning checklist comes before 'available').
-- The unfinished 20-12 checklist (1 step) does not block this and is untouched. No cycle, no batch, no other machine or ticket. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe02 uuid := '3a06afec-488f-4afa-b999-194f1530ee14';
  v_at timestamptz := '2026-12-25 00:00:00+05:30';
  v_note text := 'CUTOVER_BACKLOG · Vacuum issue cleared; machine idle as of 25-12-2026 00:00 IST (per owner confirmation).';
  mid uuid; res jsonb; logs bigint; mnt text; mst text; mac text; bat text; cel text; cyc text; chk text;
begin
  -- guards
  select id into mid from machine_maintenance where mt_no = 'MT/0012' and machine_id = pe02 and ended_at is null and deleted_at is null;
  if mid is null then raise exception 'MT/0012 is not open on PE02'; end if;
  if (select state::text from machine_state where machine_id = pe02) <> 'down' then raise exception 'PE02 is not down'; end if;
  if exists (select 1 from machine_state_log where machine_id = pe02 and at > v_at) then raise exception 'PE02 has a later state change'; end if;
  logs := (select count(*) from machine_state_log where machine_id = pe02);
  mnt := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machine_maintenance x where x.id <> mid);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x where x.machine_id <> pe02);
  mac := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x);
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  chk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x);

  res := maintenance_end(jsonb_build_object('maintenance_id', mid, 'machine_id', pe02, 'note', v_note), v_at);

  -- checks before commit
  if res->>'mt_no' is distinct from 'MT/0012' or res ? 'already' then raise exception 'unexpected result %', res; end if;
  if (select count(*) from machine_maintenance where id = mid and ended_at = v_at and end_note = v_note and ended_by = '125e995b-e3e8-4f56-877c-fc230383d452') <> 1 then raise exception 'MT/0012 not closed as asked'; end if;
  if (select count(*) from machine_state where machine_id = pe02 and state::text = 'prep_needed' and since = v_at and down_reason is null and batch_id is null and cycle_id is null) <> 1 then raise exception 'PE02 state is wrong'; end if;
  if (select count(*) from machine_state_log where machine_id = pe02) <> logs + 1 then raise exception 'not exactly 1 state change'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machine_maintenance x where x.id <> mid) is distinct from mnt then raise exception 'another ticket changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x where x.machine_id <> pe02) is distinct from mst then raise exception 'another machine changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x) is distinct from mac then raise exception 'a machine row changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x) is distinct from chk then raise exception 'a checklist changed'; end if;
end $$;
commit;

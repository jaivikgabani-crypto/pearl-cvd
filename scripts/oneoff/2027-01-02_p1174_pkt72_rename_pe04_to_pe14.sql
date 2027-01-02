-- One-off CUTOVER_BACKLOG, 02-01-2027 (owner): P1174 and its packet PKT-72 (BOX-5) are called PE14 AUG-02-26, not PE04 AUG-02-26.
-- Names only: the batch stays on no machine, C1 + C2 stay on PE13 and C3 on PE14. The run name on its 3 cycles changes too, the app prints from it.
-- Dry run first, then committed once. It refuses to run twice.
BEGIN isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare b uuid := '57c56e1f-1b7a-4015-b2c7-df8aba3adc45'; pk uuid := 'ba5a7112-9b82-4171-80e1-25ecf8228665'; pe04 uuid := 'a1456e10-cd96-4702-b075-174b387bc273'; pe14 uuid := 'd2def1b3-a527-44ea-a6a9-01aeb1856dcf'; tb text; q text := ''; snap text; snap2 text; n int;
begin
  set local lock_timeout = '10s';
  -- everything that must not move; of P1174, PKT-72 and its 3 cycles only the named columns may
  foreach tb in array array['batch_cells','blocks','seeds','chocolates','machine_state','box_manifest','batch_continuations','laser_jobs','polish_jobs','readings','handovers','cycle_stages','weighed_lots','weighed_lot_pieces'] loop
    q := q||format('(select md5(string_agg(to_jsonb(x)::text, '''' order by to_jsonb(x)::text)) from %I x),', tb); end loop;
  q := 'select concat_ws(''|'','||q||format($q$(select md5(string_agg(case when id=%1$L then (to_jsonb(x)-'{ident_machine_id,notes,updated_at,updated_by,device_id}'::text[])::text else to_jsonb(x)::text end,'' order by id)) from batches x), (select md5(string_agg(case when batch_id=%1$L then (to_jsonb(x)-'{run_no,updated_at,updated_by,device_id}'::text[])::text else to_jsonb(x)::text end,'' order by id)) from cycles x), (select md5(string_agg(case when id=%2$L then (to_jsonb(x)-'{name,note,device_id}'::text[])::text else to_jsonb(x)::text end,'' order by id)) from storage_boxes x))$q$, b, pk);
  execute q into snap;

  update batches set ident_machine_id=pe14, notes=replace(notes,'Origin PE04/PE13/PE14 AUG-02-26','Origin PE14 AUG-02-26 (C1 + C2 ran on PE13, C3 on PE14)') where id=b and batch_no='P1174' and ident_machine_id=pe04 and ident_run='AUG-02-26' and machine_id is null and notes like '%Origin PE04/PE13/PE14 AUG-02-26%';
  get diagnostics n = row_count; if n<>1 then raise exception 'P1174 is not as expected'; end if;
  update storage_boxes set name='PE14 AUG-02-26 · next C4 (7 pcs)', note=replace(note,'PE04/PE13/PE14 AUG-02-26','PE14 AUG-02-26') where id=pk and box_no='PKT-72' and name='PE04 AUG-02-26 · next C4 (7 pcs)';
  get diagnostics n = row_count; if n<>1 then raise exception 'PKT-72 is not as expected'; end if;
  -- the run name only: the app reads it for the printed name (else PE14/PE04)
  update cycles set run_no='PE14/AUG-02-26' where batch_id=b and run_no='PE04/AUG-02-26' and deleted_at is null;
  get diagnostics n = row_count; if n<>3 then raise exception 'cycles %', n; end if;

  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  if (select string_agg(m.code,',' order by c.cycle_no) from cycles c join machines m on m.id=c.machine_id where c.batch_id=b) is distinct from 'PE13,PE13,PE14' or exists (select 1 from machine_state where batch_id=b) or batch_ident(b) is distinct from 'PE14 AUG-02-26' or batch_last_name_json(b) is distinct from '{"machine":"PE14","run":"PE14/AUG-02-26"}'::jsonb then raise exception 'CHECK names %', batch_last_name_json(b); end if;
  if exists (select 1 from batches x where id=b and to_jsonb(x)::text ~ 'PE04') or exists (select 1 from cycles x where batch_id=b and to_jsonb(x)::text ~ 'PE04') or exists (select 1 from storage_boxes x where id=pk and to_jsonb(x)::text ~ 'PE04') then raise exception 'CHECK PE04 left'; end if;
  if (select count(*)||','||round(sum(weight),3)||','||round(avg(height),2) from blocks where box_id=pk and status='in_batch')<>'7,58.080,1.74' or (select in_box_id from storage_boxes where id=pk)<>'653a662a-0f6d-4a6d-bdd0-cebca387ee7b' then raise exception 'CHECK packet'; end if;
end $$;
COMMIT;

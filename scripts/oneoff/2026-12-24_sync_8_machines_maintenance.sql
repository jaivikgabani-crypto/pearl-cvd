-- 24-12-2026: the 8 machines on the 24-12 maintenance list all 'down' with one open MT record each; stale 14-17 Dec records closed.
-- PE02 (MT/0012), PE07 (MT/0010), PE17 (MT/0011) untouched. PE04/14/21/29/30: maintenance_end (machine not down -> record only) then maintenance_start.
-- MT/0004 (PE12, operational P1152 C1) and MT/0006 (PE15, prep_needed) closed with maintenance_end: machine state unchanged.
-- No cycle, batch or laser / polish job touched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  t_at timestamptz := '2026-12-24 14:45:00+05:30';
  r record; untouched_before text; pe12_before text; pe15_before text; cyc_before text; bat_before text; laser_before text; polish_before text;
begin
  -- ── guards ──
  if (select string_agg(mm.mt_no || ':' || m.code, ',' order by mm.mt_no) from machine_maintenance mm join machines m on m.id = mm.machine_id
       where mm.ended_at is null and mm.deleted_at is null)
     <> 'MT/0001:PE21,MT/0004:PE12,MT/0005:PE14,MT/0006:PE15,MT/0007:PE29,MT/0008:PE30,MT/0009:PE04,MT/0010:PE07,MT/0011:PE17,MT/0012:PE02'
     then raise exception 'open maintenance records changed'; end if;
  if (select string_agg(m.code || ':' || ms.state, ',' order by m.code) from machine_state ms join machines m on m.id = ms.machine_id where m.code in ('PE04','PE14','PE21','PE29','PE30'))
     <> 'PE04:prep_needed,PE14:prep_needed,PE21:prep_needed,PE29:prep_needed,PE30:prep_needed' then raise exception 'PE04/14/21/29/30 not all prep_needed'; end if;
  if (select ms.state::text || ':' || b.batch_no || ':' || c.cycle_no || ':' || c.status from machine_state ms join machines m on m.id = ms.machine_id
        join batches b on b.id = ms.batch_id join cycles c on c.id = ms.cycle_id where m.code = 'PE12') <> 'operational:P1152:1:running' then raise exception 'PE12 not running P1152 C1'; end if;
  if (select ms.state::text from machine_state ms join machines m on m.id = ms.machine_id where m.code = 'PE15') <> 'prep_needed' then raise exception 'PE15 not prep_needed'; end if;
  select string_agg(to_jsonb(ms)::text || (select to_jsonb(mm)::text from machine_maintenance mm where mm.machine_id = ms.machine_id and mm.ended_at is null), '' order by ms.machine_id)
    into untouched_before from machine_state ms join machines m on m.id = ms.machine_id where m.code in ('PE02','PE07','PE17');
  select to_jsonb(ms)::text into pe12_before from machine_state ms join machines m on m.id = ms.machine_id where m.code = 'PE12';
  select to_jsonb(ms)::text into pe15_before from machine_state ms join machines m on m.id = ms.machine_id where m.code = 'PE15';
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into cyc_before from cycles c;
  select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) into bat_before from batches b;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ── 2. close the stale record, open today's issue ──
  for r in select * from (values
      ('PE04', 'MT/0009', 'vacuum', 'Vacuum Holding Issue'),
      ('PE14', 'MT/0005', 'power',  'Power Supply & Head (Switched PE15 & PE23)'),
      ('PE21', 'MT/0001', 'power',  'Power Supply'),
      ('PE29', 'MT/0007', 'power',  'Power Supply, Head, Pump'),
      ('PE30', 'MT/0008', 'power',  'Power Supply, Head (Switched PE12, PE06)')) v(code, mt, rc, reason) loop
    perform maintenance_end(jsonb_build_object('maintenance_id', (select id from machine_maintenance where mt_no = r.mt),
              'note', 'Closed stale 14-17 Dec cutover record; re-opened with 24-12 maintenance issue'), t_at);
    perform maintenance_start(jsonb_build_object('machine_id', (select id from machines where code = r.code), 'reason_code', r.rc, 'reason', r.reason), t_at);
  end loop;

  -- ── 3. close the 2 orphaned records (machine state stays) ──
  for r in select * from (values ('MT/0004'), ('MT/0006')) v(mt) loop
    perform maintenance_end(jsonb_build_object('maintenance_id', (select id from machine_maintenance where mt_no = r.mt),
              'note', 'Closed stale 17 Dec cutover record; machine not under maintenance'), t_at);
  end loop;

  -- ── checks before commit ──
  if (select string_agg(m.code, ',' order by m.code) from machine_state ms join machines m on m.id = ms.machine_id where ms.state = 'down')
     <> 'PE02,PE04,PE07,PE14,PE17,PE21,PE29,PE30' then raise exception 'down machines are %', (select string_agg(m.code, ',' order by m.code) from machine_state ms join machines m on m.id = ms.machine_id where ms.state = 'down'); end if;
  if (select string_agg(m.code, ',' order by m.code) from machine_maintenance mm join machines m on m.id = mm.machine_id where mm.ended_at is null and mm.deleted_at is null)
     <> 'PE02,PE04,PE07,PE14,PE17,PE21,PE29,PE30' then raise exception 'open records are not the 8'; end if;
  if (select count(*) from machine_maintenance where mt_no in ('MT/0001','MT/0004','MT/0005','MT/0006','MT/0007','MT/0008','MT/0009') and ended_at is null) <> 0 then raise exception 'stale record still open'; end if;
  if (select string_agg(to_jsonb(ms)::text || (select to_jsonb(mm)::text from machine_maintenance mm where mm.machine_id = ms.machine_id and mm.ended_at is null), '' order by ms.machine_id)
        from machine_state ms join machines m on m.id = ms.machine_id where m.code in ('PE02','PE07','PE17')) is distinct from untouched_before then raise exception 'PE02/07/17 changed'; end if;
  if (select to_jsonb(ms)::text from machine_state ms join machines m on m.id = ms.machine_id where m.code = 'PE12') is distinct from pe12_before then raise exception 'PE12 state changed'; end if;
  if (select to_jsonb(ms)::text from machine_state ms join machines m on m.id = ms.machine_id where m.code = 'PE15') is distinct from pe15_before then raise exception 'PE15 state changed'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c) is distinct from cyc_before then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) from batches b) is distinct from bat_before then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;

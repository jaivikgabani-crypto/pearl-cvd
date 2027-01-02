-- One-off, 02-01-2027 (owner, 09:18 IST): PE13 was started on P1076 by mistake at 01:01:37; the real run is P1155 Cycle 3 (sheet start 01:03).
-- The mistaken start is cancelled the way the app does it, its 5 prep logs move to C3, the 4 sheet readings go in. P1076 is back to 0 cycles, on no machine.
-- CH_1130 is in_machine (out of BOX-1): the app marks it consumed only when the cycle ends. C3's real molies are not linked: no single match, to be picked in the app.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  pe13 uuid := '24e503f7-b09f-4724-861b-79ce1fa39e26'; old uuid := 'b245c027-f1d1-4b20-83e9-a9ed719b451e'; bad uuid := '169a8f17-9010-4e21-b5b2-0af08a8ca3b8';
  bat uuid := 'c9d61a38-5d95-4c7d-b41a-b58f9679e2b9'; c2 uuid := 'e102b78d-66b7-42d7-8100-115474ee28e9'; c3 uuid := 'c3a1155e-0102-4027-8103-5a0e13dec026'; ch uuid := 'bdc8f2fc-8f35-4706-a045-9c81c64577ba';
  gopal uuid := '062c1929-d50e-4b95-b2fd-3dbe9705e3c0'; st4 uuid[] := array['a6a1c244-f57e-496a-8a07-491090507276','c512f5a6-8423-49ab-81fd-fff51f067f7d','816130d1-a6ec-4962-afdc-4bb12cac1708','e8a15967-1e17-4735-8b09-5c2c0316c570']::uuid[]; lk uuid := '0947b956-2624-41ac-bcfe-66328b9650cf';
  mol uuid[] := array['98faeb99-6fe1-476c-a137-dd3157989a50','e0739662-599e-465d-abaf-297188ef1b01']::uuid[]; t timestamptz := now(); s timestamptz := '2027-01-02 01:03:00+05:30'; chk uuid; h jsonb; q text; snap text; snap2 text; n int; rd jsonb; rid uuid; mine uuid[] := '{}';
  nr text := 'CUTOVER_BACKLOG: Mistakenly started on PE13 at 02-01 01:01:37 IST instead of P1155 C3; reverted 02-01-2027.';
  ns text := 'CUTOVER_BACKLOG: Sheet C3 (written 01 on paper) started 02-01 01:03 AM IST, moly 4mm Flat 80Ø / 4.0/0.5(45) 64Ø, recipe S-1, H2 500 sccm. Top note: ''No: Second Treatment Recipe in Hold 10 mints and shut Down Recip H2 - 850 sccm 5 minder Down H2''.';
  nm text := 'CUTOVER_BACKLOG: moved from P1076 C1 (wrong batch picked) to P1155 C3 on 02-01-2027.';
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id not in (%3$L,%4$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x where id<>%5$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from box_manifest x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x where machine_id<>%6$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where cycle_id is distinct from %4$L), (select md5(string_agg(to_jsonb(x)::text,'' order by cycle_id,cell_id)) from cycle_cell_heights x where cycle_id not in (%3$L,%4$L)),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x where cycle_id<>%4$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x where id<>all(%7$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x where id<>%8$L), (select md5(string_agg(to_jsonb(x)::text,'' order by cycle_id,position)) from cycle_molies x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by batch_id,position)) from batch_molies x where batch_id not in (%1$L,%2$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from molies x where id<>all(%9$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from photos x))$q$, old, bat, bad, c3, ch, pe13, st4, lk, mol);
  execute q into snap;

  -- guards
  select checklist_run_id into chk from machine_state where machine_id=pe13 and state='operational' and batch_id=old and cycle_id=bad for update;
  if chk is null or not exists (select 1 from checklist_runs where id=chk and status='completed') then raise exception 'PE13 changed'; end if;
  if (select array_agg(id) from cycles where machine_id=pe13 and status='running') is distinct from array[bad] or exists (select 1 from readings where cycle_id=bad) or exists (select 1 from readings where machine_id=pe13 and deleted_at is null and taken_at>'2027-01-01 18:30+00') then raise exception 'running cycle or readings changed'; end if;
  if (select count(*) from cycles where batch_id=old)<>1 or (select count(*) from cycle_stages where id=any(st4) and cycle_id=bad and batch_id=old)<>4 or (select count(*) from cycle_stages where cycle_id=bad)<>4 or (select count(*) from cycle_leak_tests where cycle_id=bad and id=lk and batch_id=old)<>1 or (select count(*) from cycle_leak_tests where cycle_id=bad)<>1 then raise exception 'P1076 or its logs changed'; end if;
  if exists (select 1 from cycle_stages where machine_id=pe13 and cycle_id is null and at>'2027-01-01 10:05+00') or exists (select 1 from cycle_leak_tests where machine_id=pe13 and cycle_id is null and phase='pre' and at>'2027-01-01 10:05+00') then raise exception 'another loose log on PE13'; end if;
  if (select batch_no||status||total_pieces||recipe_id from batches where id=bat) is distinct from 'P1155growing21f09ef71a-e3ba-4c1d-ad80-db0d526e5bbe' or (select count(*)||','||max(cycle_no) from cycles where batch_id=bat and status='completed' and deleted_at is null)<>'2,2' or (select output_weight||','||output_chocolate_id from cycles where id=c2)<>'83.795,'||ch or (select b.box_no||c.status from chocolates c join storage_boxes b on b.id=c.box_id where c.id=ch) is distinct from 'BOX-1available' then raise exception 'P1155 changed'; end if;
  h := batch_now_heights(bat);
  if (select count(*)||','||round(avg(value::numeric),2) from jsonb_each_text(h))<>'21,2.23' or batch_weight_now(bat)<>83.795 then raise exception 'P1155 start values'; end if;

  -- 1. cancel the mistaken start the way the app does; the five logs are loose for a moment
  update cycle_stages set cycle_id=null, batch_id=bat, note=concat_ws(' · ',note,nm||case when stage='chamber_load' then ' Molies in this log are the ones of P1076, the sheet says 80Ø / 64Ø.' else '' end) where id=any(st4);
  update cycle_leak_tests set cycle_id=null, batch_id=bat, note=concat_ws(' · ',note,nm) where id=lk;
  delete from cycle_cell_heights where cycle_id=bad;
  update cycles set status='cancelled', deleted_at=t, end_remark='Start cancelled: '||nr, cycle_no=-1 where id=bad;
  perform floor_set_state(pe13,'available',t,null,null,chk,'Start cancelled: '||nr);
  -- what that start had put on P1076 (machine, molies, holder) goes back; status stays growing (owner)
  update batches set machine_id=null, no_of_moly=null, holder_size=null, moly_stacking_text=null, notes=concat_ws(' | ',notes,nr) where id=old;
  delete from batch_molies where batch_id=old;
  update molies m set status=a.was from (select distinct on (row_id) row_id, before->>'status' was from audit_log where table_name='molies' and row_id=any(mol) and at=(select created_at from cycles where id=bad) order by row_id,id) a where m.id=a.row_id and m.status is distinct from a.was;

  -- 2. C3 of P1155, as floor_cycle_start_core does it for a whole chocolate
  update chocolates set status='in_machine' where id=ch;
  update batches set machine_id=pe13, moly_stacking_text='80*4(F) & 64*4*0.5(G45)' where id=bat;
  delete from batch_molies where batch_id=bat;   -- C2's molies (they stay on C2 in cycle_molies); the real C3 pieces are to be picked
  insert into cycles(id,batch_id,machine_id,site_id,cycle_no,run_no,input_type,input_chocolate_id,start_at,start_entered_at,late_start_reason,start_remark,started_by,started_by_name,weight_entering,avg_batch_height)
  select c3,bat,pe13,site_id,3,run_no,'chocolate',ch,s,t,'CUTOVER_BACKLOG: entered late, P1076 had been started by mistake',ns,gopal,'Gopal',83.795,2.23 from cycles where id=c2;
  insert into cycle_cell_heights(cycle_id,cell_id,start_height) select c3,id,(h->>cell_no::text)::numeric from batch_cells where batch_id=bat;
  perform floor_set_state(pe13,'operational',s,bat,c3,chk);

  -- 3. sheet readings
  for rd in select value from jsonb_array_elements('[{"at":"01:03","temp":829,"ref_power":144,"plenum":25,"h2":500,"x":"sign Gopal · S-1, H2 500 sccm"},{"at":"02:45","temp":882,"ref_power":144,"plenum":25},{"at":"04:54","temp":890,"ref_power":144,"plenum":28},{"at":"07:43","temp":931,"ref_power":120,"plenum":25}]'::jsonb) loop
    rid := gen_random_uuid(); mine := mine||rid;
    perform floor_reading_add((rd-'at'-'x')||jsonb_build_object('reading_id',rid,'machine_id',pe13,'record_type','hourly','power',7500,'chamber',100,'chamber_set',100,'plenum_set',24.87,'taken_at','2027-01-02T'||(rd->>'at')||':00+05:30','remark',concat_ws(' · ','CUTOVER_BACKLOG: sheet',rd->>'x')),t);
    if rd->>'at'='01:03' then update readings set created_by=gopal where id=rid; end if;
  end loop;

  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
  if (select array_agg(id) from cycles where machine_id=pe13 and status='running') is distinct from array[c3] or not exists (select 1 from machine_state where machine_id=pe13 and state='operational' and batch_id=bat and cycle_id=c3 and since=s) then raise exception 'CHECK PE13'; end if;
  if (select count(*) from cycle_stages where cycle_id=c3 and batch_id=bat)<>4 or (select count(*) from cycle_leak_tests where cycle_id=c3 and batch_id=bat)<>1 or (select count(*) from cycle_segments where cycle_id=c3 and start_at=s and end_at is null)<>1 or (select count(*)||','||round(avg(start_height),2) from cycle_cell_heights where cycle_id=c3)<>'21,2.23' then raise exception 'CHECK C3 logs/heights'; end if;
  if (select count(*)<>4 or sum(temp)<>3532 or sum(ref_power)<>552 or sum(plenum)<>103 or bool_or(source<>'from_sheet' or power<>7500 or chamber<>100 or plenum_set<>24.87 or cycle_id is distinct from c3) from readings where id=any(mine)) then raise exception 'CHECK readings'; end if;
  if (select status||coalesce(box_id::text,'-') from chocolates where id=ch)<>'in_machine-' then raise exception 'CHECK CH_1130'; end if;
  if not exists (select 1 from batches where id=old and status='growing' and machine_id is null and total_pieces=26 and total_weight=119.36) or exists (select 1 from cycles where batch_id=old and deleted_at is null) or (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=old and k.status='in_batch')<>26 or batch_weight_now(old) is distinct from 119.36 then raise exception 'CHECK P1076 % %', batch_weight_now(old), (select to_jsonb(x) from batches x where id=old); end if;
  if (floor_batch_json(bat)->>'total_pieces')::int<>21 or floor_snapshot() is null then raise exception 'CHECK app view'; end if;
end $$;
commit;

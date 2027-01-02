-- One-off, 02-01-2027 (owner, 09:31 IST): PE13 P1155 C3: the 01:02 start photo moves over from P1076's cancelled start; the 04:54 plenum is set 25 / actual 24.87.
-- That reading had set and actual stored the wrong way round (plenum 28, plenum_set 24.87), so both columns are written. The 01:03, 02:45 and 07:43 readings have the same swap and are not touched here.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bad uuid := '169a8f17-9010-4e21-b5b2-0af08a8ca3b8'; c3 uuid := 'c3a1155e-0102-4027-8103-5a0e13dec026'; ph uuid := 'b1034153-a15d-4813-baf1-7e1f2310e4df'; rd uuid := '8e1b37f0-c8ee-48b4-b4d3-9d8f07e3dea2'; n int; q text; snap text; snap2 text;
begin
  set local lock_timeout = '10s';
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from photos x where id<>%L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x where id<>%L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x))$q$, ph, rd);
  execute q into snap;
  -- guards
  if (select status from cycles where id=c3)<>'running' or (select status from cycles where id=bad)<>'cancelled' or (select array_agg(id) from photos where entity_id=bad and deleted_at is null) is distinct from array[ph] then raise exception 'cycles or photo changed'; end if;
  -- 1. the start photo
  update photos set entity_id=c3 where id=ph and entity_type='cycle' and entity_id=bad and kind='plotting' and deleted_at is null;
  get diagnostics n = row_count; if n<>1 then raise exception 'photo moved %', n; end if;
  -- 2. 04:54: set 25, actual 24.87
  update readings set plenum_set=25, plenum=24.87, remark=concat_ws(' · ',remark,'plenum set 28 corrected to 25 (owner 02-01-2027)') where id=rd and cycle_id=c3 and taken_at='2027-01-02 04:54+05:30' and plenum=28 and plenum_set=24.87 and deleted_at is null;
  get diagnostics n = row_count; if n<>1 then raise exception 'reading updated %', n; end if;
  -- checks before commit
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed'; end if;
  if exists (select 1 from photos where entity_id=bad) or (select count(*) from photos where entity_id=c3 and deleted_at is null)<>1 or (select height from blocks where block_no='B20732')<>2.15 then raise exception 'CHECK'; end if;
end $$;
commit;

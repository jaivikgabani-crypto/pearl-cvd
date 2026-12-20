-- Phase 2 (owner 20-12-2026): BOX-1 "Hold for laser" = Hold_for_Laser_Stock_Cleaned.xlsx (66 lots, 1,697 pcs, 12,877.205 ct).
-- Needs 0135 (box_manifest). One transaction; every changed / removed row is copied to schema stock_archive_20261220 first.
--  · a sheet row already in the app (Kodllin or app record): kept, put in BOX-1, named as on the sheet (batch ident = M/C + Lot).
--    Kodllin rows keep their Kodllin weights (master); app-only rows take the sheet's pcs / ct / avg H / SD date.
--  · a sheet row not in the app: made as old stock (batch + completed cycle on M/C ended on SD date + N blocks + chocolate).
--  · BLOCK rows: the chocolate is separated into a packet (PKT-n inside BOX-1, named PK · PE##-MMMNN) holding its N blocks
--    (B · PE##-MMMNN · 01–NN in box_manifest; ct shared evenly, H = avg H). App-only rows reuse the batch's own blocks.
--  · anything else in BOX-1: app-only guesses archived + hidden; Kodllin ones taken out of the box only.
create temp table _s(sr int, kind text, mc text, lot text, code text, pcs int, ct numeric, sd date, avg_h numeric, size text, tag text, choc_no text) on commit drop;
insert into _s values
(1,'chocolate','PE10','OCT01-26','CH · PE10-OCT01',8,180.4,'2026-10-27',3.78,'20x20',null,'CH_1008'),
(2,'chocolate','PE10','APR03-26','CH · PE10-APR03',7,240.165,'2026-10-17',4.8,'20x20',null,'CH_1019'),
(3,'chocolate','PE03','PE04/AUG01-26','CH · PE03-PE04/AUG01',30,226.91,'2026-12-16',4.66,'10x10',null,null),
(4,'chocolate','PE05','AUG01-26','CH · PE05-AUG01',30,181.48,'2026-11-19',4.57,'10x10',null,'CH_1022'),
(5,'chocolate','PE07','JUN03-26','CH · PE07-JUN03',28,277.99,'2026-09-16',5.65,'10x10',null,'CH_1023'),
(6,'chocolate','PE07','PE06/JUL01-26','CH · PE07-PE06/JUL01',26,168.735,'2026-09-01',5.16,'10x10','YELLOW','CH_1024'),
(7,'chocolate','PE07','PE16/PE25/JUL02-26','CH · PE07-PE16/PE25/JUL02',28,142.035,'2026-12-05',3.99,'10x10','YELLOW','CH_1025'),
(8,'chocolate','PE03','OCT01-26','CH · PE03-OCT01',45,186.96,'2026-11-07',3.41,'10x10',null,'CH_1028'),
(9,'packet','PE01','JUN02-26','PK · PE01-JUN02',6,128.575,'2026-11-09',4.24,'20x20',null,'CH_1035'),
(10,'packet','PE07','NOV01-26','PK · PE07-NOV01',32,60.7,'2026-11-11',1.24,'10x10',null,'CH_1037'),
(11,'chocolate','PE07','JUN02-26','CH · PE07-JUN02',34,297.695,'2026-12-17',6.24,'10x10',null,null),
(12,'chocolate','PE07','SEP01-26','CH · PE07-SEP01',36,204.135,'2026-11-16',4.72,'10x10',null,'CH_1042'),
(13,'chocolate','PE06','SEP01-26','CH · PE06-SEP01',30,148.15,'2026-11-13',4.51,'10x10',null,'CH_1048'),
(14,'chocolate','PE05','PE26/NOV01-26','CH · PE05-PE26/NOV01',30,132.01,'2026-12-05',3.23,'10x10',null,'CH_1059'),
(15,'chocolate','PE03','NOV01-26','CH · PE03-NOV01',34,124.56,'2026-12-09',2.45,'10x10',null,'CH_1077'),
(16,'chocolate','PE02','AUG02-26','CH · PE02-AUG02',26,167.27,'2026-12-10',4.45,'10x10',null,'CH_1075'),
(17,'chocolate','PE17','MAY01-26','CH · PE17-MAY01',7,171.64,'2026-11-17',4.95,'20x20',null,'CH_545'),
(18,'chocolate','PE17','SEP01-26','CH · PE17-SEP01',42,200.41,'2026-10-15',3.91,'10x10','YELLOW','CH_1004'),
(19,'chocolate','PE17','PE11/JUL01-26','CH · PE17-PE11/JUL01',6,182.54,'2026-09-06',4.72,'20x20',null,'CH_1005'),
(20,'chocolate','PE19','PE13/JUN01-26','CH · PE19-PE13/JUN01',28,332.76,'2026-12-01',7.34,'10x10','FINAL','CH_532'),
(21,'chocolate','PE20','SEP01-26','CH · PE20-SEP01',7,162.3,'2026-10-17',4.12,'20x20',null,'CH_1006'),
(22,'chocolate','PE20','PE26/SEP01-26','CH · PE20-PE26/SEP01',42,265.41,'2026-10-28',4.65,'10x10',null,null),
(23,'chocolate','PE14','PE11/APR01-26','CH · PE14-PE11/APR01',27,306.015,'2026-09-15',6.88,'10x10',null,'CH_1010'),
(24,'chocolate','PE14','APR01-26','CH · PE14-APR01',32,263.11,'2026-10-19',5.31,'10x10',null,'CH_1013'),
(25,'chocolate','PE18','PE11/JUN02-26','CH · PE18-PE11/JUN02',7,183.76,'2026-08-26',4.19,'20x20',null,'CH_1014'),
(26,'packet','PE12','JUN02-26','PK · PE12-JUN02',33,189.3,'2026-10-20',4.78,'10x10',null,'CH_1015'),
(27,'chocolate','PE18','APR02-26','CH · PE18-APR02',30,218.58,'2026-05-30',4.69,'10x10',null,'CH_322'),
(28,'chocolate','PE20','PE17/FEB01-26','CH · PE20-PE17/FEB01',9,239.3,'2026-04-29',4.76,'20x20',null,'CH_233'),
(29,'chocolate','PE20','AUG01-26','CH · PE20-AUG01',10,306.34,'2026-09-19',5.48,'20x20',null,'CH_1018'),
(30,'chocolate','PE19','MAY02-26','CH · PE19-MAY02',30,177.05,'2026-10-22',4.87,'10x10',null,'CH_1020'),
(31,'chocolate','PE17','PE14/NOV01-26','CH · PE17-PE14/NOV01',36,218.765,'2026-12-17',4.87,'10x10',null,null),
(32,'chocolate','PE16','SEP01-26','CH · PE16-SEP01',29,212.35,'2026-11-09',6.01,'10x10',null,'CH_1030'),
(33,'packet','PE13','JUL02-26','PK · PE13-JUL02',10,195.47,'2026-12-11',3.61,'20x20',null,'CH_1085'),
(34,'packet','PE12','MAY01-26','PK · PE12-MAY01',30,225.1,'2026-10-29',5.22,'10x10',null,'CH_1061'),
(35,'packet','PE12','EXP','PK · PE12-EXP',10,18.56,'2026-09-24',0.97,'10x10',null,'CH_1043'),
(36,'chocolate','PE11','NOV02-26','CH · PE11-NOV02',26,75.16,'2026-11-15',2.24,'10x10',null,'CH_1045'),
(37,'chocolate','PE13','SEP01-26','CH · PE13-SEP01',10,248.97,'2026-11-01',4.88,'20x20',null,'CH_1050'),
(38,'chocolate','PE12','PE21/OCT01-26','CH · PE12-PE21/OCT01',30,130.81,'2026-10-25',2.95,'10x10',null,'CH_1051'),
(39,'chocolate','PE18','SEP02-26','CH · PE18-SEP02',38,204.19,'2026-11-28',4.18,'10x10',null,'CH_526'),
(40,'chocolate','PE17','NOV01-26','CH · PE17-NOV01',32,260.77,'2026-12-08',4.56,'10x10',null,'CH_1052'),
(41,'chocolate','PE19','NOV01-26','CH · PE19-NOV01',36,200.58,'2026-11-17',3.32,'10x10',null,'CH_1054'),
(42,'chocolate','PE20','NOV01-26','CH · PE20-NOV01',28,181.4,'2026-12-06',3.41,'10x10',null,'CH_1058'),
(43,'chocolate','PE18','NOV01-26','CH · PE18-NOV01',33,198.58,'2026-12-14',4.32,'10x10',null,null),
(44,'chocolate','PE11','SEP01-26','CH · PE11-SEP01',18,296.325,'2026-12-10',5.85,'15x15',null,'CH_1082'),
(45,'chocolate','PE24','OCT01-26','CH · PE24-OCT01',32,179.09,'2026-10-24',3.41,'10x10',null,'CH_1007'),
(46,'chocolate','PE24','MAY01-26','CH · PE24-MAY01',28,221.88,'2026-10-29',5.64,'10x10',null,'CH_476'),
(47,'chocolate','PE22','PE26/PE08/PE30/SEP01-26','CH · PE22-PE26/PE08/PE30/SEP01',17,141.255,'2026-12-18',2.57,'15x15',null,null),
(48,'chocolate','PE24','MAY02-26','CH · PE24-MAY02',30,232.29,'2026-09-10',4.79,'10x10',null,'CH_1011'),
(49,'packet','PE26','AUG02-26','PK · PE26-AUG02',10,229.275,'2026-10-24',3.7,'20x20',null,'CH_1017'),
(50,'packet','PE28','SEP02-26','PK · PE28-SEP02',7,160.59,'2026-09-18',3.81,'20x20',null,'CH_486'),
(51,'chocolate','PE27','JUL02-26','CH · PE27-JUL02',34,221.21,'2026-12-01',4.44,'10x10',null,'CH_1027'),
(52,'chocolate','PE28','SEP01-26','CH · PE28-SEP01',8,90.51,'2026-12-05',2.19,'20x20',null,'CH_1029'),
(53,'chocolate','PE22','OCT01-26','CH · PE22-OCT01',36,156.63,'2026-11-20',3.83,'10x10',null,'CH_1031'),
(54,'chocolate','PE25','JUN03-26','CH · PE25-JUN03',29,238.58,'2026-11-10',5.48,'10x10',null,'CH_1032'),
(55,'chocolate','PE27','NOV01-26','CH · PE27-NOV01',36,118.51,'2026-11-10',2.22,'10x10',null,'CH_1033'),
(56,'chocolate','PE22','NOV02-26','CH · PE22-NOV02',30,213.25,'2026-12-09',4.56,'10x10',null,'CH_1076'),
(57,'chocolate','PE22','PE28/PE10/SEP01-26','CH · PE22-PE28/PE10/SEP01',15,144.855,'2026-10-31',2.84,'15x15',null,'CH_1038'),
(58,'packet','PE27','AUG01-26','PK · PE27-AUG01',10,284.4,'2026-12-05',5.05,'20x20',null,'CH_1041'),
(59,'chocolate','PE24','SEP01-26','CH · PE24-SEP01',30,164.06,'2026-11-15',4.22,'10x10','YELLOW','CH_1046'),
(60,'packet','PE23','NOV01-26','PK · PE23-NOV01',26,124.02,'2026-12-03',3.48,'10x10',null,'CH_1049'),
(61,'packet','PE24','JUL01-26','PK · PE24-JUL01',30,159.43,'2026-11-29',4.38,'10x10',null,'CH_525'),
(62,'packet','PE25','AUG02-26','PK · PE25-AUG02',61,276.11,'2026-11-16',4.05,'10x10',null,'CH_1053'),
(63,'chocolate','PE27','PE30/AUG02-26','CH · PE27-PE30/AUG02',16,216.035,'2026-12-16',4.99,'15x15',null,null),
(64,'chocolate','PE24','NOV02-26','CH · PE24-NOV02',36,148.37,'2026-12-11',2.63,'10x10',null,'CH_1084'),
(65,'chocolate','PE22','NOV03-26','CH · PE22-NOV03',34,180.15,'2026-12-03',3.38,'10x10',null,'CH_1060'),
(66,'chocolate','PE23','DEC01-26','CH · PE23-DEC01',36,243.39,'2026-12-18',4.34,'10x10',null,'CH_1090');
create schema if not exists stock_archive_20261220;
create temp table _ids on commit drop as
  select c.id choc, c.batch_id batch from chocolates c join storage_boxes b on b.id = c.box_id where b.box_no = 'BOX-1' and c.deleted_at is null
  union select c.id, c.batch_id from chocolates c join _s on _s.choc_no = c.chocolate_no;
create table stock_archive_20261220.chocolates as select * from chocolates where id in (select choc from _ids);
create table stock_archive_20261220.batches as select * from batches where id in (select batch from _ids);
create table stock_archive_20261220.cycles as select * from cycles where batch_id in (select batch from _ids);
create table stock_archive_20261220.batch_cells as select * from batch_cells where batch_id in (select batch from _ids);
create table stock_archive_20261220.blocks as select * from blocks where id in (select block_id from batch_cells where batch_id in (select batch from _ids));
create table stock_archive_20261220.storage_boxes as select * from storage_boxes;
do $$
declare s record; b1 storage_boxes; ch chocolates; m machines; kod boolean; bid uuid; cyid uuid; kid uuid; pk uuid; mid uuid; i int; n int;
  ended timestamptz; w numeric; cid uuid; key text; kids uuid[];
begin
  select * into b1 from storage_boxes where box_no = 'BOX-1';
  if (select count(*) from _s) <> 66 or (select sum(pcs) from _s) <> 1697 or (select sum(ct) from _s) <> 12877.205 then raise exception 'SHEET_TOTALS'; end if;
  for s in select * from _s order by sr loop
    select * into m from machines where code = s.mc and deleted_at is null;
    if m.id is null then raise exception 'UNKNOWN_MACHINE % (Sr %)', s.mc, s.sr; end if;
    ended := (s.sd + time '12:00') at time zone 'Asia/Kolkata';
    if s.choc_no is null then
      -- not in the app: old stock as it came out of its last cycle (same shape as old_chocolate_add, 0084)
      bid := gen_random_uuid(); cyid := gen_random_uuid(); cid := gen_random_uuid();
      insert into batches(id, batch_no, machine_id, site_id, start_type, notes, total_pieces, total_weight, loaded_at, status, former_nos, ident_machine_id, ident_run)
      values (bid, 'P' || next_number('batch_no'), null, b1.site_id, 'batch', 'Physical stock sheet 20-12-2026 · BOX-1 Sr ' || s.sr, s.pcs, 0, ended, 'growing', '[]'::jsonb, m.id, s.lot);
      for i in 1..s.pcs loop
        kid := gen_random_uuid();
        insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, location_id)
        select kid, 'B' || x.n, '3' || lpad(x.n::text, 9, '0'), b1.site_id, 1, false, 'in_batch', s.avg_h, b1.location_id from (select next_number('barcode_block') n offset 0) x;
        insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height) values (bid, i, (i - 1) / 10 + 1, (i - 1) % 10 + 1, 'block', kid, null);
      end loop;
      insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, end_remark, is_final, status, output_type, output_weight, avg_batch_height)
      values (cyid, bid, m.id, b1.site_id, 1, s.lot, 'batch', ended, now(), ended, now(), 'Physical stock sheet 20-12-2026 (no growth data)', false, 'completed', 'chocolate', s.ct, s.avg_h);
      insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status, location_id)
      select cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), b1.site_id, bid, cyid, s.ct, s.ct, s.avg_h, s.pcs, 'available', b1.location_id;
      update cycles set output_chocolate_id = cid where id = cyid;
      select * into ch from chocolates where id = cid; kod := false;
      update _s set choc_no = ch.chocolate_no where sr = s.sr;
    else
      select * into ch from chocolates where chocolate_no = s.choc_no and deleted_at is null;
      if ch.id is null then raise exception 'MISSING % (Sr %)', s.choc_no, s.sr; end if;
      if ch.status <> 'available' then raise exception 'NOT_AVAILABLE % % (Sr %)', s.choc_no, ch.status, s.sr; end if;
      kod := ch.kodllin_id is not null;
      update batches set ident_machine_id = m.id, ident_run = s.lot where id = ch.batch_id;
      if not kod then   -- app-only record: the sheet is the truth
        update chocolates set total_pieces = s.pcs, weight = s.ct, current_weight = s.ct, height = s.avg_h where id = ch.id;
        update cycles set end_at = ended, machine_id = m.id, output_weight = s.ct, avg_batch_height = s.avg_h where id = ch.origin_cycle_id and kodllin_id is null;
      end if;
    end if;
    if s.kind = 'chocolate' then
      update chocolates set box_id = b1.id, last_box_id = b1.id, location_id = b1.location_id where id = ch.id;
      insert into box_manifest(box_id, sr, kind, chocolate_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, tag, source)
      values (b1.id, s.sr, 'chocolate', ch.id, s.code, s.mc, s.lot, s.pcs, s.ct, s.avg_h, s.sd, s.size, s.tag, case when s.choc_no is null then 'sheet' when kod then 'kodllin' else 'app' end);
    else
      -- separated into a packet inside BOX-1
      pk := gen_random_uuid(); key := regexp_replace(s.code, '^PK · ', '');
      insert into storage_boxes(id, box_no, name, site_id, location_id, note, purpose, auto_fill, in_box_id, active)
      values (pk, 'PKT-' || next_number('packet_no'), s.code, b1.site_id, b1.location_id, 'BOX-1 Sr ' || s.sr || ' · physical stock sheet 20-12-2026', 'packet', false, b1.id, true);
      kids := case when kod then '{}'::uuid[] else array(select bc.block_id from batch_cells bc join blocks k on k.id = bc.block_id
                where bc.batch_id = ch.batch_id and k.deleted_at is null and k.status = 'in_batch' order by bc.cell_no) end;
      if cardinality(kids) not in (0, s.pcs) then raise exception 'BLOCK_COUNT % has % (Sr %)', s.choc_no, cardinality(kids), s.sr; end if;
      w := round(s.ct / s.pcs, 3);
      insert into box_manifest(id, box_id, sr, kind, chocolate_id, packet_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, tag, source)
      values (pk, b1.id, s.sr, 'packet', ch.id, pk, s.code, s.mc, s.lot, s.pcs, s.ct, s.avg_h, s.sd, s.size, s.tag, case when kod then 'kodllin' else 'app' end);
      for i in 1..s.pcs loop
        if cardinality(kids) = 0 then
          kid := gen_random_uuid();
          insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, location_id)
          select kid, 'B' || x.n, '3' || lpad(x.n::text, 9, '0'), b1.site_id, 1, false, 'finished', b1.location_id from (select next_number('barcode_block') n offset 0) x;
        else kid := kids[i]; end if;
        update blocks set chocolate_id = ch.id, status = 'finished', height = s.avg_h, box_id = pk, last_box_id = pk, location_id = b1.location_id,
               weight = case when i < s.pcs then w else s.ct - w * (s.pcs - 1) end where id = kid;
        insert into box_manifest(box_id, kind, parent_id, seq, chocolate_id, packet_id, block_id, code, machine, lot, pcs, ct, avg_h, size_group, source)
        values (b1.id, 'block', pk, i, ch.id, pk, kid, 'B · ' || key || ' · ' || lpad(i::text, 2, '0'), s.mc, s.lot, 1,
                case when i < s.pcs then w else s.ct - w * (s.pcs - 1) end, s.avg_h, s.size, case when kod then 'kodllin' else 'app' end);
      end loop;
      update chocolates set status = 'consumed', current_weight = 0, box_id = null, last_box_id = b1.id where id = ch.id;
      update cycles set output_type = 'pieces' where id = ch.origin_cycle_id and kodllin_id is null;
    end if;
  end loop;
  -- the rest of BOX-1 is not on the owner's list
  for ch in select c.* from chocolates c where c.box_id = b1.id and c.deleted_at is null and c.chocolate_no not in (select choc_no from _s) loop
    if ch.kodllin_id is not null or ch.chocolate_no in ('CH_1047','CH_1056','CH_1079') then
      update chocolates set box_id = null where id = ch.id;   -- Kodllin keeps it / on the laser sheet (owner 20-12-2026): not in BOX-1
    else
      if (select count(*) from cycles where batch_id = ch.batch_id and deleted_at is null) > 1 or (select count(*) from chocolates where batch_id = ch.batch_id and deleted_at is null) > 1
        then raise exception 'LEFTOVER_HAS_HISTORY %', ch.chocolate_no; end if;
      update chocolates set deleted_at = now(), box_id = null where id = ch.id;
      update cycles set deleted_at = now() where batch_id = ch.batch_id;
      update blocks set deleted_at = now() where id in (select block_id from batch_cells where batch_id = ch.batch_id);
      update batches set deleted_at = now() where id = ch.batch_id;
    end if;
  end loop;
  -- packets inside BOX-1 that are not on the list (PKT-1, CH_1073 test laser issue): kept, taken out of the box
  update storage_boxes p set in_box_id = null where p.in_box_id = b1.id and p.purpose = 'packet'
     and not exists (select 1 from box_manifest x where x.packet_id = p.id and x.deleted_at is null);
end $$;

-- Phase 2 (owner 20-12-2026): LASER + BOX-2 "Laser box (lab)" = Laser_Box_Stock_Cleaned.xlsx (13 lots, 388 pcs, 2,772.120 ct).
-- Run after 2026-12-20_box1_phase2.sql. Needs 0135 (box_manifest with place). One transaction; rows are copied to
-- stock_archive_20261220.*_laser first. All 13 lots are listed under BOX-2's manifest (the laser sheet, Sr 1–13), with
-- place = LASER (at the laser room, issued) / LASER BOX (in BOX-2, Lab office vault) / LAB (Sr 11, outside the laser).
--  · LASER lots not yet at the laser are issued (one facing job each, to the in-house operator of LJ/0034).
--  · Sr 5, 7, 10 were hidden by the BOX-1 run (they were not in BOX-1): restored from the archive.
--  · BLOCK rows Sr 4, 7: separated into packets inside BOX-2. Sr 11 = CH_1073's 8 blocks: PKT-1 is its packet
--    (3 in the lab: B22411, B22413, B22414); 5 are at the laser (LJ/0037 B22407, LJ/0043 B22408–10, B22412 in PKT-2) and stay.
--  · not on the sheet: the old test laser jobs (LJ/0025, 0029, 0039, 0040, 0041) are cancelled and their app-only
--    chocolates hidden. CH_1070 (BOX-2, not on the sheet) is left as it is until the owner confirms it.
create temp table _l(sr int, kind text, mc text, lot text, code text, pcs int, ct numeric, sd date, avg_h numeric, size text, place text, note text, choc_no text) on commit drop;
insert into _l values
(1,'chocolate','PE10','PE08/APR03-26','CH · PE10-PE08/APR03',10,266.98,'2026-09-14',5.25,'20x20','LASER',null,'CH_447'),
(2,'chocolate','PE25','SEP01-26','CH · PE25-SEP01',31,339.385,'2026-12-13',5.6,'15x15','LASER',null,null),
(3,'chocolate','PE24','NOV01-26','CH · PE24-NOV01',36,212.23,'2026-11-25',4.58,'10x10','LASER BOX',null,'CH_527'),
(4,'packet','PE02','AUG01-26','PK · PE02-AUG01',35,231.72,'2026-10-30',5.17,'10x10','LASER BOX','SEED REMOVE','CH_1071'),
(5,'chocolate','PE07','OCT01-26','CH · PE07-OCT01',41,210.53,'2026-11-08',3.87,'10x10','LASER',null,'CH_1047'),
(6,'chocolate','PE16','NOV02-26','CH · PE16-NOV02',31,69.71,'2026-12-14',1.67,'10x10','LASER',null,null),
(7,'packet','PE01','OCT01-26','PK · PE01-OCT01',34,292.425,'2026-12-04',5.06,'10x10','LASER BOX',null,'CH_1056'),
(8,'chocolate','PE08','OCT01-26','CH · PE08-OCT01',41,355.83,'2026-11-24',5.25,'10x10','LASER BOX',null,'CH_1072'),
(9,'chocolate','PE26','DEC01-26','CH · PE26-DEC01',31,148.86,'2026-12-09',3.48,'10x10','LASER','slicing','CH_1083'),
(10,'chocolate','PE09','NOV02-26','CH · PE09-NOV02',28,124.8,'2026-12-07',2.74,'10x10','LASER',null,'CH_1079'),
(11,'packet','PE04','MAY01-26','PK · PE04-MAY01',8,212.75,'2026-07-14',4.77,'20x20','LAB','OUT SIDE LASER CUR · slicing · 5pcs send','CH_1073'),
(12,'chocolate','PE06','DEC01-26','CH · PE06-DEC01',36,86.7,'2026-12-12',1.54,'10x10','LASER',null,'CH_577'),
(13,'chocolate','PE26','DEC02-26','CH · PE26-DEC02',26,220.2,'2026-12-17',4.7,'10x10','LASER','slicing',null);
create temp table _tj on commit drop as select id from laser_jobs where job_no in ('LJ/0025','LJ/0029','LJ/0039','LJ/0040','LJ/0041') and status = 'issued';
create temp table _ids on commit drop as
  select c.id choc, c.batch_id batch from chocolates c join _l on _l.choc_no = c.chocolate_no
  union select c.id, c.batch_id from chocolates c join storage_boxes b on b.id = c.box_id where b.box_no = 'BOX-2'
  union select i.piece_id, c.batch_id from laser_job_inputs i join chocolates c on c.id = i.piece_id where i.job_id in (select id from _tj);
create table stock_archive_20261220.chocolates_laser as select * from chocolates where id in (select choc from _ids);
create table stock_archive_20261220.batches_laser as select * from batches where id in (select batch from _ids);
create table stock_archive_20261220.cycles_laser as select * from cycles where batch_id in (select batch from _ids);
create table stock_archive_20261220.blocks_laser as select * from blocks where id in (select block_id from batch_cells where batch_id in (select batch from _ids))
  or chocolate_id in (select choc from _ids);
create table stock_archive_20261220.storage_boxes_laser as select * from storage_boxes;
create table stock_archive_20261220.laser_jobs_laser as select * from laser_jobs;
create table stock_archive_20261220.laser_job_inputs_laser as select * from laser_job_inputs;
do $$
declare s record; b2 storage_boxes; ch chocolates; m machines; kod boolean; bid uuid; cyid uuid; kid uuid; pk uuid; i int; jid uuid;
  ended timestamptz; w numeric; cid uuid; key text; kids uuid[]; laser_loc uuid; op uuid; src text;
begin
  select * into b2 from storage_boxes where box_no = 'BOX-2';
  select id into laser_loc from stock_locations where name = 'Masma-Laser' and deleted_at is null;
  select issued_to_person into op from laser_jobs where job_no = 'LJ/0034';
  if (select count(*) from _l) <> 13 or (select sum(pcs) from _l) <> 388 or (select sum(ct) from _l) <> 2772.120 then raise exception 'SHEET_TOTALS'; end if;
  if (select count(*) from _tj) <> 5 then raise exception 'TEST_JOBS'; end if;
  -- Sr 5, 7, 10: undo the BOX-1 run's hiding (restore deleted_at as it was before that run)
  update chocolates c set deleted_at = a.deleted_at from stock_archive_20261220.chocolates a where a.id = c.id and c.chocolate_no in ('CH_1047','CH_1056','CH_1079');
  update batches c set deleted_at = a.deleted_at from stock_archive_20261220.batches a where a.id = c.id and c.id in (select batch_id from chocolates where chocolate_no in ('CH_1047','CH_1056','CH_1079'));
  update cycles c set deleted_at = a.deleted_at from stock_archive_20261220.cycles a where a.id = c.id and c.batch_id in (select batch_id from chocolates where chocolate_no in ('CH_1047','CH_1056','CH_1079'));
  update blocks c set deleted_at = a.deleted_at from stock_archive_20261220.blocks a where a.id = c.id and c.id in (select block_id from batch_cells where batch_id in (select batch_id from chocolates where chocolate_no in ('CH_1047','CH_1056','CH_1079')));
  -- old test laser jobs: cancelled; their app-only chocolates hidden (not on any physical sheet)
  update laser_job_inputs set status = 'cancelled' where job_id in (select id from _tj);
  update laser_jobs set status = 'cancelled', cancel_reason = 'Test job: not on the physical laser sheet 20-12-2026' where id in (select id from _tj);
  for ch in select c.* from chocolates c where c.id in (select piece_id from laser_job_inputs where job_id in (select id from _tj))
            loop
    if ch.kodllin_id is not null then raise exception 'KODLLIN_LEFTOVER %', ch.chocolate_no; end if;
    if (select count(*) from cycles where batch_id = ch.batch_id and deleted_at is null) > 1 or (select count(*) from chocolates where batch_id = ch.batch_id and deleted_at is null) > 1
      then raise exception 'LEFTOVER_HAS_HISTORY %', ch.chocolate_no; end if;
    update chocolates set status = 'available', deleted_at = now(), box_id = null, last_box_id = null where id = ch.id;
    update cycles set deleted_at = now() where batch_id = ch.batch_id;
    update blocks set deleted_at = now() where id in (select block_id from batch_cells where batch_id = ch.batch_id);
    update batches set deleted_at = now() where id = ch.batch_id;
  end loop;
  for s in select * from _l order by sr loop
    select * into m from machines where code = s.mc and deleted_at is null;
    if m.id is null then raise exception 'UNKNOWN_MACHINE % (Sr %)', s.mc, s.sr; end if;
    ended := (s.sd + time '12:00') at time zone 'Asia/Kolkata';
    if s.choc_no is null then
      bid := gen_random_uuid(); cyid := gen_random_uuid(); cid := gen_random_uuid();
      insert into batches(id, batch_no, machine_id, site_id, start_type, notes, total_pieces, total_weight, loaded_at, status, former_nos, ident_machine_id, ident_run)
      values (bid, 'P' || next_number('batch_no'), null, b2.site_id, 'batch', 'Laser stock sheet 20-12-2026 · Sr ' || s.sr, s.pcs, 0, ended, 'growing', '[]'::jsonb, m.id, s.lot);
      for i in 1..s.pcs loop
        kid := gen_random_uuid();
        insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, location_id)
        select kid, 'B' || x.n, '3' || lpad(x.n::text, 9, '0'), b2.site_id, 1, false, 'in_batch', s.avg_h, laser_loc from (select next_number('barcode_block') n offset 0) x;
        insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height) values (bid, i, (i - 1) / 10 + 1, (i - 1) % 10 + 1, 'block', kid, null);
      end loop;
      insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, end_remark, is_final, status, output_type, output_weight, avg_batch_height)
      values (cyid, bid, m.id, b2.site_id, 1, s.lot, 'batch', ended, now(), ended, now(), 'Laser stock sheet 20-12-2026 (no growth data)', false, 'completed', 'chocolate', s.ct, s.avg_h);
      insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status, location_id)
      select cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), b2.site_id, bid, cyid, s.ct, s.ct, s.avg_h, s.pcs, 'available', laser_loc;
      update cycles set output_chocolate_id = cid where id = cyid;
      select * into ch from chocolates where id = cid; kod := false; src := 'sheet';
      update _l set choc_no = ch.chocolate_no where sr = s.sr;
    else
      select * into ch from chocolates where chocolate_no = s.choc_no and deleted_at is null;
      if ch.id is null then raise exception 'MISSING % (Sr %)', s.choc_no, s.sr; end if;
      kod := ch.kodllin_id is not null; src := case when kod then 'kodllin' else 'app' end;
      if ch.batch_id is not null then update batches set ident_machine_id = m.id, ident_run = s.lot where id = ch.batch_id; end if;
      if not kod and ch.status <> 'consumed' then
        update chocolates set total_pieces = s.pcs, weight = s.ct, current_weight = s.ct, height = s.avg_h where id = ch.id;
        update cycles set end_at = ended, machine_id = m.id, output_weight = s.ct, avg_batch_height = s.avg_h where id = ch.origin_cycle_id and kodllin_id is null;
      end if;
    end if;
    if s.sr = 11 then
      -- CH_1073: PKT-1 is the packet; its 8 blocks numbered in block order (5 at the laser, 3 in the lab)
      select id into pk from storage_boxes where box_no = 'PKT-1';
      kids := array(select k.id from blocks k where k.chocolate_id = ch.id and k.deleted_at is null order by k.block_no);
      if cardinality(kids) <> 8 then raise exception 'SR11_BLOCKS %', cardinality(kids); end if;
      update storage_boxes set name = s.code, note = 'Laser sheet Sr 11 · ' || s.note, location_id = null, in_box_id = null where id = pk;
      update blocks set box_id = pk, last_box_id = pk where id = any(kids) and status <> 'at_laser' and box_id is null;
      insert into box_manifest(id, box_id, sr, kind, chocolate_id, packet_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, tag, place, source)
      values (pk, b2.id, s.sr, 'packet', ch.id, pk, s.code, s.mc, s.lot, s.pcs, s.ct, s.avg_h, s.sd, s.size, s.note, s.place, src);
      for i in 1..8 loop
        insert into box_manifest(box_id, kind, parent_id, seq, chocolate_id, packet_id, block_id, code, machine, lot, pcs, ct, avg_h, size_group, place, source)
        select b2.id, 'block', pk, i, ch.id, pk, k.id, 'B · PE04-MAY01 · ' || lpad(i::text, 2, '0'), s.mc, s.lot, 1, k.weight, s.avg_h, s.size,
               case when k.status = 'at_laser' then 'LASER' else 'LAB' end, src from blocks k where k.id = kids[i];
      end loop;
    elsif s.kind = 'chocolate' then
      if s.place = 'LASER BOX' then
        update chocolates set box_id = b2.id, last_box_id = b2.id, location_id = null where id = ch.id;
      elsif ch.status = 'available' then   -- LASER: issue it (one facing job, as laser_issue_core does)
        jid := gen_random_uuid();
        insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, issued_at, notes, input_weight)
        values (jid, 'LJ/' || lpad(next_number('laser_job')::text, 4, '0'), ch.site_id, 'facing', op, now(),
                'Laser stock sheet 20-12-2026 · Sr ' || s.sr || coalesce(' · ' || s.note, ''), coalesce(ch.current_weight, ch.weight));
        insert into laser_job_inputs(job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
        values (jid, 'chocolate', ch.id, ch.chocolate_no, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height);
        update chocolates set status = 'at_laser', box_id = null, last_box_id = b2.id, location_id = laser_loc where id = ch.id;
      elsif ch.status <> 'at_laser' then raise exception 'NOT_AVAILABLE % % (Sr %)', ch.chocolate_no, ch.status, s.sr;
      end if;
      insert into box_manifest(box_id, sr, kind, chocolate_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, tag, place, source)
      values (b2.id, s.sr, 'chocolate', ch.id, s.code, s.mc, s.lot, s.pcs, s.ct, s.avg_h, s.sd, s.size, s.note, s.place, src);
    else
      -- BLOCK row in BOX-2: separated into a packet inside BOX-2 (same as the BOX-1 run)
      if ch.status <> 'available' then raise exception 'NOT_AVAILABLE % % (Sr %)', ch.chocolate_no, ch.status, s.sr; end if;
      pk := gen_random_uuid(); key := regexp_replace(s.code, '^PK · ', '');
      insert into storage_boxes(id, box_no, name, site_id, location_id, note, purpose, auto_fill, in_box_id, active)
      values (pk, 'PKT-' || next_number('packet_no'), s.code, b2.site_id, null, 'BOX-2 Sr ' || s.sr || ' · laser stock sheet 20-12-2026' || coalesce(' · ' || s.note, ''), 'packet', false, b2.id, true);
      kids := array(select bc.block_id from batch_cells bc join blocks k on k.id = bc.block_id
                where bc.batch_id = ch.batch_id and k.deleted_at is null and k.status = 'in_batch' order by bc.cell_no);
      if cardinality(kids) <> s.pcs then raise exception 'BLOCK_COUNT % has % (Sr %)', s.choc_no, cardinality(kids), s.sr; end if;
      w := round(s.ct / s.pcs, 3);
      insert into box_manifest(id, box_id, sr, kind, chocolate_id, packet_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, tag, place, source)
      values (pk, b2.id, s.sr, 'packet', ch.id, pk, s.code, s.mc, s.lot, s.pcs, s.ct, s.avg_h, s.sd, s.size, s.note, s.place, src);
      for i in 1..s.pcs loop
        update blocks set chocolate_id = ch.id, status = 'finished', height = s.avg_h, box_id = pk, last_box_id = pk, location_id = null,
               weight = case when i < s.pcs then w else s.ct - w * (s.pcs - 1) end where id = kids[i];
        insert into box_manifest(box_id, kind, parent_id, seq, chocolate_id, packet_id, block_id, code, machine, lot, pcs, ct, avg_h, size_group, place, source)
        values (b2.id, 'block', pk, i, ch.id, pk, kids[i], 'B · ' || key || ' · ' || lpad(i::text, 2, '0'), s.mc, s.lot, 1,
                case when i < s.pcs then w else s.ct - w * (s.pcs - 1) end, s.avg_h, s.size, s.place, src);
      end loop;
      update chocolates set status = 'consumed', current_weight = 0, box_id = null, last_box_id = b2.id, location_id = null where id = ch.id;
      update cycles set output_type = 'pieces' where id = ch.origin_cycle_id and kodllin_id is null;
    end if;
  end loop;
end $$;

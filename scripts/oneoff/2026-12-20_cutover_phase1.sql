-- Cutover Phase 1 LIVE (owner OK 20-12-2026): archive test data, clear open test runs, load 21 running machines from the Running_MCs sheet, 9 blank -> prep_needed.
-- One transaction. Rehearsed on br-morning-thunder-bif4l645, applied to br-cold-frog-binx8c2i.
create schema test_archive_20261220;
create table test_archive_20261220.machine_state as select * from machine_state;
create table test_archive_20261220.cycles as select * from cycles where kodllin_id is null;
create table test_archive_20261220.batches as select * from batches where kodllin_id is null or id in (select batch_id from cycles where kodllin_id is null);
create table test_archive_20261220.batch_cells as select bc.* from batch_cells bc where bc.batch_id in (select id from test_archive_20261220.batches);
create table test_archive_20261220.cycle_cell_heights as select h.* from cycle_cell_heights h where h.cycle_id in (select id from test_archive_20261220.cycles);
create table test_archive_20261220.readings as select * from readings where kodllin_id is null;
create table test_archive_20261220.defect_reports as select * from defect_reports where kodllin_id is null;
create table test_archive_20261220.checklist_runs as select * from checklist_runs where kodllin_id is null;
create table test_archive_20261220.machine_state_log as select * from machine_state_log;
create table test_archive_20261220.photos as select * from photos where kodllin_id is null and entity_type in ('cycle','batch','reading','machine');
create temp table clr on commit drop as select c.id cycle_id, c.batch_id, b.kodllin_id bk from cycles c join batches b on b.id=c.batch_id where c.end_at is null and c.deleted_at is null and c.kodllin_id is null;
update readings set deleted_at=now() where cycle_id in (select cycle_id from clr) and deleted_at is null;
update defect_reports set deleted_at=now() where cycle_id in (select cycle_id from clr) and deleted_at is null;
update cycles set status='cancelled', deleted_at=now(), end_remark=coalesce(end_remark,'')||' [test run cleared at cutover 20-12-2026; copy in test_archive_20261220]' where id in (select cycle_id from clr);
update batch_cells set deleted_at=now() where batch_id in (select batch_id from clr where bk is null) and deleted_at is null;
update batches set status='cancelled', deleted_at=now() where id in (select batch_id from clr where bk is null);
create temp table cut(m text, run text, cyc int, st timestamp, qty int, ht numeric, ct numeric, moly text, lot text, trial boolean) on commit drop;
insert into cut values
('PE01','DEC01-26',1,'2026-12-14 16:55',35,0.85,34.14,'80*5 (F) & 64*4*0.5(G55)','PE02/AUG01-26=35PCS',false),
('PE03','JAN01-26',7,'2026-12-18 04:33',26,4.34,163.96,'80*4 (F) & 70*4*0.5(G58)','PE03/LG-EXP25=16PCS & PE03/JAN01-26=10PCS',false),
('PE05','DEC01-26',1,'2026-12-06 01:07',10,0.56,31.785,'80*5 (F) & 64*4*0.5(G45)','PE05/MAY01-26=9PCS & LAB STOCK =1 PC',false),
('PE06','PE10/NOV01-26',3,'2026-12-13 23:22',36,1.94,80.975,'80*4 (F) & 64*4*0.5(G40)','PE01/SEP01-26=36PCS',false),
('PE07','DEC01-26',1,'2026-12-20 10:30',6,0.37,13.04,'80*4 (F) & 60*4*0.5(G48)','STOCK=6PCS',false),
('PE08','DEC01-26',1,'2026-12-15 16:30',17,0.7,45.54,'90*5 (F) & 70*4*0.5(G55)','PE22/MAY01-26=10PCS & PE05/MAY01-26=7PCS',false),
('PE09','NOV01-26',3,'2026-12-08 07:01',33,2.2,98.79,'80*4 (F) & 64*4*0.5(G50)','PE03/LG-EXP25=2PCS, PE01/PE03/MAY03-26=3PCS , PE01/FEB02-26=1PC& PE01/AUG01-26=27PCS',false),
('PE10','TEST',1,'2026-12-20 07:22',4,0.54,4.11,'80*4 (F) & 64*4*0.5(G35)',null,true),
('PE11','DEC01-26',1,'2026-12-11 10:24',17,0.71,35.51,'80*5 (F) & 60*4*0.5(G45)','PE18/SEP01-26=17PCS',false),
('PE13','PE12/NOV01-26',4,'2026-12-20 07:25',32,2.64,90.37,'80*4 (F) & 64*4*0.5(G50)','PE12/NOV01-26=36PC',false),
('PE16','NOV01-26',3,'2026-12-15 03:07',26,0.74,32.02,'80*5 (F) & 60*4*0.5(G48)','PE16/P00325=29PCS',false),
('PE17','TEST',1,'2026-12-20 09:53',4,0.46,2.51,'77*4 (F) & 64*4*0.5(G35)',null,true),
('PE18','DEC01-26',1,'2026-12-19 15:40',18,1.2,54.022,'80*5 (F) & 64*4*0.5(G45)','PE18/PE02/SEP01-26=18PCS',false),
('PE19','DEC01-26',1,'2026-12-03 07:47',28,0.73,35.73,'75*4 (F) & 64*4*0.5(G45)','PE19/JUL01-26=22PCS & LAB STOCK =6PCS',false),
('PE20','JUN02-26',4,'2026-12-09 07:30',26,2.93,93.765,'80*4 (F) & 70*4*0.5(G52)','PE20/MAY01-26=26PCS',false),
('PE22','MAY01-26',9,'2026-12-19 01:30',9,5.03,203.69,'80*4 (F) & 64*4*0.5(G35)','PE22/P00200',false),
('PE24','DEC01-26',1,'2026-12-12 10:21',37,1.68,63.47,'80*4 (F) & 64*4*0.5(G40)','PE24/JUL01-26=37PCS',false),
('PE25','PE26/OCT01-26',5,'2026-12-14 16:06',32,3.57,146.85,'80*4 (F) & 70*4*0.5(G52)','PE12/MAY01-26=27PCS & NEW PC = 13PCS',false),
('PE26','DEC03-26',1,'2026-12-18 01:21',34,0.66,37.22,'80*5 (F) & 64*4*0.5(G48)','PE01/OCT01-26=34PC',false),
('PE27','DEC01-26',1,'2026-12-17 07:52',24,0.84,54.21,'90*4 (F) & 75*4*0.5(G64)','PE27/P00359',false),
('PE28','NOV01-26',2,'2026-12-08 06:08',28,1.72,66.31,'80*4 (F) & 64*4*0.5(G50)','PE28/P00319',false);
create temp table p1plan on commit drop as
select c.*, m.id mid, m.site_id site, (c.st at time zone 'Asia/Kolkata') start_at, gen_random_uuid() bid, gen_random_uuid() cid,
       greatest(split_part(c.moly,'*',1)::int, 40) holder, round(c.ct/c.qty, 3) pct,
       round(sqrt((c.ct/c.qty*0.2/3.52*1000)/c.ht), 1) side, s.state prev_state
from cut c join machines m on m.code=c.m join machine_state s on s.machine_id=m.id;
create temp table pcs on commit drop as
select p.m, p.bid, p.cid, p.site, p.cyc, p.pct, p.side, p.ht, p.lot, g.n, g.r, g.c, gen_random_uuid() piece, gen_random_uuid() cell
from p1plan p cross join lateral (
  select row_number() over (order by d) n, r, c from (
    select r, c, sqrt(power((c-0.5)*10 - (p.holder/10)*5, 2) + power((r-0.5)*10 - (p.holder/10)*5, 2)) d
    from generate_series(1, p.holder/10) r, generate_series(1, p.holder/10) c) q
  order by d limit p.qty) g;
insert into seeds(id, seed_no, barcode, site_id, status, weight, length, width, height, lot_no, origin)
select piece, 'S'||sn, '1'||lpad(sn::text,9,'0'), site, 'in_batch', pct, side, side, ht, left('Cutover 20-12 · '||m||' cell '||n||' · '||coalesce(lot,'trial run'),200), 'lab'
from (select q.*, next_number('barcode_seed') sn from (select * from pcs where cyc = 1 order by m, n) q offset 0) z;
insert into blocks(id, block_no, barcode, site_id, status, weight, length, width, height, grow_count)
select piece, 'B'||bn, '3'||lpad(bn::text,9,'0'), site, 'in_batch', pct, side, side, ht, cyc-1
from (select q.*, next_number('barcode_block') bn from (select * from pcs where cyc > 1 order by m, n) q offset 0) z;
select count(*) dup_blocks from (select barcode from blocks group by barcode having count(*)>1) d;
insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, moly_stacking_text, seed_size, holder_size, notes, total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, is_trial)
select p.bid, 'P'||next_number('batch_no'), p.mid, p.site, (select id from recipes where name='Main Run'), 'batch', p.moly, 10, p.holder,
       case when p.trial then 'TR (Trial run) · loaded at cutover 20-12-2026 from Running_MCs sheet'
            else 'Original lot: '||p.lot||' · loaded at cutover 20-12-2026 from Running_MCs sheet (sheet: '||p.qty||' pcs, avg ht '||p.ht||' mm, '||p.ct||' ct)'
              ||case p.m when 'PE13' then ' · 4 pcs of the lot held (36 → 32)' when 'PE16' then ' · 3 pcs of the lot held (29 → 26)' when 'PE25' then ' · 8 pcs of the lots held (40 → 32)' else '' end end,
       p.qty, p.ct, p.start_at - interval '30 minutes', 'growing', ri.machine_id, ri.run, p.trial
from p1plan p cross join lateral run_ident(p.run, p.mid, p.site) ri order by p.m;
insert into batch_cells(id, batch_id, cell_no, row, col, piece_type, seed_id, block_id, start_weight, start_length, start_width, start_height)
select cell, bid, n, r, c, case when cyc=1 then 'seed' else 'block' end, case when cyc=1 then piece end, case when cyc>1 then piece end, pct, side, side, ht from pcs;
insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, late_start_reason, start_remark, started_by_name, status, weight_entering, avg_batch_height)
select cid, bid, mid, site, cyc, run, 'batch', start_at, now(), 'Loaded at cutover 20-12-2026',
       case when trial then 'TR (Trial run)' end, 'Cutover sheet 20-12', 'running', ct, ht from p1plan;
insert into cycle_cell_heights(cycle_id, cell_id, start_height) select cid, cell, ht from pcs;
insert into machine_state_log(machine_id, from_state, to_state, at, batch_id, cycle_id, reason, recorded_at)
select mid, prev_state, 'operational', now(), bid, cid, 'Cutover 20-12-2026: running since '||to_char(st,'DD-MM HH24:MI')||' IST (Running_MCs sheet)', now() from p1plan;
update machine_state s set state='operational', batch_id=p.bid, cycle_id=p.cid, checklist_run_id=null, down_reason=null, since=p.start_at, updated_at=now() from p1plan p where s.machine_id=p.mid;
insert into machine_state_log(machine_id, from_state, to_state, at, reason, recorded_at)
select s.machine_id, s.state, 'prep_needed', now(), 'Cutover 20-12-2026: idle (blank on Running_MCs sheet)', now()
from machine_state s join machines m on m.id=s.machine_id where m.code in ('PE02','PE04','PE12','PE14','PE15','PE21','PE23','PE29','PE30');
update machine_state s set state='prep_needed', batch_id=null, cycle_id=null, checklist_run_id=null, down_reason=null, since=now(), updated_at=now()
from machines m where m.id=s.machine_id and m.code in ('PE02','PE04','PE12','PE14','PE15','PE21','PE23','PE29','PE30');
select (select count(*) from clr) cleared, (select count(*) from p1plan) runs, (select count(*) from pcs) pieces, (select count(*) from test_archive_20261220.cycles) archived_cycles;

-- 0124 (owner 16-12-2026): a chocolate recorded as "its N separate pieces Bxxxx-Byyyy" (owner clean-up 15-12-2026, e.g. CH_1073 →
-- B22407-B22414) had its blocks left without chocolate_id, so the piece page showed no separated blocks and no packet.
-- Link them, only on firm evidence: the block number is in the range written on the chocolate's "separated" event, the block has
-- no chocolate yet, and it sat in a cell of that chocolate's own batch. Data only; safe to run again (a linked block is skipped).
update blocks b set chocolate_id = ev.chocolate_id, updated_at = now()
  from (select e.piece_id as chocolate_id, ch.batch_id,
               substring(e.note from 'separate pieces (B[0-9]+)-B[0-9]+') as first_no,
               substring(e.note from 'separate pieces B[0-9]+-(B[0-9]+)') as last_no
          from piece_events e join chocolates ch on ch.id = e.piece_id
         where e.piece_type = 'chocolate' and e.event_type = 'separated' and e.note ~ 'separate pieces B[0-9]+-B[0-9]+') ev
 where b.chocolate_id is null and b.deleted_at is null
   and length(b.block_no) = length(ev.first_no) and b.block_no between ev.first_no and ev.last_no
   and exists (select 1 from batch_cells bc where bc.block_id = b.id and bc.batch_id = ev.batch_id);

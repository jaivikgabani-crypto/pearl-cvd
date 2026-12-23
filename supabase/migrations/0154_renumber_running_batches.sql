-- 0154 (23-12-2026): existing batches get their numbers left → right, top → bottom (owner: "future and existing running batches, zero mismatch").
-- Run AFTER the app version that knows 0153 is live. Data only, one transaction: any difference found by the checks at the end undoes it all.
--  * Which: batches made in this app (kodllin_id is null) whose numbers do not follow the rows. The old finished Kodllin batches keep theirs:
--    their paper records and the import match by those numbers.
--  * How: batch_layout_renumber() (0153) moves the number of each piece and every stored number with it (defect reports, polish, laser, owner issue,
--    continuation). The layout before is kept in batch_layout_log. Heights and defects belong to the piece (cell id), they are not touched.
-- Safe to run twice: the second run finds nothing to do.
do $$
declare b record; n int := 0; bad text;
begin
  -- before: every piece's heights, and every defect worked out from the OLD numbers
  create temp table _h0 on commit drop as select h.cycle_id, h.cell_id, h.start_height, h.final_height, h.final_weight from cycle_cell_heights h;
  create temp table _c0 on commit drop as select id, batch_id, "row", col, x_mm, y_mm, seed_id, block_id, start_height, held_at_cycle, cell_no from batch_cells;
  create temp table _d0 on commit drop as
    select d.id, e.key k, bc.id cell from defect_reports d, jsonb_each(d.defect_cells) e, jsonb_array_elements_text(e.value) v join batch_cells bc on bc.cell_no = v::int where bc.batch_id = d.batch_id
    union select d.id, '(marked)', bc.id from defect_reports d, unnest(d.cells) v join batch_cells bc on bc.cell_no = v where bc.batch_id = d.batch_id;
  create temp table _p0 on commit drop as
    select 'laser' src, o.id, bc.id cell from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id join chocolates ch on ch.id = i.piece_id join batch_cells bc on bc.batch_id = ch.batch_id and bc.cell_no = o.cell_no
    union all select 'owner', p.id, bc.id from owner_issue_pieces p join batch_cells bc on bc.batch_id = p.batch_id and bc.cell_no = p.cell_no
    union all select 'polish', p.id, p.cell_id from polish_job_pieces p join batch_cells bc on bc.id = p.cell_id and bc.cell_no = p.cell_no;

  for b in select x.id, x.batch_no from batches x where x.kodllin_id is null and x.deleted_at is null
             and exists (select 1 from (select cell_no, lag(cell_no) over (order by "row", col) prev from batch_cells
                                          where batch_id = x.id and held_at_cycle is null and deleted_at is null) q where prev > cell_no) order by x.loaded_at, x.id loop
    perform batch_layout_renumber(b.id, 'Numbers left to right, top to bottom (0154)'); n := n + 1;
    raise notice '0154: % renumbered', coalesce(b.batch_no, b.id::text);
  end loop;

  -- checks: nothing but the numbers may differ
  if exists ((select * from _h0 except select h.cycle_id, h.cell_id, h.start_height, h.final_height, h.final_weight from cycle_cell_heights h)
             union all (select h.cycle_id, h.cell_id, h.start_height, h.final_height, h.final_weight from cycle_cell_heights h except select * from _h0)) then raise exception '0154: a height changed'; end if;
  select string_agg(c0.id::text, ', ') into bad from _c0 c0 left join batch_cells c on c.id = c0.id
   where c.id is null or (c."row", c.col, c.x_mm, c.y_mm, c.seed_id, c.block_id, c.start_height, c.held_at_cycle) is distinct from (c0."row", c0.col, c0.x_mm, c0.y_mm, c0.seed_id, c0.block_id, c0.start_height, c0.held_at_cycle);
  if bad is not null then raise exception '0154: a piece changed its place, height or stock number: %', bad; end if;
  -- the NEW numbers must lead to the same pieces as the old ones did
  if exists (with d1 as (
      select d.id, e.key k, bc.id cell from defect_reports d, jsonb_each(d.defect_cells) e, jsonb_array_elements_text(e.value) v join batch_cells bc on bc.cell_no = v::int where bc.batch_id = d.batch_id
      union select d.id, '(marked)', bc.id from defect_reports d, unnest(d.cells) v join batch_cells bc on bc.cell_no = v where bc.batch_id = d.batch_id)
    (select * from _d0 except select * from d1) union all (select * from d1 except select * from _d0)) then raise exception '0154: a defect moved to another piece'; end if;
  -- … and to the pieces the reports are linked to (0153)
  if exists (select 1 from defect_reports d, jsonb_each(d.defect_cells) e, jsonb_array_elements_text(e.value) v join batch_cells bc on bc.cell_no = v::int
              where bc.batch_id = d.batch_id and not coalesce(d.defect_cell_ids->e.key @> to_jsonb(bc.id), false)) then raise exception '0154: a defect number and its piece do not agree'; end if;
  if exists (with p1 as (
      select 'laser' src, o.id, bc.id cell from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id join chocolates ch on ch.id = i.piece_id join batch_cells bc on bc.batch_id = ch.batch_id and bc.cell_no = o.cell_no
      union all select 'owner', p.id, bc.id from owner_issue_pieces p join batch_cells bc on bc.batch_id = p.batch_id and bc.cell_no = p.cell_no
      union all select 'polish', p.id, p.cell_id from polish_job_pieces p join batch_cells bc on bc.id = p.cell_id and bc.cell_no = p.cell_no)
    (select * from _p0 except select * from p1) union all (select * from p1 except select * from _p0)) then raise exception '0154: a laser, polish or owner issue number moved to another piece'; end if;
  -- batches that were right, and the Kodllin ones, keep every number
  if exists (select 1 from batch_cells c join _c0 c0 on c0.id = c.id join batches x on x.id = c.batch_id
              where c.cell_no <> c0.cell_no and (x.kodllin_id is not null or not exists (select 1 from batch_layout_log l where l.batch_id = x.id))) then raise exception '0154: a number changed in a batch that should keep its numbers'; end if;
  if exists (select 1 from batches x where x.kodllin_id is null and x.deleted_at is null and exists (select 1 from (select cell_no, lag(cell_no) over (order by "row", col) prev from batch_cells
               where batch_id = x.id and held_at_cycle is null and deleted_at is null) q where prev > cell_no)) then raise exception '0154: a batch is still out of order'; end if;
  raise notice '0154: % batches renumbered, all checks passed', n;
end $$;

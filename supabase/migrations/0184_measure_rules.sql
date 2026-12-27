-- 0184 (owner 27-12-2026, PR #157 "one measurement standard").
-- 1. Make a batch: the height of every piece as checked by the operator (batch_cells.start_height; the stock height stays, the old value is kept in stock_height) and the total ct.
--    This replaces the 16-12-2026 rule "a height typed at batch.load is ignored" for phones that send heights_checked; a phone of before saves as before.
-- 2. Part of a packet taken: which packet every cell came from (from_box_id), what was weighed per packet (batches.sources). A reading of what stays in the packet is one
--    exact lot (weighed_lots source 'packet'); without it the rest of a lot weighed together stays a share ("about"). The taken blocks leave the packet at once, as seeds do.
-- 3. Own ct only for a piece that leaves its group: held at Hold / Swap, Continue batch and polish (held_ct).
-- 4. Final: own L × W × H and ct per piece (final.details, sizes = true; replaces "grading only" of 16-12-2026). Nothing goes to an owner without them.
-- Only new columns and functions, no row of before is changed. Safe to run again. Run it before the app of PR #157 (the app of before keeps working on it; only an owner
-- issue of a piece without its own size and ct is refused).
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0184: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. columns
alter table public.batch_cells add column if not exists from_box_id uuid references public.storage_boxes(id),   -- the packet or box the piece was taken from
  add column if not exists stock_height numeric(8,2),   -- the height stock had, only when the operator measured another one
  add column if not exists held_ct numeric;   -- weighed on its own when it was held
alter table public.batches add column if not exists sources jsonb;   -- per packet: taken, before, what stays, weighed or about
alter table public.polish_job_pieces add column if not exists held_ct numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'weighed_lots_source_check' and conrelid = 'public.weighed_lots'::regclass and pg_get_constraintdef(oid) like '%packet%') then
    alter table public.weighed_lots drop constraint if exists weighed_lots_source_check;
    alter table public.weighed_lots add constraint weighed_lots_source_check check (source in ('laser', 'polish', 'cycle', 'laser_seeds', 'backlog', 'packet'));
  end if;
end $$;

create or replace function public.cell_from_box() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' then if new.held_at_cycle is null then new.held_ct := null; end if; return new; end if;   -- put back: not held any more
  if new.from_box_id is null then new.from_box_id := coalesce((select box_id from blocks where id = new.block_id), (select box_id from seeds where id = new.seed_id)); end if;
  return new;
end $$;
drop trigger if exists cell_from_box on public.batch_cells;
create trigger cell_from_box before insert or update of held_at_cycle on public.batch_cells for each row execute function public.cell_from_box();

-- ── 2. helpers, only used inside a save
-- a piece weighed on its own: out of the lot it was weighed with, which keeps the rest. p_strict: it cannot weigh as much as the whole lot
create or replace function public.piece_own_ct(p_type text, p_piece uuid, p_ct numeric, p_strict boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare w weighed_lots;
begin
  select l.* into w from weighed_lots l join weighed_lot_pieces x on x.lot_id = l.id where x.piece_id = p_piece and x.is_current;
  if w.pcs > 1 and (p_strict or w.ct > p_ct) then perform weigh_lot_out(p_piece, p_ct); end if;
  update weighed_lot_pieces set is_current = false where piece_id = p_piece and is_current;
  if p_type = 'seed' then update seeds set weight = p_ct where id = p_piece; else update blocks set weight = p_ct where id = p_piece; end if;
end $$;

-- what lies in a packet besides these pieces (a held piece lies there too; one on a holder or at the laser does not)
create or replace function public.packet_rest(p_box uuid, p_but uuid[]) returns uuid[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(z.id order by z.id), '{}') from (select id, status from blocks where box_id = p_box and deleted_at is null union all select id, status from seeds where box_id = p_box and deleted_at is null) z
   where z.id <> all(p_but) and (z.status in ('available', 'finished') or (z.status = 'in_batch' and exists (
     select 1 from batch_cells c where coalesce(c.block_id, c.seed_id) = z.id and c.held_at_cycle is not null and c.released_at is null and c.deleted_at is null))) $$;

create or replace function public.packet_leave(p_ids uuid[]) returns void language sql security definer set search_path to 'public' as $$
  update blocks k set last_box_id = k.box_id, box_id = null from storage_boxes b where k.id = any(p_ids) and b.id = k.box_id and b.purpose = 'packet' $$;

-- after batch.load: the checked heights and total, then every packet the pieces came from
create or replace function public.batch_load_measured(p_batch uuid, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare b batches; c jsonb; bc batch_cells; h numeric; x record; l jsonb; rest uuid[]; sent uuid[]; was record; got record; stay record; ct numeric; why text; exact boolean; res jsonb := '[]';
begin
  select * into b from batches where id = p_batch;
  if b.id is null or b.created_at <> now() then return b.sources; end if;   -- sent twice: only the save that made the batch
  if p->>'heights_checked' = 'true' then
    if coalesce(jnum(p, 'total_weight'), 0) <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all the pieces of the batch together)'; end if;
    for c in select value from jsonb_array_elements(p->'cells') loop
      select * into bc from batch_cells where batch_id = b.id and coalesce(seed_id, block_id) = (c->>'piece_id')::uuid; h := round(jnum(c, 'start_height'), 2);
      if coalesce(h, 0) <= 0 then raise exception 'HEIGHT_REQUIRED (piece %: measure its height)', bc.cell_no; end if;
      perform height_unit('piece ' || bc.cell_no, h, case when bc.start_height <= 20 then bc.start_height end);   -- 450 in stock is a µm mistake of before: it may be put right here
      if h is distinct from bc.start_height then update batch_cells set stock_height = start_height, start_height = h where id = bc.id; end if;
    end loop;
  end if;
  for x in select s.id, s.box_no, s.name, array_agg(coalesce(q.seed_id, q.block_id)) took from batch_cells q join storage_boxes s on s.id = q.from_box_id and s.purpose = 'packet'
            where q.batch_id = b.id and q.deleted_at is null group by s.id, s.box_no, s.name order by length(s.box_no), s.box_no loop
    rest := packet_rest(x.id, x.took); why := null; ct := null;
    select * into was from pieces_ct(x.took || rest); select * into got from pieces_ct(x.took);
    exact := was.ct is not null and not was.about and was.missing = 0;
    if cardinality(rest) > 0 then
      perform packet_leave(x.took);   -- what is counted and weighed in the packet from now on is what lies in it
      l := (select value from jsonb_array_elements(case when jsonb_typeof(p->'packets') = 'array' then p->'packets' else '[]'::jsonb end) where value->>'box_no' = x.box_no limit 1);
      ct := nullif(greatest(round(jnum(l, 'left_ct'), 3), 0), 0);
      if ct is not null then
        sent := array(select v::uuid from jsonb_array_elements_text(case when jsonb_typeof(l->'left') = 'array' then l->'left' else '[]'::jsonb end) v);
        -- a reading that cannot be of these pieces never stops the batch: it is not used, and the packet stays "about"
        why := case when not (sent <@ rest and rest <@ sent) then 'changed' when exact and ct >= was.ct then 'too_high' end;
        if why is null then
          perform weigh_lot('packet', md5(b.id || x.id::text)::uuid, b.site_id, p_at, ct, rest);
          if exact then   -- before minus what stays = what was taken
            if exists (select 1 from unnest(x.took) t where coalesce((select weight from blocks where id = t), (select weight from seeds where id = t), 0) <= 0) then
              perform weigh_lot('packet', md5(b.id || x.id::text || '-out')::uuid, b.site_id, p_at, was.ct - ct, x.took); end if;
            got.ct := was.ct - ct; got.about := false; got.missing := 0;
          end if;
        end if;
      end if;
    end if;
    select * into stay from pieces_ct(rest);
    res := res || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('box_id', x.id, 'box_no', x.box_no, 'name', x.name, 'took', cardinality(x.took), 'took_ct', got.ct, 'took_about', nullif(got.about or got.missing > 0, false),
      'before_ct', was.ct, 'before_about', nullif(was.about or was.missing > 0, false), 'left', cardinality(rest), 'left_ct', case when cardinality(rest) > 0 then stay.ct end,
      'left_about', case when cardinality(rest) > 0 then nullif(stay.about or stay.missing > 0, false) end, 'weighed', case when ct is not null and why is null then true end, 'not_used', why)));
  end loop;
  update batches set sources = res where id = b.id;
  return res;
end $$;

select pg_temp.patch('public.floor_batch_load(jsonb, timestamptz)', '/* 0184 */', $q$  if run <> '' and mid is not null then
    update batches b set ident_machine_id$q$, $q$  r := r || jsonb_strip_nulls(jsonb_build_object('packets', batch_load_measured(bid, p, p_at))); /* 0184 */
  if run <> '' and mid is not null then
    update batches b set ident_machine_id$q$);

-- ── 3. Hold / Swap / Add in a waiting batch: the held piece's own ct; an added piece leaves its packet
select pg_temp.patch('public.batch_pieces(jsonb, timestamptz)', '/* 0184 held */', $q$    update batch_cells set held_at_cycle = v_next, hold_reason = v_reason where id = bc.id;$q$,
$q$    if p ? 'weight' then   /* 0184 held */
      if coalesce(jnum(p, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED (weigh the held piece on its own)'; end if;
      v_out := jnum(p, 'weight'); perform piece_own_ct(bc.piece_type, coalesce(bc.seed_id, bc.block_id), v_out, true);
      update batch_cells set held_ct = v_out, start_weight = case when lc.id is null then v_out else start_weight end where id = bc.id;
    end if;
    update batch_cells set held_at_cycle = v_next, hold_reason = v_reason where id = bc.id;$q$);
select pg_temp.patch('public.batch_pieces(jsonb, timestamptz)', '/* 0184 share */', $q$v_in := coalesce(v_w, 0);$q$, $q$v_in := coalesce(v_w, (piece_lot(v_piece)->>'part')::numeric /* 0184 share */, 0);$q$);
select pg_temp.patch('public.batch_pieces(jsonb, timestamptz)', 'packet_leave', $q$else update blocks set status = 'in_batch' where id = v_piece; end if;$q$,
  $q$else update blocks set status = 'in_batch' where id = v_piece; end if; perform packet_leave(array[v_piece]);   -- 0184$q$);
-- held after a cycle: the batch weighs that much less, until the next total is weighed
select pg_temp.patch('public.batch_weight_now(uuid)', '/* 0184 */', $q$  if lc.id is null then   -- 0160$q$, $q$  if lc.id is not null and lc.output_type = 'pieces' then   /* 0184 */
    w := greatest(w - coalesce((select sum(held_ct) from batch_cells where batch_id = p_batch and held_at_cycle = lc.cycle_no + 1 and deleted_at is null), 0), 0); end if;
  if lc.id is null then   -- 0160$q$);
select pg_temp.patch('public.batch_continue(jsonb, timestamptz)', '/* 0184 */', $q$    if bc.cell_no = any(held) then$q$, $q$    if bc.cell_no = any(held) then
      if exists (select 1 from jsonb_array_elements(hold) x where (x->>'cell_no')::int = bc.cell_no and x ? 'weight') then   /* 0184 */
        declare hw numeric := (select jnum(x, 'weight') from jsonb_array_elements(hold) x where (x->>'cell_no')::int = bc.cell_no limit 1); begin
          if coalesce(hw, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (held piece %: weigh it on its own)', bc.cell_no; end if;
          perform piece_own_ct(bc.piece_type, coalesce(bc.seed_id, bc.block_id), hw, true); update batch_cells set held_ct = hw where id = bc.id; end;
      end if;$q$);

-- ── 4. polish: the total has the held pieces in it, each is then taken out with its own ct
select pg_temp.patch('public.polish_send(jsonb, timestamptz)', '/* 0184 */', $q$  r := r || jsonb_build_object('packets', polish_pack(sid, j.id, p_at));$q$, $q$  for pp in select * from polish_job_pieces where job_id = j.id and held order by cell_no loop   /* 0184 */
    x := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    continue when not (x ? 'weight');   -- a phone of before
    if coalesce(jnum(x, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED (held piece %: weigh it on its own)', pp.cell_no; end if;
    perform piece_own_ct(pp.piece_type, pp.piece_id, jnum(x, 'weight'), true);
    update polish_job_pieces set held_ct = jnum(x, 'weight') where id = pp.id; update batch_cells set held_ct = jnum(x, 'weight') where id = pp.cell_id;
  end loop;
  r := r || jsonb_build_object('packets', polish_pack(sid, j.id, p_at));$q$);
select pg_temp.patch('public.weigh_from_polish()', 'held_ct', $q$weigh_lot_fix('polish', new.id, new.weight)$q$,
  $q$weigh_lot_fix('polish', new.id, new.weight - coalesce((select sum(held_ct) from polish_job_pieces where job_id = new.job_id), 0))$q$);

-- ── 5. Final: own size and ct
select pg_temp.patch('public.final_details(jsonb, timestamptz)', '/* 0184 */', $q$    -- grading only (owner 16-12-2026)$q$, $q$    if p->>'sizes' = 'true' then   /* 0184 */
      if least(coalesce(jnum(r, 'length'), 0), coalesce(jnum(r, 'width'), 0), coalesce(jnum(r, 'height'), 0), coalesce(jnum(r, 'weight'), 0)) <= 0 then
        raise exception 'SIZE_REQUIRED (piece %: measure L, W and H and weigh it on its own)', bc.cell_no; end if;
      perform height_unit('piece ' || bc.cell_no, jnum(r, 'height'), null);
      perform piece_own_ct(bc.piece_type, coalesce(bc.seed_id, bc.block_id), jnum(r, 'weight'), false);
      if bc.seed_id is not null then update seeds set length = jnum(r, 'length'), width = jnum(r, 'width'), height = jnum(r, 'height') where id = bc.seed_id;
      else update blocks set length = jnum(r, 'length'), width = jnum(r, 'width'), height = jnum(r, 'height'), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id) where id = bc.block_id; end if;
    end if;
    -- a phone without sizes: grading only (owner 16-12-2026)$q$);
select pg_temp.patch('public.owner_issue(jsonb, timestamptz)', 'FINAL_SIZE_MISSING', $q$    select * into bc from batch_cells where (seed_id = pc or block_id = pc)$q$,
$q$    if least(coalesce(s.weight, k.weight, 0), coalesce(s.length, k.length, 0), coalesce(s.width, k.width, 0), coalesce(s.height, k.height, 0)) <= 0 then
      raise exception 'FINAL_SIZE_MISSING (% has no own L × W × H and ct: add them in Final details first)', coalesce(s.seed_no, k.block_no); end if;
    select * into bc from batch_cells where (seed_id = pc or block_id = pc)$q$);

-- ── rights: all of them only inside a save
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('cell_from_box', 'piece_own_ct', 'packet_rest', 'packet_leave', 'batch_load_measured') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
end $$;

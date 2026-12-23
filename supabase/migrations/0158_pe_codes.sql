-- 0158 Pearl Exim codes on every screen (owner 23-12-2026). READ-ONLY: new lookup functions + scan_lookup / stock_search_f understand the new codes.
-- No table, row, serial, barcode or QR is changed. Old numbers (P1080, B22095, CH_1062, PKT-12, S20140, "22095") are always looked up FIRST,
-- a new code (B · PE27-JUL01 · 01, CH · PE27-JUL01 · C6, S10-0123 …) only when no old number matches.
-- Naming rules (locked 23-12-2026): a moved batch keeps its first machine; a block keeps the batch it was GROWN in (where it sits now is `now`);
-- a seed's size is 08 / 10 / 20 and its serial is never cut. A code may be shared: then the caller gets a list to choose from.

-- "PE27/JUL01-26" → origin PE27, key JUL01, yy 26 · "JULY-01-26" → JUL01 / 26 · "NOV-26-02" (Kodllin order) → NOV02 / 26 · "PE05/P00352" → PE05, P00352
-- (the same rules as parseRunCode in src/lib/peCode.ts)
create or replace function public.pe_run_parts(p_run text, out origin text, out key text, out yy text) language plpgsql immutable set search_path = public as $$
declare r text := upper(trim(coalesce(p_run, ''))); m text[];
  mon constant text := 'JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC';
begin
  loop
    m := regexp_match(r, '^(?!(?:' || mon || ')\d)([A-Z]{1,3}\d{1,3})\s*[-/·]\s*(.+)$'); exit when m is null;
    origin := coalesce(origin, pe_machine(m[1])); r := m[2];
  end loop;
  m := regexp_match(r, '^(' || mon || ')[A-Z]*[\s._/-]*(\d{1,2})(?:[\s._/''’-]*(\d{4}|\d{2}))?(?!\d)');
  if m is null then key := nullif(regexp_replace(r, '\s+', '', 'g'), ''); return; end if;
  if m[3] is not null and length(m[3]) = 2 and m[3]::int < 20 and m[2]::int >= 24 then m := array[m[1], m[3], m[2]]; end if;
  key := m[1] || lpad(m[2], 2, '0'); yy := right(m[3], 2);
end $$;
-- PE4 / pe04 → PE04
create or replace function public.pe_machine(p text) returns text language sql immutable set search_path = public as $$
  select case when upper(trim(p)) ~ '^[A-Z]+\d+$' then substring(upper(trim(p)) from '^[A-Z]+') || lpad(ltrim(substring(trim(p) from '\d+$'), '0'), greatest(2, length(ltrim(substring(trim(p) from '\d+$'), '0'))), '0') else upper(trim(p)) end
$$;

-- the permanent name of batches (null = all of the visible sites): first machine + run
create or replace function public.pe_batches(p_ids uuid[] default null)
returns table (id uuid, batch_no text, machine text, key text, yy text, trial boolean, mixed boolean, now_machine text, last_cycle int)
language sql stable security definer set search_path = public as $$
  select b.id, b.batch_no, coalesce(r.origin, im.code, fc.code, bm.code), r.key, r.yy, coalesce(b.is_trial, false),
         p_ids is not null and (select count(distinct k.chocolate_id) > 1 from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b.id and bc.deleted_at is null),
         lc.code, lc.cycle_no
    from batches b
    left join machines im on im.id = b.ident_machine_id left join machines bm on bm.id = b.machine_id
    left join lateral (select m.code, c.run_no from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null
                        order by c.run_no is null, c.cycle_no limit 1) fc on true
    left join lateral (select m.code, c.cycle_no from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null
                        order by c.cycle_no desc limit 1) lc on true
    cross join lateral pe_run_parts(coalesce(b.ident_run, case when (pe_run_parts(fc.run_no)).yy is not null then fc.run_no end, b.batch_no, fc.run_no)) r
   where b.deleted_at is null and b.site_id = any(array(select visible_site_ids())) and (p_ids is null or b.id = any(p_ids))
$$;

-- where blocks were grown: chocolate → the block it was cut from → the seed it grew on → the first batch it sat in; with the cell in THAT batch
-- and, for a plate cut from a block, its own number ("PE05/P00352/B48/3" → 3)
create or replace function public.pe_block_home(p_ids uuid[]) returns table (id uuid, batch_id uuid, cell int, child text)
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select b.id root, b.id cur, b.parent_block_id par, b.seed_id, b.chocolate_id, b.created_at, 0 d from blocks b where b.id = any(p_ids)
    union all
    select u.root, p.id, p.parent_block_id, p.seed_id, p.chocolate_id, p.created_at, u.d + 1 from up u join blocks p on p.id = u.par where u.d < 8),
  src as (
    select u.*, (select ch.batch_id from chocolates ch where ch.id = u.chocolate_id) cb,
      coalesce((select bc.batch_id from batch_cells bc where bc.seed_id = u.seed_id and bc.deleted_at is null
                 order by bc.created_at <= u.created_at desc, case when bc.created_at <= u.created_at then bc.created_at end desc, bc.created_at limit 1),
               (select bc.batch_id from batch_cells bc where bc.block_id = u.cur and bc.deleted_at is null order by bc.created_at limit 1)) sb from up u),
  home as (select distinct on (root) root, coalesce(cb, sb) bid from src where coalesce(cb, sb) is not null
            order by root, cb is null, case when cb is not null then d else -d end),
  cel as (select distinct on (u.root) u.root, bc.cell_no, bc.block_id = u.root own from up u join home h on h.root = u.root
            join batch_cells bc on bc.batch_id = h.bid and bc.deleted_at is null and (bc.block_id = u.cur or bc.seed_id = u.seed_id)
           order by u.root, u.d, bc.block_id is null)
  select b.id, h.bid, coalesce(c.cell_no, case when h.bid is not null then substring(b.block_no from '/B(\d{1,4})(?:/|$)')::int end),
         case when b.parent_block_id is not null and not coalesce(c.own, false) then substring(b.block_no from '(?:^|/)B\d+/(\d+(?:[/-]\d+)*)$') end
    from blocks b left join home h on h.root = b.id left join cel c on c.root = b.id where b.id = any(p_ids)
$$;

-- 08 / 10 / 20: the size a seed was bought as (…/10/10/…) when it is one of these, else the nearest to its measured L / W
create or replace function public.pe_size(p_no text, p_l numeric, p_w numeric) returns int language sql immutable set search_path = public as $$
  select case when s in ('8', '08', '10', '20') then s::int when g is null or g <= 0 then null when g < 9 then 8 when g < 15 then 10 else 20 end
    from (select substring(p_no from '^\d{6}/(\d+)/\1/') s, greatest(p_l, p_w) g) x
$$;

-- everything a code needs, for pieces by id (kind, id) of the visible sites. `key` is what was asked for
create or replace function public.pe_pieces(p_seeds uuid[], p_blocks uuid[], p_chocs uuid[]) returns table (id uuid, j jsonb)
language sql stable security definer set search_path = public as $$
  with site as (select array(select visible_site_ids()) ids),
  sd as (select s.id, s.seed_no no, nullif(s.short_code, 'S') serial, s.status, s.site_id, pe_size(s.seed_no, s.length, s.width) size,
                coalesce(s.from_block_id, rec.block) src, s.from_batch_id fb, s.origin = 'slice' or rec.block is not null harvested
           from seeds s left join lateral (select i.piece_id block from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id and i.piece_type = 'block'
                                            where o.piece_type = 'seed' and o.piece_id = s.id order by o.id desc limit 1) rec on true
          where s.id = any(p_seeds)),
  hm as (select * from pe_block_home(array(select unnest(p_blocks) union select src from sd where src is not null))),
  p as (
    select 'seed' kind, s.id, s.no, s.serial, s.status, s.site_id, s.size, s.harvested, case when s.harvested then coalesce(h.batch_id, s.fb) end bid,
           case when s.harvested then h.cell end cell, null::text child, null::int cyc, false final from sd s left join hm h on h.id = s.src
    union all
    select 'block', b.id, b.block_no, b.short_code, b.status, b.site_id, null, false, h.batch_id, h.cell, h.child, null, b.status = 'finished' or b.final_at is not null
      from blocks b left join hm h on h.id = b.id where b.id = any(p_blocks)
    union all
    select 'chocolate', c.id, c.chocolate_no, c.chocolate_no, c.status, c.site_id, null, false, coalesce(c.batch_id, y.batch_id), null, null, y.cycle_no, coalesce(y.is_final, false)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.id = any(p_chocs)),
  bt as (select * from pe_batches(array(select distinct bid from p where bid is not null)))
  select p.id, jsonb_strip_nulls(jsonb_build_object('kind', p.kind, 'id', p.id, 'no', p.no, 'serial', p.serial, 'status', p.status, 'size', p.size,
           'harvested', nullif(p.harvested, false), 'final', nullif(p.final, false), 'machine', bt.machine, 'run', bt.key || coalesce('-' || bt.yy, ''),
           'cycle', p.cyc, 'cell', p.cell, 'child', p.child, 'trial', nullif(bt.trial, false), 'batch_id', bt.id, 'batch_no', bt.batch_no, 'now', nw.j))
    from p left join bt on bt.id = p.bid
    -- sitting in another batch now: that batch's name and its cell there
    left join lateral (select jsonb_build_object('batch_id', nb.id, 'batch_no', nb.batch_no, 'machine', nb.machine, 'run', nb.key || coalesce('-' || nb.yy, ''), 'cell', bc.cell_no) j
                         from batch_cells bc cross join lateral pe_batches(array[bc.batch_id]) nb
                        where p.status = 'in_batch' and bc.deleted_at is null and bc.released_at is null and bc.batch_id is distinct from p.bid
                          and ((p.kind = 'block' and bc.block_id = p.id) or (p.kind = 'seed' and bc.seed_id = p.id))
                        order by bc.created_at desc limit 1) nw on true
   where p.site_id = any((select ids from site)::uuid[])
$$;

-- pieces, batches and packets by any of their old numbers: {"B22095": {kind, no, serial, machine, run, cell, …}, "P1080": {…}, "PKT-12": {…}}
create or replace function public.piece_codes(p_keys text[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ks text[] := array(select distinct x from unnest(p_keys[1:1000]) x where x is not null and x <> ''); r jsonb;
begin
  with s as (select id, seed_no a, short_code b, barcode c from seeds where deleted_at is null and (seed_no = any(ks) or short_code = any(ks) or barcode = any(ks))),
  b as (select id, block_no a, short_code b, barcode c from blocks where deleted_at is null and (block_no = any(ks) or short_code = any(ks) or barcode = any(ks))),
  c as (select id, chocolate_no a, short_code b, barcode c from chocolates where deleted_at is null and (chocolate_no = any(ks) or short_code = any(ks) or barcode = any(ks))),
  pc as materialized (select * from pe_pieces(array(select id from s), array(select id from b), array(select id from c))),
  hit as (
    select k, pc.j, 1 o from (select * from s union all select * from b union all select * from c) x join pc on pc.id = x.id cross join lateral unnest(array[x.a, x.b, x.c]) k where k = any(ks)
    union all
    select bt.batch_no, jsonb_strip_nulls(jsonb_build_object('kind', 'batch', 'id', bt.id, 'no', bt.batch_no, 'serial', bt.batch_no, 'batch_id', bt.id, 'batch_no', bt.batch_no, 'machine', bt.machine,
             'run', bt.key || coalesce('-' || bt.yy, ''), 'cycle', bt.last_cycle, 'trial', nullif(bt.trial, false), 'mixed', nullif(bt.mixed, false),
             'now_machine', case when bt.now_machine <> bt.machine then bt.now_machine end)), 2
      from pe_batches(array(select id from batches where deleted_at is null and batch_no = any(ks))) bt
    union all
    select sb.box_no, pe_packet(sb.id), 3 from storage_boxes sb where sb.purpose = 'packet' and sb.box_no = any(ks) and sb.site_id = any(array(select visible_site_ids())))
  select coalesce(jsonb_object_agg(k, j), '{}'::jsonb) into r from (select distinct on (k) k, j from hit where j is not null order by k, o) z;
  return r;
end $$;

-- a packet: the batch most of its blocks were grown in (packet_codes, 0134, needs a chocolate; packets of older blocks have none)
create or replace function public.pe_packet(p_box uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', 'packet', 'id', sb.id, 'no', sb.box_no, 'serial', sb.box_no, 'machine', o.machine, 'run', o.run, 'cycle', y.cyc,
           'trial', nullif(o.trial, false), 'batch_id', o.id, 'batch_no', o.batch_no, 'split_seq', sb.split_seq, 'name', sb.name))
    from storage_boxes sb
    left join lateral (select x.id, x.batch_no, x.machine, x.key || coalesce('-' || x.yy, '') run, x.trial from pe_batches(array(
        select h.batch_id from pe_block_home(array(select k.id from blocks k where k.deleted_at is null
            and (k.box_id = sb.id or (k.last_box_id = sb.id and not exists (select 1 from blocks z where z.box_id = sb.id))))) h
         where h.batch_id is not null group by h.batch_id order by count(*) desc, h.batch_id limit 1)) x) o on true
    left join lateral (select max(cy.cycle_no) cyc from blocks k join chocolates ch on ch.id = k.chocolate_id join cycles cy on cy.id = ch.origin_cycle_id
                        where (k.box_id = sb.id or k.last_box_id = sb.id) and ch.batch_id = o.id) y on true
   where sb.id = p_box
$$;

-- is this text a new code, and what does it name? null = not a code
create or replace function public.pe_parse(p_q text) returns jsonb language plpgsql stable set search_path = public as $$
declare q text := regexp_replace(upper(trim(coalesce(p_q, ''))), '[–—]', '-', 'g'); m text[]; k text; mc text; ky text; y text; rest text; t text; cyc int; cel int; chi text; kinded boolean;
begin
  m := regexp_match(q, '^S(?:08|8|10|20)\s*-\s*(\d{3,9})$');
  if m is not null then return jsonb_build_object('kind', 'seed', 'barcode', '1' || lpad(m[1], 9, '0')); end if;
  m := regexp_match(q, '^(CH|PK|B|FIN|SR(?:08|8|10|20)?)[\s·:.-]+(.+)$'); kinded := m is not null;
  if kinded then k := case when m[1] like 'SR%' then 'SR' else m[1] end; q := m[2]; end if;
  m := regexp_match(q, '^([A-Z]{1,3}\d{1,3})[\s·/-]+(.+)$'); if m is null then return null; end if;
  mc := pe_machine(m[1]); if not exists (select 1 from machines where pe_machine(code) = mc) then return null; end if;
  q := m[2];
  m := regexp_match(q, '^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s-]*(\d{1,2})(?:-(\d{2}))?(?!\d)(.*)$');
  if m is not null then ky := m[1] || lpad(m[2], 2, '0'); y := m[3]; rest := m[4];
  elsif kinded then m := regexp_match(q, '^([^\s·]+)(.*)$'); ky := m[1]; rest := m[2];   -- an old Kodllin batch no. (B · PE05-P00352 · 48), only behind CH / B / …
  else return null; end if;
  foreach t in array regexp_split_to_array(trim(both ' ·' from regexp_replace(rest, '\s*·\s*|\s+', '·', 'g')), '·') loop
    if t in ('', 'TR', 'MIX', 'HOLD') then continue; end if;
    m := regexp_match(t, '^C(\d{1,3})(?:-[A-Z-]+)?$'); if m is not null then cyc := m[1]::int; continue; end if;
    m := regexp_match(t, '^(\d{1,4})(?:/(\d+(?:[/-]\d+)*))?$'); if m is not null and cel is null then cel := m[1]::int; chi := m[2]; continue; end if;
    return null;
  end loop;
  return jsonb_strip_nulls(jsonb_build_object('kind', k, 'machine', mc, 'key', ky, 'yy', y, 'cycle', cyc, 'cell', cel, 'child', chi));
end $$;

-- the pieces / batches / packets a new code names, those still in work first. p_type: only this kind (Stock tab)
create or replace function public.pe_lookup(p_q text, p_type text default null, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb := pe_parse(p_q); k text := q->>'kind'; bids uuid[]; sites uuid[] := array(select visible_site_ids()); res jsonb;
begin
  if q is null then return null; end if;
  if k = 'seed' then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb) into res from pe_pieces(array(select id from seeds where barcode = q->>'barcode' and deleted_at is null), '{}', '{}') x where coalesce(p_type, 'seed') = 'seed';
    return res;
  end if;
  bids := array(select id from pe_batches() where machine = q->>'machine' and key = q->>'key' and (q->>'yy' is null or yy = q->>'yy'));
  if k is null and p_type is null then
    select coalesce(jsonb_agg(piece_codes(array[b.batch_no])->b.batch_no order by b.status in ('loaded', 'growing') desc, b.loaded_at desc), '[]'::jsonb) into res
      from batches b where b.id = any(bids) and b.batch_no is not null;
    return res;
  end if;
  if k = 'PK' then
    if p_type is not null then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(z.j order by z.j->>'no'), '[]'::jsonb) into res from (select pe_packet(id) j from storage_boxes where purpose = 'packet' and active and site_id = any(sites)) z
     where (z.j->>'batch_id')::uuid = any(bids) and (q->>'cycle' is null or z.j->>'cycle' is null or z.j->>'cycle' = q->>'cycle');
    return res;
  end if;
  with par as (select b.id from blocks b where b.deleted_at is null and (b.chocolate_id in (select id from chocolates where batch_id = any(bids))
                  or b.id in (select block_id from batch_cells where batch_id = any(bids) and deleted_at is null)
                  or b.seed_id in (select seed_id from batch_cells where batch_id = any(bids) and deleted_at is null and seed_id is not null))),
  kid as (with recursive t as (select id, 0 d from par union select b.id, t.d + 1 from blocks b join t on b.parent_block_id = t.id where b.deleted_at is null and t.d < 8) select distinct id from t),
  hit as (select x.j from pe_pieces(
      case when coalesce(k, 'SR') = 'SR' and coalesce(p_type, 'seed') = 'seed' then array(select s.id from seeds s where s.deleted_at is null and (s.from_batch_id = any(bids) or s.from_block_id in (select id from kid)
             or s.id in (select o.piece_id from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id where o.piece_type = 'seed' and i.piece_id in (select id from kid)))) else '{}' end,
      case when coalesce(k, 'B') in ('B', 'FIN') and coalesce(p_type, 'block') = 'block' then array(select id from kid) else '{}' end,
      case when coalesce(k, 'CH') = 'CH' and coalesce(p_type, 'chocolate') = 'chocolate' then array(select c.id from chocolates c left join cycles y on y.id = c.origin_cycle_id
             where c.deleted_at is null and coalesce(c.batch_id, y.batch_id) = any(bids)) else '{}' end) x
    where (x.j->>'batch_id')::uuid = any(bids) and (q->>'cell' is null or x.j->>'cell' = q->>'cell') and (q->>'child' is null or x.j->>'child' = q->>'child')
      and (q->>'cycle' is null or x.j->>'cycle' = q->>'cycle') and (k is distinct from 'FIN' or (x.j->>'final')::boolean) and (k is distinct from 'SR' or (x.j->>'harvested')::boolean))
  select coalesce(jsonb_agg(j order by o, n, c, s), '[]'::jsonb) into res
    from (select j, (j->>'status' in ('consumed', 'scrapped', 'issued')) o, (j->>'cell')::int n, -(j->>'cycle')::int c, j->>'serial' s from hit order by 2, 3, 4, 5 limit p_limit) z;
  return res;
end $$;

revoke all on function public.pe_run_parts(text), public.pe_machine(text), public.pe_batches(uuid[]), public.pe_block_home(uuid[]), public.pe_size(text, numeric, numeric),
  public.pe_pieces(uuid[], uuid[], uuid[]), public.pe_packet(uuid), public.pe_parse(text) from public, anon, authenticated;
revoke all on function public.piece_codes(text[]), public.pe_lookup(text, text, int) from public, anon;
grant execute on function public.piece_codes(text[]), public.pe_lookup(text, text, int) to authenticated;

-- ---- scan_lookup: as in 0148, plus the new codes when no old number matches; several pieces → {type: 'choose', options: […]} ----
do $$
declare d text := pg_get_functiondef('public.scan_lookup(text)'::regprocedure); a text;
begin
  if position('pe_lookup' in d) = 0 then
    a := '  if pid is null then return null; end if;';
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '0158: scan_lookup is not the version this was written for'; end if;
    d := replace(d, a, $x$  if pid is null then   -- a new Pearl Exim code (0158); shared by several: the person chooses
    alt := pe_lookup(p_code);
    if jsonb_array_length(coalesce(alt, '[]'::jsonb)) > 1 then return jsonb_build_object('type', 'choose', 'id', '', 'no', p_code, 'options', alt); end if;
    if jsonb_array_length(coalesce(alt, '[]'::jsonb)) = 1 then
      t := alt->0->>'kind'; pid := (alt->0->>'id')::uuid; pno := alt->0->>'no'; if t = 'batch' then bat := pid; elsif t = 'chocolate' then bat := (select batch_id from chocolates where id = pid); end if;
      if t = 'packet' then return jsonb_build_object('type', t, 'id', pid, 'no', pno); end if;
    end if;
  end if;
$x$ || a);
    if position('pj uuid;' in d) = 0 then raise exception '0158: scan_lookup declarations changed'; end if;
    d := regexp_replace(d, 'pj uuid;', 'pj uuid; alt jsonb;');
    execute d;
  end if;
end $$;

-- ---- stock_search_f: the search as it was; only when it finds nothing and the text is a new code, the pieces that code names ----
create or replace function public.stock_id_ok(p_id uuid, f jsonb) returns boolean language sql immutable as $$ select f->'ids' is null or f->'ids' ? p_id::text $$;
do $$
declare d text := pg_get_functiondef('public.stock_search_f_core(text,text,text,uuid,jsonb,integer,integer)'::regprocedure); n int;
begin
  if position('stock_id_ok' in d) = 0 then
    n := (length(d) - length(replace(d, 'stock_filter_ok(', ''))) / length('stock_filter_ok(');
    if n <> 6 then raise exception '0158: stock_search_f_core is not the version this was written for (% filters)', n; end if;
    d := replace(d, 'stock_filter_ok(s.', 'stock_id_ok(s.id, p_f) and stock_filter_ok(s.');
    d := replace(d, 'stock_filter_ok(b.', 'stock_id_ok(b.id, p_f) and stock_filter_ok(b.');
    d := replace(d, 'stock_filter_ok(coalesce(c.', 'stock_id_ok(c.id, p_f) and stock_filter_ok(coalesce(c.');
    if (length(d) - length(replace(d, 'stock_id_ok(', ''))) / length('stock_id_ok(') <> 6 then raise exception '0158: stock_search_f_core not patched in full'; end if;
    execute d;
  end if;
end $$;
create or replace function public.stock_search_f(p_type text, p_q text default ''::text, p_status text default 'available'::text, p_band uuid default null::uuid, p_f jsonb default '{}'::jsonb,
  p_limit integer default 100, p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare f jsonb := jsonb_strip_nulls(coalesce(p_f, '{}'::jsonb)) - 'ids'; r jsonb; ids jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  r := stock_search_f_core(p_type, short_code_to_query(coalesce(p_q, '')), p_status, p_band, f, p_limit, p_offset);
  if (r->>'total')::int = 0 and p_type in ('seed', 'block', 'chocolate') and pe_parse(p_q) is not null then
    select coalesce(jsonb_agg(x->>'id'), '[]'::jsonb) into ids from jsonb_array_elements(coalesce(pe_lookup(p_q, p_type, 1000), '[]'::jsonb)) x;
    if jsonb_array_length(ids) > 0 then r := stock_search_f_core(p_type, '', p_status, p_band, f || jsonb_build_object('ids', ids), p_limit, p_offset); end if;
  end if;
  return r;
end $function$;

-- 0176 (owner 25-12-2026): a batch, chocolate or packet is called by the machine it runs / last ran on, with "from PE26" beside it when it started elsewhere.
-- `machine` stays the first machine in every answer (blocks, harvested seeds and final blocks keep the code printed on their labels); `now_machine` is the
-- one to lead with. Both find it, in a scan and in a search. Trial runs (TR01-26) are runs, not a machine "TR01". What a USB scanner types for "·" is read.
-- Same rules as src/lib/peCode.ts and scanResolve.ts: change them together. Only functions are replaced, no signature changes.

-- "CH Â· PE09-NOV01-26 Â· C3" (a scanner set to another keyboard / code page types the middle dot as Â·, À, ú, ┬╖ or ?) → one middle dot
create or replace function public.pe_clean(p text) returns text language sql immutable set search_path = public as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(translate(coalesce(p, ''), '–—‑−', '----'), '\s*[^\x20-\x7E’]+\s*', ' · ', 'g'), '\s+[?]+(\s+|$)', ' · ', 'g'), '\s+-\s+', ' · ', 'g')) $$;
revoke all on function public.pe_clean(text) from public, anon; grant execute on function public.pe_clean(text) to authenticated;

CREATE OR REPLACE FUNCTION public.pe_run_parts(p_run text, OUT origin text, OUT key text, OUT yy text)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare r text := upper(trim(coalesce(p_run, ''))); m text[];
  mon constant text := 'JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|TR';
begin
  loop
    m := regexp_match(r, '^(?!(?:' || mon || ')\d)([A-Z]{1,3}\d{1,3})(?:\s*[-/·]\s*|\s+)(.+)$'); exit when m is null;
    origin := coalesce(origin, pe_machine(m[1])); r := m[2];
  end loop;
  m := regexp_match(r, '^(' || mon || ')[A-Z]*[\s._/-]*(\d{1,2})(?:[\s._/''’-]*(\d{4}|\d{2}))?(?!\d)');
  if m is null then key := nullif(regexp_replace(r, '\s+', '', 'g'), ''); return; end if;
  if m[3] is not null and length(m[3]) = 2 and m[3]::int < 20 and m[2]::int >= 24 then m := array[m[1], m[3], m[2]]; end if;
  key := m[1] || lpad(m[2], 2, '0'); yy := right(m[3], 2);
end $function$;

CREATE OR REPLACE FUNCTION public.pe_batches(p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(id uuid, batch_no text, machine text, key text, yy text, trial boolean, mixed boolean, now_machine text, last_cycle integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id, b.batch_no, coalesce(r.origin, pe_machine(coalesce(im.code, fc.code, bm.code))), r.key, r.yy, coalesce(b.is_trial, false),
         p_ids is not null and (select count(distinct k.chocolate_id) > 1 from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b.id and bc.deleted_at is null),
         pe_machine(lc.code), lc.cycle_no
    from batches b
    left join machines im on im.id = b.ident_machine_id left join machines bm on bm.id = b.machine_id
    left join lateral (select m.code, c.run_no from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null
                        order by c.run_no is null, c.cycle_no limit 1) fc on true
    left join lateral (select m.code, c.cycle_no from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null and c.status <> 'cancelled'
                        order by c.cycle_no desc limit 1) lc on true
    cross join lateral pe_run_parts(coalesce(b.ident_run, case when (pe_run_parts(fc.run_no)).yy is not null then fc.run_no end, b.batch_no, fc.run_no)) r
   where b.deleted_at is null and b.site_id = any(array(select visible_site_ids())) and (p_ids is null or b.id = any(p_ids))
$function$;

CREATE OR REPLACE FUNCTION public.pe_parse(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare q text := upper(pe_clean(p_q)); m text[]; k text; mc text; ky text; y text; rest text; t text; cyc int; cel int; chi text; kinded boolean;
begin
  m := regexp_match(q, '^S(?:08|8|10|20)\s*-\s*(\d{3,9})$');
  if m is not null then return jsonb_build_object('kind', 'seed', 'barcode', '1' || lpad(m[1], 9, '0')); end if;
  m := regexp_match(q, '^(CH|PK|B|FIN|SR(?:08|8|10|20)?)[\s·:.-]+(.+)$'); kinded := m is not null;
  if kinded then k := case when m[1] like 'SR%' then 'SR' else m[1] end; q := m[2]; end if;
  m := regexp_match(q, '^([A-Z]{1,3}\d{1,3})[\s·/-]+(.+)$'); if m is null then return null; end if;
  mc := pe_machine(m[1]); if not exists (select 1 from machines where pe_machine(code) = mc) then return null; end if;
  q := m[2];
  m := regexp_match(q, '^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|TR)[A-Z]*[\s-]*(\d{1,2})(?:-(\d{2}))?(?!\d)(.*)$');
  if m is not null then ky := m[1] || lpad(m[2], 2, '0'); y := m[3]; rest := m[4];
  elsif kinded then m := regexp_match(q, '^([^\s·]+)(.*)$'); ky := m[1]; rest := m[2];   -- an old Kodllin batch no. (B · PE05-P00352 · 48), only behind CH / B / …
  else return null; end if;
  foreach t in array regexp_split_to_array(trim(both ' ·' from regexp_replace(rest, '\s*·\s*|\s+', '·', 'g')), '·') loop
    if t in ('', '-', 'TR', 'MIX', 'HOLD') then continue; end if;
    m := regexp_match(t, '^C(\d{1,3})(?:-[A-Z-]+)?$'); if m is not null then cyc := m[1]::int; continue; end if;
    m := regexp_match(t, '^(\d{1,4})(?:/(\d+(?:[/-]\d+)*))?$'); if m is not null and cel is null then cel := m[1]::int; chi := m[2]; continue; end if;
    return null;
  end loop;
  return jsonb_strip_nulls(jsonb_build_object('kind', k, 'machine', mc, 'key', ky, 'yy', y, 'cycle', cyc, 'cell', cel, 'child', chi));
end $function$;

CREATE OR REPLACE FUNCTION public.pe_pieces(p_seeds uuid[], p_blocks uuid[], p_chocs uuid[])
 RETURNS TABLE(id uuid, j jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with site as (select array(select visible_site_ids()) ids),
  sd as (select s.id, s.seed_no no, nullif(s.short_code, 'S') serial, s.status, s.site_id, pe_size(s.seed_no, s.length, s.width) size,
                coalesce(s.from_block_id, rec.block) src, s.from_batch_id fb, s.origin = 'slice' or rec.block is not null harvested
           from seeds s left join lateral (select i.piece_id block from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id and i.piece_type = 'block'
                                            where o.piece_type = 'seed' and o.piece_id = s.id order by o.id desc limit 1) rec on true
          where s.id = any(p_seeds)),
  hm as (select * from pe_block_home(array(select unnest(p_blocks) union select src from sd where src is not null))),
  p as (
    select 'seed' kind, s.id, s.no, s.serial, s.status, s.site_id, s.size, s.harvested, case when s.harvested then coalesce(h.batch_id, s.fb) end bid,
           case when s.harvested then h.cell end cell, null::text child, null::int cyc, null::text ran, false final from sd s left join hm h on h.id = s.src
    union all
    select 'block', b.id, b.block_no, b.short_code, b.status, b.site_id, null, false, h.batch_id, h.cell, h.child, null, null, b.status = 'finished' or b.final_at is not null
      from blocks b left join hm h on h.id = b.id where b.id = any(p_blocks)
    union all
    select 'chocolate', c.id, c.chocolate_no, c.chocolate_no, c.status, c.site_id, null, false, coalesce(c.batch_id, y.batch_id), null, null, y.cycle_no, (select pe_machine(m.code) from machines m where m.id = y.machine_id), coalesce(y.is_final, false)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.id = any(p_chocs)),
  pkt as (select sb.id, sb.box_no, count(*) filter (where z.box_id is not null) n_in, count(*) filter (where z.box_id is null and z.status in ('available', 'at_laser', 'at_polish')) n_out
            from storage_boxes sb join blocks z on coalesce(z.box_id, z.last_box_id) = sb.id and z.deleted_at is null
           where sb.purpose = 'packet' and sb.id in (select coalesce(q.box_id, q.last_box_id) from blocks q where q.id = any(p_blocks)) group by sb.id, sb.box_no),
  bt as (select * from pe_batches(array(select distinct bid from p where bid is not null)))
  select p.id, jsonb_strip_nulls(jsonb_build_object('kind', p.kind, 'id', p.id, 'no', p.no, 'serial', p.serial, 'status', p.status, 'size', p.size,
           'harvested', nullif(p.harvested, false), 'final', nullif(p.final, false), 'machine', bt.machine, 'run', bt.key || coalesce('-' || bt.yy, ''),
           'cycle', p.cyc, 'cell', p.cell, 'child', p.child, 'trial', nullif(bt.trial, false), 'batch_id', bt.id, 'batch_no', bt.batch_no, 'now_machine', case when p.kind = 'chocolate' and p.ran <> bt.machine then p.ran end, 'now', nw.j, 'pk', case when pk.id is not null then jsonb_build_object('no', pk.box_no, 'in', kb.box_id is not null, 'n', case when kb.box_id is not null then pk.n_in else pk.n_out end) end))   -- pk: 0159
    from p left join bt on bt.id = p.bid
    -- sitting in another batch now: that batch's name and its cell there
    left join lateral (select jsonb_build_object('batch_id', nb.id, 'batch_no', nb.batch_no, 'machine', nb.machine, 'now_machine', case when nb.now_machine <> nb.machine then nb.now_machine end, 'run', nb.key || coalesce('-' || nb.yy, ''), 'cell', bc.cell_no) j
                         from batch_cells bc cross join lateral pe_batches(array[bc.batch_id]) nb
                        where p.status = 'in_batch' and bc.deleted_at is null and bc.released_at is null and bc.batch_id is distinct from p.bid
                          and ((p.kind = 'block' and bc.block_id = p.id) or (p.kind = 'seed' and bc.seed_id = p.id))
                        order by bc.created_at desc limit 1) nw on true
    left join blocks kb on p.kind = 'block' and kb.id = p.id
    left join pkt pk on pk.id = coalesce(kb.box_id, kb.last_box_id)
   where p.site_id = any((select ids from site)::uuid[])
$function$;

CREATE OR REPLACE FUNCTION public.pe_packet(p_box uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_strip_nulls(jsonb_build_object('kind', 'packet', 'id', sb.id, 'no', sb.box_no, 'serial', sb.box_no, 'machine', o.machine, 'now_machine', nullif(coalesce(y.ran, o.now_machine), o.machine), 'run', o.run, 'cycle', y.cyc,
           'trial', nullif(o.trial, false), 'batch_id', o.id, 'batch_no', o.batch_no, 'split_seq', sb.split_seq, 'name', sb.name))
    from storage_boxes sb
    left join lateral (select x.id, x.batch_no, x.machine, x.now_machine, x.key || coalesce('-' || x.yy, '') run, x.trial from pe_batches(array(
        select h.batch_id from pe_block_home(array(select k.id from blocks k where k.deleted_at is null
            and (k.box_id = sb.id or (k.last_box_id = sb.id and not exists (select 1 from blocks z where z.box_id = sb.id))))) h
         where h.batch_id is not null group by h.batch_id order by count(*) desc, h.batch_id limit 1)) x) o on true
    left join lateral (select cy.cycle_no cyc, pe_machine(mm.code) ran from blocks k join chocolates ch on ch.id = k.chocolate_id join cycles cy on cy.id = ch.origin_cycle_id left join machines mm on mm.id = cy.machine_id
                        where (k.box_id = sb.id or k.last_box_id = sb.id) and ch.batch_id = o.id order by cy.cycle_no desc limit 1) y on true
   where sb.id = p_box
$function$;

CREATE OR REPLACE FUNCTION public.packet_codes(p_ids uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(sb.id::text, jsonb_build_object('box_no', sb.box_no, 'split_seq', sb.split_seq, 'name', sb.name,
      'machine', o.machine, 'now_machine', case when o.ran <> o.machine then o.ran end, 'run', o.run, 'cycle', o.cycle_no, 'trial', coalesce(o.is_trial, false), 'chocolate', o.chocolate)), '{}'::jsonb)
  from storage_boxes sb
  left join lateral (
    select mm.code machine, mr.code ran, bt.ident_run run, cy.cycle_no, bt.is_trial, coalesce(ch.short_code, ch.chocolate_no) chocolate
      from blocks k left join chocolates ch on ch.id = k.chocolate_id left join cycles cy on cy.id = ch.origin_cycle_id
      left join batches bt on bt.id = coalesce(ch.batch_id, cy.batch_id) left join machines mm on mm.id = coalesce(bt.ident_machine_id, cy.machine_id) left join machines mr on mr.id = cy.machine_id
     where (k.box_id = sb.id or (k.last_box_id = sb.id and not exists (select 1 from blocks z where z.box_id = sb.id))) and k.deleted_at is null
     group by mm.code, mr.code, bt.ident_run, cy.cycle_no, bt.is_trial, ch.short_code, ch.chocolate_no order by count(*) desc limit 1) o on true
  where sb.id = any(p_ids) and sb.site_id = any(array(select visible_site_ids())) $function$;

CREATE OR REPLACE FUNCTION public.pe_lookup(p_q text, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 60)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q jsonb := pe_parse(p_q); k text := q->>'kind'; bids uuid[]; sites uuid[] := array(select visible_site_ids()); res jsonb; mc text; near uuid[];
begin
  if q is null then return null; end if;
  if k = 'seed' then
    select coalesce(jsonb_agg(x.j), '[]'::jsonb) into res from pe_pieces(array(select id from seeds where barcode = q->>'barcode' and deleted_at is null), '{}', '{}') x where coalesce(p_type, 'seed') = 'seed';
    return res;
  end if;
  -- 0176: by the machine it is called by now, the one it started on (every label printed before) and, for a chocolate, any machine it ran on in between
  mc := q->>'machine';
  select array_agg(b.id), array_agg(b.id) filter (where mc in (b.machine, b.now_machine)) into bids, near from pe_batches() b
   where b.key = q->>'key' and (q->>'yy' is null or b.yy = q->>'yy')
     and (mc in (b.machine, b.now_machine) or exists (select 1 from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null and pe_machine(m.code) = mc));
  bids := coalesce(bids, '{}');
  if k is null and p_type is null then
    select coalesce(jsonb_agg(piece_codes(array[b.batch_no])->b.batch_no order by b.status in ('loaded', 'growing') desc, b.loaded_at desc), '[]'::jsonb) into res
      from batches b where b.id = any(coalesce(near, bids)) and b.batch_no is not null;
    return res;
  end if;
  if k = 'PK' then
    if p_type is not null then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(z.j order by z.j->>'no'), '[]'::jsonb) into res from (select pe_packet(id) j from storage_boxes where purpose = 'packet' and active and site_id = any(sites)) z
     where (z.j->>'batch_id')::uuid = any(bids) and mc in (z.j->>'machine', z.j->>'now_machine') and (q->>'cycle' is null or z.j->>'cycle' is null or z.j->>'cycle' = q->>'cycle');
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
    from (select j, (j->>'status' in ('consumed', 'scrapped', 'issued')) o, (j->>'cell')::int n, -(j->>'cycle')::int c, j->>'serial' s from hit
           -- a block / seed is called by its first machine: the ones of a batch that is on that machine now only when none has the name itself
           where case when j->>'kind' = 'chocolate' then mc in (j->>'machine', j->>'now_machine')
                      when k in ('B', 'FIN', 'SR') then j->>'machine' = mc or not exists (select 1 from hit h2 where h2.j->>'machine' = mc) else true end
           order by 2, 3, 4, 5 limit p_limit) z;
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.scan_lookup(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q text := upper(trim(coalesce(p_code, ''))); me uuid := current_person_id(); t text; pid uuid; pno text; bat uuid; hid uuid; lj uuid; pj uuid; alt jsonb; m text[];
begin
  if q = '' then return null; end if;
  -- 0176: a label of today carries the name AND its own number ("CH PE12-NOV01-26 C4 CH-1110", "PK PE13-NOV01-26 C4 P1120"): the number decides
  m := regexp_match(upper(pe_clean(p_code)), '^(?:CH|PK|B|FIN|SR\d{0,2})\s.*\s(CH[-_]\d+|PKT-\d+|[SB]\d{3,}|(?:[A-Z]{1,3}\d+/)?P\d{3,})$'); if m is not null then q := regexp_replace(m[1], '^CH-', 'CH_'); end if;
  select 'chocolate', id, chocolate_no, batch_id into t, pid, pno, bat from chocolates
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(chocolate_no) = q) limit 1;
  if pid is null then select 'block', id, block_no into t, pid, pno from blocks
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(block_no) = q) limit 1; end if;
  if pid is null then select 'seed', id, seed_no into t, pid, pno from seeds
    where site_id in (select visible_site_ids()) and deleted_at is null and (upper(short_code) = q or upper(barcode) = q or upper(seed_no) = q) limit 1; end if;
  if pid is null then select 'batch', id, batch_no, id into t, pid, pno, bat from batches
    where site_id in (select visible_site_ids()) and deleted_at is null and upper(batch_no) = q limit 1; end if;
  if pid is null then select 'machine', id, code into t, pid, pno from machines
    where site_id in (select visible_site_ids()) and deleted_at is null and upper(code) = q limit 1;
    if pid is not null then return jsonb_build_object('type', t, 'id', pid, 'no', pno, 'code', pno); end if; end if;
  if pid is null then select 'packet', id, box_no into t, pid, pno from storage_boxes
    where site_id in (select visible_site_ids()) and upper(box_no) = q limit 1;
    if pid is not null then return jsonb_build_object('type', t, 'id', pid, 'no', pno); end if; end if;
  if pid is null then   -- a new Pearl Exim code (0158); shared by several: the person chooses
    alt := pe_lookup(p_code);
    if jsonb_array_length(coalesce(alt, '[]'::jsonb)) > 1 then return jsonb_build_object('type', 'choose', 'id', '', 'no', p_code, 'options', alt); end if;
    if jsonb_array_length(coalesce(alt, '[]'::jsonb)) = 1 then
      t := alt->0->>'kind'; pid := (alt->0->>'id')::uuid; pno := alt->0->>'no'; if t = 'batch' then bat := pid; elsif t = 'chocolate' then bat := (select batch_id from chocolates where id = pid); end if;
      if t = 'packet' then return jsonb_build_object('type', t, 'id', pid, 'no', pno); end if;
    end if;
  end if;
  if pid is null then return null; end if;
  -- open laser / polish job holding it (or the batch)
  select i.job_id into lj from laser_job_inputs i join laser_jobs j on j.id = i.job_id
    where i.status = 'pending' and j.status in ('issued', 'partly_received') and (i.piece_id = pid or j.batch_id = pid) limit 1;
  select pp.job_id into pj from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id
    where j.status = 'issued' and (pp.piece_id = pid or j.batch_id = pid) limit 1;
  -- a handover waiting for ME that holds it
  select h.id into hid from handovers h where h.status = 'pending_receipt' and handover_for_me(h, me)
    and (h.id in (lj, pj) or h.pieces @> jsonb_build_array(jsonb_build_object('id', pid))
      or exists (select 1 from dept_transfer_lines l where l.transfer_id = h.id and l.piece_id = pid)
      or exists (select 1 from owner_issue_pieces op where op.issue_id = h.id and op.piece_id = pid)) limit 1;
  return jsonb_strip_nulls(jsonb_build_object('type', t, 'id', pid, 'no', pno, 'batch_id', bat, 'handover_id', hid, 'laser_job_id', lj, 'polish_job_id', pj));
end $function$;

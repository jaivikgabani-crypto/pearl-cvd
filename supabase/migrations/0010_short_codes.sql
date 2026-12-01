-- Short piece codes (owner decision B, 01-12-2026): an everyday name next to the long Kodllin number.
-- Seed S3684 = barcode 1000003684 · Block B3462 = barcode 3000003462 · Chocolate C527 = CH_527. Never changes, always unique.
alter table seeds      add column short_code text generated always as ('S' || ltrim(substr(barcode, 2), '0')) stored;
alter table blocks     add column short_code text generated always as ('B' || ltrim(substr(barcode, 2), '0')) stored;
alter table chocolates add column short_code text generated always as ('C' || substring(chocolate_no from 4)) stored;
create unique index seeds_short_code on seeds (short_code) where short_code is not null;
create unique index blocks_short_code on blocks (short_code) where short_code is not null;
create unique index chocolates_short_code on chocolates (short_code) where short_code is not null;

-- S3684 / b3462 / C527 → the barcode or CH number the lookups already understand
create or replace function short_code_to_query(p text) returns text language sql immutable as $$
  select case
    when upper(trim(p)) ~ '^S\d+$' then '1' || lpad(substr(trim(p), 2), 9, '0')
    when upper(trim(p)) ~ '^B\d+$' then '3' || lpad(substr(trim(p), 2), 9, '0')
    when upper(trim(p)) ~ '^C\d+$' then 'CH_' || substr(trim(p), 2)
    else trim(p) end $$;

alter function piece_history(text) rename to piece_history_core;
create or replace function piece_history(p_query text) returns jsonb
language sql stable security definer set search_path = public as $$ select piece_history_core(short_code_to_query(p_query)) $$;

alter function stock_search(text, text, text, uuid, int, int) rename to stock_search_core;
create or replace function stock_search(p_type text, p_q text default '', p_status text default 'available', p_band uuid default null, p_limit int default 100, p_offset int default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  select stock_search_core(p_type, short_code_to_query(coalesce(p_q, '')), p_status, p_band, p_limit, p_offset) $$;

revoke all on function piece_history_core(text), stock_search_core(text, text, text, uuid, int, int) from public, anon, authenticated;
revoke all on function piece_history(text), stock_search(text, text, text, uuid, int, int) from public, anon;
grant execute on function piece_history(text), stock_search(text, text, text, uuid, int, int), short_code_to_query(text) to authenticated;

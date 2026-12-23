-- 0160: least privilege for internal helpers and tables (weekly security 24-12-2026).
-- Needs a Neon migration (owner applies). Safe to run again. No screen changes.

-- 1. The one SECURITY INVOKER plpgsql function added since 0129 without a fixed search_path.
alter function public.admin_overrides_immutable() set search_path = public, pg_temp;

-- 2. SECURITY DEFINER helpers that read past row security and do not check the device or person themselves.
--    No screen calls them; every caller is itself SECURITY DEFINER (same owner), so those calls keep working.
revoke execute on function
  public.batch_weight_now(uuid),
  public.box_misfit(public.storage_boxes, uuid),
  public.cell_latest_height(uuid),
  public.chocolate_is_final(uuid),
  public.chocolate_laser_pending(uuid),
  public.handover_piece(text, uuid),
  public.handover_wait_text(public.handovers),
  public.number_taken(text, text, bigint),
  public.piece_where(text, uuid, text)
from public, anon, authenticated;

-- 3. Internal tables: row security already denies every row (no policy), but the blanket grants stayed.
--    Only SECURITY DEFINER functions and the owner's scripts use them.
revoke all on table public._migrations, public.import_raw, public.number_sequences from anon, authenticated;

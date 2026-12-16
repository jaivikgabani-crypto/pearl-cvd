-- 0129: pin search_path on the 10 SECURITY INVOKER plpgsql functions that had none
-- (Supabase lint function_search_path_mutable; same 10 on production Neon, weekly security 16-12-2026).
-- Same effective path as today ("$user", public), so behaviour is unchanged. plpgsql is never inlined,
-- so this costs nothing. The 15 SQL-language ones are deliberately left alone: a SET clause stops inlining
-- (can/has_role/is_device/device_allows/band_for_height run inside RLS policies).
-- Needs a Neon migration (owner applies).
alter function public.app_std_table(regclass)                              set search_path = public, pg_temp;
alter function public.app_touch_updated_at()                               set search_path = public, pg_temp;
alter function public.block_leave_box()                                    set search_path = public, pg_temp;
alter function public.chocolate_leave_box()                                set search_path = public, pg_temp;
alter function public.current_person_session_id()                          set search_path = public, pg_temp;
alter function public.floor_reading_add_guard()                            set search_path = public, pg_temp;
alter function public.handover_prev_location()                             set search_path = public, pg_temp;
alter function public.people_owner_follows_role()                          set search_path = public, pg_temp;
alter function public.polish_side(text, integer, text)                     set search_path = public, pg_temp;
alter function public.stock_num_match(text, numeric, numeric, numeric, numeric) set search_path = public, pg_temp;

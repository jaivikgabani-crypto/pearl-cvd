-- Admin → People was empty (owner 09-12-2026: "no option to make owner"). people is readable column by column
-- (pin_hash stays hidden); 0073 added is_owner but not to that list, so the admin page's read of people was refused.
grant select (is_owner) on public.people to authenticated;

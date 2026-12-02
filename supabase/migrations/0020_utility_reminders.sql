-- RO water and water tank were used only once in Kodllin: no "due" reminder until the admin sets one (Admin → Utilities).
update utility_forms set every_hours = 0 where code in ('ro_water', 'tank') and every_hours in (24);

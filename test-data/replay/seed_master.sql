-- Replay master data (rule 0.3: master data by SQL only). Machines PE01–PE30, MASMA/SACHIN sites, checklist template
-- and most closure reasons already come from the migrations (0003_seed_masters + Kodllin lists).
-- PINs: each staff member gets their own 4-digit PIN (see test-data/replay/staff.json).
do $$ declare masma uuid := (select id from sites where code = 'MASMA'); begin
  insert into recipes(name, sort_order) select r, 10 + i from unnest(array['M-1','P-1']) with ordinality as t(r, i)
    where not exists (select 1 from recipes where name = r);
  -- reasons written on the sheets that the Kodllin list does not have
  insert into closure_reasons(code, name) select c, n from (values ('ARC','Auto Recipe Closed'), ('VENT','Auto Shut - Ventilation Error'),
    ('POHT','Pcs Over Height')) v(c, n) where not exists (select 1 from closure_reasons where code = c);
  insert into people(name, role, home_site_id, pin_hash)
  select s.name, s.role::app_role, masma, extensions.crypt(s.pin, extensions.gen_salt('bf', 6))
  from (values ('Gopal','supervisor','1101'), ('SD','operator','1102'), ('SP','operator','1103'), ('AY','operator','1104'),
               ('DK','operator','1105'), ('Roshan','operator','1106'), ('Jayesh','operator','1107'), ('Raj','operator','1108'),
               ('JS','operator','1109'), ('RJ','operator','1110'), ('Sauvendra','operator','1111'), ('Jaivik','admin','1112'),
               -- one test person per working screen (owner 08-12-2026)
               ('Lalit','laser','1113'), ('Pinal','polish','1114'), ('Amit','admin','1115')) s(name, role, pin)
  where not exists (select 1 from people p where p.name = s.name);
  update people set is_owner = true where name = 'Jaivik' and role = 'admin';
end $$;

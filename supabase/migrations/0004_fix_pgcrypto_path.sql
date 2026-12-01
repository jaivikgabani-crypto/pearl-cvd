-- On Supabase, pgcrypto (crypt / gen_salt) lives in the "extensions" schema.
alter function open_person_session(uuid, uuid, text) set search_path = public, extensions;
alter function set_person_pin(uuid, text) set search_path = public, extensions;

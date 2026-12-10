# Skipped items
Format: `- YYYY-MM-DD | <job> | <item / Sentry id / issue> | <reason after 2 failed attempts>`

- 2026-12-10 | weekly-security | advisors anon_security_definer_function_executable (19) | checked on staging as anon: every data function refuses or returns nothing; revoking anon EXECUTE could break RLS helpers on the setup screen, so left as is

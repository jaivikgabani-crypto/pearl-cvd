# Skipped items
Format: `- YYYY-MM-DD | <job> | <item / Sentry id / issue> | <reason after 2 failed attempts>`

- 2026-12-10 | weekly-security | advisors anon_security_definer_function_executable (19) | checked on staging as anon: every data function refuses or returns nothing; revoking anon EXECUTE could break RLS helpers on the setup screen, so left as is
- 2026-12-10 lighthouse: lhci-login never gets past the person picker (final screenshot = 'Who are you?'), so the reading page is not really measured; tried a save-wait before closing the tab, no change. Next idea: check whether LHCI swallows puppeteerScript errors (wrong PIN?) and whether each run gets a fresh profile.
- 2026-12-28 | weekly-speed | index on job_id for polish_job_pieces / laser_job_outputs | measured, not worth a migration yet: one look-up 0.04-0.09 ms on Neon, about 0.005 ms with the index on a local copy of the same size (624 / 361 rows); do it when the tables pass a few thousand rows

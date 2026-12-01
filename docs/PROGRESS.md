# Progress

## Phase 0 · Kodllin rescue backup — DONE (01-12-2026)
- [x] All Kodllin data (lists + per-record details) downloaded read-only; counts match Kodllin totals
- [x] 12,587 photos (14 GB) downloaded
- [x] Everything in Google Drive "Kodllin Backup 01-12-2026" (sizes verified)
- [ ] Second offline copy on external disk (owner)
- [ ] Final top-up export just before cutover

## Phase 1 · Foundation — BUILT, awaiting deploy + owner OK
- [x] Next.js PWA (manifest, icons, service worker), Tailwind
- [x] Supabase schema: companies, sites, areas, departments, stock locations, people, person_sites, devices, person_sessions, masters, machines, machine models, checklists, settings, number sequences, audit log, sync inbox
- [x] RLS by role + site; audit triggers on every table
- [x] Masters seeded from Kodllin (30 machines, 41 reasons, 27 sizes, 92 moly types, colors, stress, processes, 8-step checklist)
- [x] Device sign-in, person picker, PIN pad (online + offline), first-PIN setup, PIN reset, lockout
- [x] Outbox + sync badge (pending / offline / conflicts / last sync)
- [x] Machine board grouped by site → area (offline copy)
- [x] Admin: people, add machine (code suggestion), devices (server route creates sign-in account)
- [x] Tests: 15 unit (formulas, IDs, outbox, PIN) · 18 database (RLS/PIN/sync) · 11 end-to-end on phone viewport incl. offline
- [ ] Push to GitHub (waiting for repo `pearl-cvd`)
- [ ] Deploy to Vercel + install on an Android phone (waiting for Vercel access)
- [ ] Create first office device + owner admin

## Phase 2 · Machine floor core — next

# Decisions (one line each)

- 2026-12-01 Stack fixed: Next.js 15 (App Router, TS) PWA + Tailwind, Supabase (Mumbai, ap-south-1), Vercel.
- 2026-12-01 Multi-company, multi-site from Phase 1: Masma = Pearl, Sachin = Authentic Diamond Mfg. Sachin created inactive until commissioning.
- 2026-12-01 Sachin reactor code prefix NOT decided yet → `sites.machine_code_prefix` setting (default PE); the add-machine form suggests the next code from it.
- 2026-12-01 Sachin expected 50–60 reactors (unconfirmed) → board grouped site → area, sized for 100+ machines.
- 2026-12-01 Pearl ↔ Authentic movements: both job work and sales will be supported (Phase P).
- 2026-12-01 Identity: phone/PC signs in once as a device (Supabase auth user ↔ `devices`); a person acts after a 4-digit PIN; person-session id sent in `x-person-session` header; RLS uses it for role + site.
- 2026-12-01 PINs: bcrypt via pgcrypto (server) and bcryptjs (offline check against cached hash); 5 wrong → 5-minute lock (server and per phone).
- 2026-12-01 First PIN is set by the person on first use; supervisor/admin can clear it (reset).
- 2026-12-01 Offline sessions are pushed as `person_session.open_offline` with `offline_verified = true` for audit.
- 2026-12-01 Sync: Dexie outbox → `sync_push` RPC, idempotent by client UUID; rejected items stored as `conflict`, never dropped.
- 2026-12-01 Human-readable numbers (batch, chocolate, block, barcodes) assigned server-side via `next_number()`; never on the phone.
- 2026-12-01 Masters seeded from the Kodllin backup (scripts/gen_seed_masters.py); closure-reason categories left empty for the factory to set (not guessed).
- 2026-12-01 Kodllin "division" (1st Floor) mapped to `areas`.
- 2026-12-01 shadcn/ui CLI not used yet (registry not reachable here); plain Tailwind components in the same style. Can switch later.
- 2026-12-01 Migrations applied with scripts/db_apply.mjs through the Supabase Management API; tracked in `public._migrations`.
- 2026-12-01 Hosting: Vercel project pearl-cvd (Node 22), auto-deploys from main; env vars set for production + preview (service key stored as sensitive).
- 2026-12-01 Next.js pinned to 15.5.29 (15.5.4 blocked by Vercel for CVE-2025-66478).

# Pearl CVD

Offline-first production app for Pearl's CVD diamond growing (Masma, Surat; Sachin coming).
Replaces Kodllin. See `docs/PLAN.md`, `docs/BUILD_PROMPT.md`, `docs/KODLLIN_STUDY.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md`.

## Run
```
npm install
cp .env.example .env.local   # fill in Supabase URL + keys (never commit)
npm run dev
```

## Database
- Migrations: `supabase/migrations/*.sql`, applied in order with
  `SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> npm run db:apply`
- Database tests (RLS, PIN, sync): `npm run test:db` (each test aborts its own transaction; nothing is left behind)
- Masters SQL is generated from the Kodllin backup: `python3 scripts/gen_seed_masters.py <kodllin-backup/raw>`

## Tests
- `npm test` · unit tests (formulas, ID rules, outbox, PIN)
- `node scripts/e2e_phase1.mjs` · end-to-end on a phone viewport against a real project (creates and removes temporary TEST data)

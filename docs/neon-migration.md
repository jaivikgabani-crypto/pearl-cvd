# Database move: Supabase → Neon

Owner decision 13-12-2026: the database moves to Neon (Launch plan). Supabase keeps only the login until a new
login is built after the move. Photos go to Cloudflare R2, the app to Cloudflare Workers.

## How it works after the move
- Phones keep signing in with Supabase, exactly as today (no new passwords, no re-setup of devices).
- Every save and screen reads from Neon instead of Supabase. Neon's **Data API** answers the phones the same way
  Supabase does today and accepts the Supabase login (it checks Supabase's public login keys, which are already the
  modern ES256 kind). So the app's screens, offline saving and security rules stay as they are.
- The database itself copies over unchanged: 74 tables, all functions and security rules. Only two small Supabase
  pieces need a stand-in on Neon (the signed-in device, and PIN checking); `scripts/neon_copy.sh` adds both.

## Tested locally (13-12-2026)
Copy of the test database to an empty Postgres 17 (as a new Neon database is): 74 tables, every row count equal;
the copy recognises the signed-in phone, hides everything from anyone not signed in, PIN checks work; a second
run without "replace" refused to touch Neon. Not yet tested: the real Neon and its Data API.

## The Neon project (checked 13-12-2026 with the Neon connector)
Project `pearl-cvd` (rapid-breeze-22176555), branch `production` (br-cold-frog-binx8c2i), Singapore, Postgres 18,
database `neondb`, empty. Plan: Free for now. Neon Auth is switched on (for the later new login).
Data API ON since 13-12-2026 (owner OK): `https://ep-divine-credit-bifzxg03.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb/rest/v1`,
login provider Supabase (audience `authenticated`), no blanket grants (the copy brings the exact permissions); it added
pg_session_jwt 0.5.0 with `auth.uid()` (uuid) and the roles authenticated, anonymous (requests without login), authenticator.
Neon's Data API accepts Supabase logins: JWKS URL `https://xtffygsdztlrtzdlfkbh.supabase.co/auth/v1/.well-known/jwks.json`
(Supabase already publishes an ES256 key); tokens carry `role: authenticated` and `sub`, which is what Neon needs.
Neon's own `auth.uid()` has the same meaning as Supabase's, so the security rules carry over unchanged.

## Trial copy (13-12-2026, GitHub run, owner started)
MATCH: 90 tables (75 app + 15 pre_import), 168,954 rows, every row count equal. On Neon: 155 MB, all 75 app tables have
security rules on (118 rules), 208 functions, 169 triggers; signed-in role can use the app, the no-login role cannot.
GitHub secrets: SUPABASE_DB_URL must be the Session pooler string (Direct connection is IPv6, unreachable from GitHub).

## App change (test branch, 13-12-2026)
`src/lib/dataApi.ts`: when `NEXT_PUBLIC_DATA_API_URL` is set (Neon Data API address without /rest/v1, i.e.
`https://ep-divine-credit-bifzxg03.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb`), every table and database function
goes to Neon with the Supabase login token; sign-in stays on Supabase. Not set = Supabase as before (Vercel today).
Server routes act as the signed-in admin on Neon (devices rules allow admins); the Supabase master key only manages logins.
Local rehearsal (Supabase login + Postgres 18 copy behind a PostgREST stand-in using Supabase's public keys): device admin
16/16, photo upload/view, PE08 batch (purchase+photos, slicing, 69-piece load, cycle with 12 readings, laser) all pass;
all data landed in the Neon copy, none in Supabase. Still to prove on real Neon: CORS and the x-person-session header.

## Owner steps
1. Supabase → **Project Settings** → **JWT Keys**: check that the **Current key** is of type ECC (P-256). Tell Claude
   what it shows (it only needs the type, never a key).
2. Neon → project `pearl-cvd` → **Connect** → turn **Connection pooling OFF** → copy the string (do not paste in chat).
3. GitHub → repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** →
   `NEON_DATABASE_URL` = that string. `SUPABASE_DB_URL` must also be there (Supabase → **Connect** → **Session pooler**).
4. Stay on the Free plan while testing; move to Launch just before the switch (Billing → Change plan).

## Then, step by step (each with the owner's OK)
1. **Data API first** (done 13-12-2026; before any copy, so Neon installs its own `auth.uid()`): Claude turned it on for `neondb` on
   `production` with Supabase as the login provider (JWKS URL above), through the Neon connector.
2. **Trial copy**: GitHub → **Actions** → **Copy database to Neon** → **Run workflow**. It only reads Supabase;
   the last line must say `MATCH: 74 tables, … rows`. The app keeps using Supabase. Then Claude changes the app
   (test branch only) so its data goes to Neon, and tests every screen against the Neon copy.
3. **The switch** (one planned evening, together with Cloudflare and R2):
   a. Pause saving on Supabase. Phones keep working: saves wait on the phone (the outbox), as when offline.
   b. Final copy with **replace** ticked; it must say MATCH.
   c. Publish the new version; phones reload by themselves and send their waiting saves to Neon.
   d. Supabase's copy stays untouched for 30 days as the way back.
4. Nightly backup switches to copying Neon (one secret changes).

## Cost (Neon's published prices, 13-12-2026)
Launch: $0.106 per CU-hour of database time, $0.35 per GB-month of data, no minimum. The phones check sync status
while the app is open, and the factory works day and night, so the database will practically never sleep:
0.25 CU × 730 hours ≈ 183 CU-hours ≈ **$19 a month (about ₹20,000 a year)**, plus well under $1 for data. This alone
is about twice the ₹10,000 budget. Keep "max compute" at 0.25–0.5 CU (it is 2 CU now) and set a spending alert.
The Free plan (100 CU-hours a month) runs out after about 17 days of always-on use, so it suits testing only.

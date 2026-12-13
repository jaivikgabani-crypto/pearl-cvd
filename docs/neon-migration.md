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

## Owner steps (about 20 minutes)
1. **Neon account**: neon.com → Sign up with the owner's email → choose the **Launch** plan, add the card.
2. **Project**: **New project** → name `pearl-cvd` → Postgres version **17** → region: **AWS Asia Pacific
   (Singapore)**, or Mumbai if listed → **Create**.
3. **Connection string** (do not paste in chat): the project → **Connect** → turn **Connection pooling OFF** →
   copy the string that starts `postgresql://`.
4. **GitHub**: repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** →
   name `NEON_DATABASE_URL`, value = that string. Also check `SUPABASE_DB_URL` is there (from the backup setup;
   Supabase → **Connect** → **Session pooler**, with the database password filled in).
5. **Let Claude read Neon's help pages**: in this Claude session, the environment menu in the title bar → **Edit**
   → Network access → **Allowed domains** → add `neon.com` → Save.
6. Tell Claude "Neon is set up".

## Then, step by step (each with the owner's OK)
1. **Trial copy**: GitHub → **Actions** → **Copy database to Neon** → **Run workflow**. It only reads Supabase;
   the last line must say `MATCH: 74 tables, … rows`. The app keeps using Supabase.
2. **Data API**: Claude gives the clicks to turn on Neon's Data API with Supabase as the login provider, then
   changes the app (test branch only) so its data goes to Neon, and tests every screen against the Neon copy.
3. **The switch** (one planned evening, together with Cloudflare and R2):
   a. Pause saving on Supabase. Phones keep working: saves wait on the phone (the outbox), as when offline.
   b. Final copy with **replace** ticked; it must say MATCH.
   c. Publish the new version; phones reload by themselves and send their waiting saves to Neon.
   d. Supabase's copy stays untouched for 30 days as the way back.
4. Nightly backup switches to copying Neon (one secret changes).

## Cost: please check before step 1
Neon's prices could not be checked from here (its site is blocked for Claude until step 5). The Launch plan bills
for the hours the database is awake. The factory works day and night, so it will rarely sleep, and an always-awake
small database has usually cost more than the whole ₹10,000-a-year budget (roughly $15–25 a month as last known).
Use Neon's pricing page or its bill estimate before choosing Launch; Claude rechecks the numbers after step 5.

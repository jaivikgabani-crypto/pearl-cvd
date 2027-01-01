# Cloudflare hosting: owner setup steps

Owner decision 13-12-2026: Vercel's free plan does not allow business use, so the app moves to Cloudflare Workers
(free plan, business use allowed). "go ahead test on cloudflare": first the test copy, then the real switch only
with the owner's OK. About 30 minutes, once. Never paste a key or password into chat; it only goes into Cloudflare.

The app itself does not change. Phones keep their saved work (it is on the phone until it syncs).

**Status 13-12-2026 (done by Claude via the Cloudflare API, owner OK):** account `290182ecfce075f3df4af1e975407160`,
subdomain `pearllgd`, GitHub connected. Two builds: `main` (deploy, production) and every other branch (upload,
preview; has `NEXT_PUBLIC_DATA_API_URL` = Neon). Runtime vars + `SUPABASE_SERVICE_ROLE_KEY` set. workers.dev main
address OFF, preview addresses ON. Test build OK (2,882 KiB gzip); fixed test address
`https://test-real-batch-replay-pearl-cvd.pearllgd.workers.dev`. R2 (owner subscribed): bucket `pearl-photos` (APAC),
lock `keep-1-year`, CORS as in `docs/r2-photos-setup.md`, app token `pearl-cvd-app (R2 photos)` (bucket-only),
`PHOTOS_S3_*` stored as Worker secrets (`wrangler versions secret bulk`: the Worker's latest version is not deployed,
so plain secret edits are refused until the first production deploy). Backup token: not made yet.

## 1. Create the Cloudflare account (free)
1. Go to dash.cloudflare.com/sign-up. Use the owner's own email. Choose the **Free** plan. No card is needed.
2. Turn on 2-step login: profile (top right) → **Profile** → **Authentication** → **Two-Factor Authentication**.
3. **Workers & Pages** (left menu). When asked for a **workers.dev subdomain**, type `pearllgd`.
   The test address will then be `https://pearl-cvd.pearllgd.workers.dev` (already allowed for photos in
   `infra/aws/pearl-photos.yaml`; if a different name was taken, tell Claude).

## 2. Connect the GitHub repository (Workers Builds)
1. **Workers & Pages** → **Create** → **Import a repository** → **Connect GitHub** → allow the `pearl-cvd` repository only.
2. Project name: `pearl-cvd` (must match `wrangler.jsonc`).
3. Build settings:
   - **Build command**: `npm run cf:build`
   - **Deploy command**: `npm run cf:release` (section 5; before 22-12-2026 `npx opennextjs-cloudflare deploy`)
   - **Non-production branch deploy command**: `npx opennextjs-cloudflare upload`
   - **Production branch**: `main`. Tick **Builds for non-production branches**.
   - Root directory: leave empty.
4. Until the switch, builds of `main` fail (main does not have the Cloudflare files yet). That is expected and harmless.
   The test branch `test/real-batch-replay` builds a test copy with its own preview address
   (shown under **Deployments**; normally `https://test-real-batch-replay-pearl-cvd.pearllgd.workers.dev`).

## 3. Add the settings (the same ones Vercel has)
Copy each value from Vercel → pearl-cvd → **Settings** → **Environment Variables** (click the eye to see it).

**A. Build variables** (Cloudflare: the Worker → **Settings** → **Build** → **Variables and secrets**).
These are baked into the app when it is built:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SENTRY_DSN`
- `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` (type **Secret**; for readable error reports)

**B. Runtime variables** (the Worker → **Settings** → **Variables and Secrets** → **Add**). Used by the server part:
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (same values again; type Text)
- `SUPABASE_SERVICE_ROLE_KEY` (type **Secret**): needed by Admin → Devices
- Photos on Cloudflare R2 (owner 13-12-2026): `PHOTOS_S3_BUCKET`, `PHOTOS_S3_REGION` = `auto`, `PHOTOS_S3_ENDPOINT`
  (Text) and `PHOTOS_S3_ACCESS_KEY_ID`, `PHOTOS_S3_SECRET_ACCESS_KEY` (type **Secret**): see `docs/r2-photos-setup.md` step 5
- `SENTRY_DSN` (Text, optional; same as NEXT_PUBLIC_SENTRY_DSN)

Then **Deployments** → **Retry build** on the test branch (or tell Claude to push), and tell Claude "Cloudflare is set up".
Claude then tests the test address on a phone-sized screen: sign-in, machines, a reading, a photo, Admin → Devices.

### Face ID / Fingerprint on personal phones (PR 163, migration 0185)
1. Make a key once: `openssl rand -base64 32`.
2. Cloudflare → Worker **pearl-cvd** → Settings → Variables and Secrets: add `PASSKEY_SERVER_KEY` (type **Secret**) with that value.
3. After 0185 is applied, Neon SQL editor: `select public.passkey_set_server_key('<the same value>');`

Until step 3 no phone shows anything about biometrics. To switch it off for everybody: `delete from public.passkey_server_key;`
(phones then fall back to the PIN). One lost phone: switch the device off under Admin → Devices.

### Live telemetry from the reactor PCs (migration 0187)
Secrets on the Worker `pearl-cvd`: `TELEMETRY_SERVER_KEY`, `TELEMETRY_DB_EMAIL`, `TELEMETRY_DB_PASSWORD`. Steps: `tools/pc-collector/README.md`.

## 4. The switch (only with the owner's OK, on a quiet shift)
The domain pearllgd.com is with Wix today (its addresses are run by Wix: ns8/ns9.wixdns.net) and points to Vercel.
1. Claude merges the test branch to `main` (owner's OK). Cloudflare builds `main` and the app is live at
   `https://pearl-cvd.pearllgd.workers.dev`. Vercel still serves pearllgd.com, so nothing changes for the phones yet.
2. Cloudflare → **Add a domain** → `pearllgd.com` → **Free** plan. Cloudflare copies the existing records.
   Check that any email records (MX, TXT) from Wix are in the list; add any that are missing before going on.
3. Cloudflare shows two nameservers. Wix → **Domains** → pearllgd.com → **Advanced** → **Change nameservers** →
   enter Cloudflare's two. Takes from minutes up to a day; Cloudflare emails when it is active.
4. In Cloudflare DNS, delete the old records for `pearllgd.com` and `www` that point to Vercel
   (A `76.76.21.21`, CNAME `cname.vercel-dns.com`).
5. The Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain** → `pearllgd.com`, then again for
   `www.pearllgd.com`. Cloudflare makes the free certificate itself (a few minutes).
6. Cloudflare → pearllgd.com → **SSL/TLS** → **Edge Certificates**: turn on **Always Use HTTPS**.
   This should end the "not secure" message: every visit goes to the secure address with a valid certificate.
7. Open pearllgd.com on one phone: sign in, open a machine, add a photo. Tell Claude; Claude checks the version
   and the certificate. Vercel stays as a fallback for a week, then the project can be removed from Vercel.

To go back at any time: in Cloudflare DNS, put the Vercel records from step 4 back and remove the custom domains.

## 5. The data Worker near Singapore (one time, about 1 minute)
Every data call goes phone → `pearllgd.com/api/db/*` → Neon in Singapore. A small second Worker, `pearl-cvd-db` (`workers/db/`),
answers that path from a location near Singapore and passes the answer on while it still arrives.
Do this **right before** this PR goes to `main` (that push starts the build; older code does not know the command, so its build would
stop and leave the live app as it is):

1. Cloudflare → Workers & Pages → **pearl-cvd** → **Settings** → **Build** → **Deploy command**: change
   `npx opennextjs-cloudflare deploy` to `npm run cf:release`. Save. Leave the branch deploy command as it is.
2. Ship as always. The first run creates the Worker and its two routes (`pearllgd.com/api/db/*`, `www.pearllgd.com/api/db/*`).
   Nothing else to set: the address of the Data API is taken from the build variable `NEXT_PUBLIC_DATA_API_URL` (section 3).

- Check: `bash scripts/ship.sh --verify` ends with a line about the data Worker, or open https://pearllgd.com/api/db/ping
  (`{"worker":"pearl-cvd-db"}`; it does not wake Neon).
- If the build says it may not create a Worker or a route: the build token (Settings → Build → API token) needs
  "Workers Scripts: Edit" and "Workers Routes: Edit" for the zone pearllgd.com. The app then stays on its previous version.
- If the build says "Can't deploy routes that are assigned to another worker": pearl-cvd → **Domains** → remove the two routes ending in
  `/api/db/*` (never the custom domains pearllgd.com / www), then retry the build. The first try on 22-12-2026 left them there.
- If Cloudflare opens a pull request that renames `pearl-cvd-db` to `pearl-cvd`: close it, never merge it.
- Step not done: nothing breaks. The app's own `/api/db` route keeps answering, only from the phone's nearest location.
- To undo at once: pearl-cvd-db → Settings → **Domains & Routes** → remove both routes, and put the old deploy command back.
- Free plan: a data call counts as one request, the same as before (it no longer reaches the app's Worker).

## Free-plan limits (checked 13-12-2026)
- App size: the Cloudflare build is 2.88 MB compressed; the free limit is 3 MB (10 MB on the $5/month plan).
  It fits, but with little room: a big new library could push it over. Then the build stops with a clear message
  (nothing breaks on the phones) and the choice is to trim the app or pay $5/month (about ₹450).
- 100,000 requests a day: the floor uses far less (each screen is one request; data goes straight to Supabase).
- 10 ms of computer time per request: pre-built screens take about 1 ms; photo links and device admin mostly wait
  for Supabase/AWS, and waiting does not count. Watch the Worker → **Metrics** → **CPU time** after the switch.

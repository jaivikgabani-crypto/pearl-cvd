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
   - **Deploy command**: `npx opennextjs-cloudflare deploy`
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

## Free-plan limits (checked 13-12-2026)
- App size: the Cloudflare build is 2.88 MB compressed; the free limit is 3 MB (10 MB on the $5/month plan).
  It fits, but with little room: a big new library could push it over. Then the build stops with a clear message
  (nothing breaks on the phones) and the choice is to trim the app or pay $5/month (about ₹450).
- 100,000 requests a day: the floor uses far less (each screen is one request; data goes straight to Supabase).
- 10 ms of computer time per request: pre-built screens take about 1 ms; photo links and device admin mostly wait
  for Supabase/AWS, and waiting does not count. Watch the Worker → **Metrics** → **CPU time** after the switch.

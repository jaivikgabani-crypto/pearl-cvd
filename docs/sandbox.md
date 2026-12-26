# Sandbox (test copy with dummy data)

**https://pearl-cvd-sandbox.pearllgd.workers.dev** — orange strip `SANDBOX · TEST DATA — NOT LIVE`, "TEST" on every label.
Nothing here is live: own Neon project `pearl-cvd-sandbox`, own R2 bucket `pearl-photos-sandbox`, staging Supabase for sign-in.
It is built from the branch `sandbox`: to try the newest app code, merge `main` into `sandbox` and push (every push builds).

## Sign in
| Device login | Who can use it | Why |
|---|---|---|
| `floor` | Test Supervisor, Test Operator, Test Laser, Test Polish | a shared factory phone: no Admin, no Owner |
| `office` | all, including Test Admin and Test Owner | Admin and Owner screens |

Device password: the one saved as the GitHub secret `SANDBOX_DEVICE_PASSWORD`. PIN of every person: **1111**.

## What is in it
| Where | Data |
|---|---|
| PE01, PE02, PE03 | running (readings, photos; PE01 a parameter change, PE02 a defect) |
| PE04 | shut down, waiting for Result |
| PE05 | ready: Load + Start C1 |
| PE06, PE07 | maintenance; PE07 has its magnetron out for repair |
| Boxes | chocolates in BOX-1 and BOX-2; packets: blocks, seeds, mixed, laser work; loose blocks and seeds |
| Held pieces | REJECT, OK, and one not decided (PE15's batch) |
| To put in box | PE09 chocolate, PE10 pieces, packets |
| Laser | Separate + Seed Remove and Same Ht Facing: one of each being worked, one of each waiting to be received |
| Polish | blocks + seeds: one being worked, one waiting |
| Final | PE14's lot |

## Reset (puts everything back)
GitHub → Actions → **Sandbox reset** → Run workflow. It empties the sandbox database, builds it again from `main`'s
`supabase/migrations` and seeds it (`scripts/sandbox_reset.mjs`). Sign in again afterwards; if a phone shows old records,
close and reopen the app. After new migrations, if a new screen errors: Neon → project `pearl-cvd-sandbox` → Data API →
**Refresh schema cache**.

Local check of the seed, on a throwaway Postgres: `SANDBOX_DATABASE_URL=postgres://postgres@127.0.0.1:5432/x npm run sandbox:reset -- --local-test` (needs `npm i --no-save pg@8`).

## Safety
- The reset accepts one database host, exactly (`scripts/sandbox/config.json`), and only a database that is empty or carries
  the table `_sandbox_marker`. It never reads `NEON_DATABASE_URL`.
- The build refuses any other data or sign-in address (`next.config.ts`); photo links are signed only for the sandbox bucket.
- `wrangler.sandbox.jsonc` has no routes, so it can never take `app.pearllgd.com`.

## Set up once
**Cloudflare Worker** `pearl-cvd-sandbox`, connected to this repo:
- Branch `sandbox`; builds for other branches **off**.
- Build command `npm run cf:build:sandbox` · deploy command `npm run cf:deploy:sandbox`.
- Build variable `NEXT_PUBLIC_SUPABASE_ANON_KEY` (staging project, anon key).
- Worker secrets `SUPABASE_SERVICE_ROLE_KEY` (staging), `PHOTOS_S3_ACCESS_KEY_ID`, `PHOTOS_S3_SECRET_ACCESS_KEY`.

**R2** bucket `pearl-photos-sandbox`: CORS as below, and an API token with Object Read & Write on this bucket only.
```json
[{ "AllowedOrigins": ["https://pearl-cvd-sandbox.pearllgd.workers.dev"], "AllowedMethods": ["GET", "PUT"],
   "AllowedHeaders": ["content-type", "if-none-match", "x-amz-checksum-sha256", "x-amz-sdk-checksum-algorithm"], "ExposeHeaders": ["ETag"] }]
```
**GitHub** repository secrets: `SANDBOX_DATABASE_URL` (Neon, pooling off), `SANDBOX_DEVICE_PASSWORD` (10+ characters),
`SANDBOX_SUPABASE_SERVICE_ROLE_KEY` (staging), `SANDBOX_PHOTOS_ACCESS_KEY_ID`, `SANDBOX_PHOTOS_SECRET_ACCESS_KEY`.

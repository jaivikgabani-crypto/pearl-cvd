# Cloudflare R2 photo storage: owner setup steps

Owner decision 13-12-2026: photos (and the nightly database copy) go to Cloudflare R2 instead of AWS S3.
R2 speaks the same language as S3, so the app code is unchanged: phones still upload each photo straight to
storage with a short-lived signed link, and the database keeps only the photo's path. R2 charges nothing for
viewing photos; storage is about $0.015 per GB a month (first 10 GB free).
Never paste a key into chat; keys only go into Cloudflare and GitHub as below.

## 1. Create the bucket
1. Cloudflare dashboard → **R2 Object Storage** → **Overview**. The first time, R2 asks for a card
   (needed even for the free part).
2. **Create bucket** → name `pearl-photos` → Location: **Automatic**, hint **Asia-Pacific** → **Create bucket**.
3. Note the **Account ID** shown on the R2 overview page (right side). The storage address is
   `https://<Account ID>.r2.cloudflarestorage.com`.

## 2. Lock photos and backups against deletion
1. The bucket → **Settings** → **Bucket lock rules** → **Add rule**.
2. Name `keep-1-year`, prefix: leave empty (whole bucket), **Retention period**: 365 days → **Save**.
   Nobody, not even the owner's own keys, can delete or overwrite a photo or backup for a year.

## 3. Allow the app to upload and show photos (CORS)
The bucket → **Settings** → **CORS policy** → **Add CORS policy** → paste this and **Save**:

```json
[
  {
    "AllowedOrigins": [
      "https://app.pearllgd.com",
      "https://pearllgd.com",
      "https://www.pearllgd.com",
      "https://pearl-cvd.pearllgd.workers.dev",
      "https://test-real-batch-replay-pearl-cvd.pearllgd.workers.dev",
      "https://pearl-cvd.vercel.app"
    ],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["content-type", "x-amz-checksum-sha256", "x-amz-sdk-checksum-algorithm", "if-none-match"],
    "MaxAgeSeconds": 3600
  }
]
```

## 4. Make two keys (one for the app, one for the nightly backup)
R2 → **Overview** → **Manage API tokens** → **Create API token**, twice:
- `pearl-cvd-app`: permission **Object Read & Write**, **Apply to specific buckets only** → `pearl-photos`.
- `pearl-cvd-backup`: the same permission and bucket.
After each, the page shows an **Access Key ID** and a **Secret Access Key** once. Paste them straight into the
places below, then close the page.

## 5. Put the keys where they are used
**Cloudflare** (the `pearl-cvd` Worker → **Settings** → **Variables and Secrets**), app key:
- `PHOTOS_S3_BUCKET` = `pearl-photos` · `PHOTOS_S3_REGION` = `auto` (Text)
- `PHOTOS_S3_ENDPOINT` = `https://<Account ID>.r2.cloudflarestorage.com` (Text)
- `PHOTOS_S3_ACCESS_KEY_ID`, `PHOTOS_S3_SECRET_ACCESS_KEY` (type **Secret**)

**GitHub** (repository → **Settings** → **Secrets and variables** → **Actions**), backup key:
- Secrets: `BACKUP_AWS_ACCESS_KEY_ID`, `BACKUP_AWS_SECRET_ACCESS_KEY` (the backup token),
  `SUPABASE_DB_URL` (Supabase → **Connect** → **Session pooler**, with the database password filled in),
  `PROD_SUPABASE_URL`, `PROD_SUPABASE_SERVICE_ROLE_KEY` (used once, to copy the old photos)
- Variables: `PHOTOS_S3_BUCKET` = `pearl-photos`, `PHOTOS_S3_REGION` = `auto`,
  `PHOTOS_S3_ENDPOINT` = the same address as above

Tell Claude "R2 is set up". Claude then (with the owner's OK each time) copies the old photos, tests one upload,
and checks the first nightly backup.

## Cost at 300–500 GB of new photos a year
Storage only grows (photos are kept). At about 400 GB a year (prices as known 13-12-2026; check the R2 pricing page):
- Year 1: about 200 GB stored on average → about $36 (about ₹3,000). By year end about $6 a month.
- Year 2: about 600 GB on average → about $108 (about ₹9,000), which alone nearly fills the ₹10,000 budget.
Viewing photos is free. To stay in budget from year 2, smaller originals (the preview is already small) or moving
photos older than a year to R2's cheaper "Infrequent Access" class would be needed; decide before year 2.

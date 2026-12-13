# AWS photo storage: owner setup steps

Owner decision 12-12-2026: the database stays on Supabase; photos (full originals plus a small preview) go to AWS S3
in Mumbai, and a copy of the database is saved to the same place every night. About 30 minutes, once. Never paste
a key or password into chat; it only goes into AWS, Vercel or GitHub as below.

## 1. Create the AWS account
1. Go to aws.amazon.com and choose **Create an AWS account**. Use the owner's own email.
2. Give an Indian business address; the account is then billed in rupees by AWS India. Enter Pearl Exim's GSTIN.
3. Add a card that works for online payments and finish sign-up (choose the free Basic support plan).
4. Turn on 2-step login: account menu (top right) → **Security credentials** → **Assign MFA device**.

## 2. Run the setup file (builds everything at once)
1. In the AWS console, set the region (top right) to **Asia Pacific (Mumbai)**.
2. Search for **CloudFormation** → **Create stack** → **With new resources** → **Upload a template file** →
   choose `infra/aws/pearl-photos.yaml` (Claude sends this file) → **Next**.
3. Stack name: `pearl-photos`. AlertEmail: the owner's email. MonthlyBudgetUSD: 30 (about ₹2,600), or another limit.
4. Click **Next** twice, tick **I acknowledge that AWS CloudFormation might create IAM resources with custom names**, then **Submit**.
5. Wait for **CREATE_COMPLETE** (2–3 minutes). The **Outputs** tab shows the **BucketName**: note it down.
6. AWS sends an email to confirm the bill alerts: open it and confirm.

## 3. Give the app its key (Vercel)
1. AWS console → **IAM** → **Users** → `pearl-cvd-app` → **Security credentials** → **Create access key** →
   **Application running outside AWS** → **Create**. Keep the page open.
2. Vercel → the pearl-cvd project → **Settings** → **Environment Variables**. Add, for Production and Preview:
   - `PHOTOS_S3_BUCKET` = the BucketName from step 2
   - `PHOTOS_S3_REGION` = `ap-south-1`
   - `PHOTOS_S3_ACCESS_KEY_ID` = the Access key
   - `PHOTOS_S3_SECRET_ACCESS_KEY` = the Secret access key
3. Close the AWS key page. The secret cannot be shown again (a new key can be made if it is lost).

## 4. Give the nightly backup its keys (GitHub)
1. AWS → **IAM** → **Users** → `pearl-cvd-backup` → **Create access key** (same as above).
2. GitHub → the pearl-cvd repository → **Settings** → **Secrets and variables** → **Actions**.
   **Secrets** tab → **New repository secret** for each:
   - `BACKUP_AWS_ACCESS_KEY_ID` and `BACKUP_AWS_SECRET_ACCESS_KEY`: the backup user's key
   - `SUPABASE_DB_URL`: Supabase → the project → **Connect** → **Session pooler** connection string, with the database password filled in
   - `PROD_SUPABASE_URL` and `PROD_SUPABASE_SERVICE_ROLE_KEY`: Supabase → **Project Settings** → **API** (used once, to copy the old photos)
   **Variables** tab → **New repository variable**: `PHOTOS_S3_BUCKET` = the BucketName.
3. Tell Claude "AWS is set up". Claude then (with the owner's OK):
   1. runs the one-time copy of the photos already in Supabase (GitHub → **Actions** → **Database backup** → **Run workflow**, tick *copy_photos*),
   2. deploys the app, so new photos go to AWS,
   3. runs the copy once more to catch photos taken in between, and checks the first nightly backup.

Important: the app must not be deployed before step 3 is done. Without its key, phones cannot upload photos and keep them waiting.

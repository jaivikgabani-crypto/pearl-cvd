// Photo storage on AWS S3 (owner 12-12-2026: database stays on Supabase, photos go to AWS, full originals kept).
// Works with AWS S3 or Cloudflare R2 (owner 13-12-2026: R2; set PHOTOS_S3_ENDPOINT + region auto). Server only: the access key lives in the host's env vars, never in the browser. Phones get short-lived signed links.
// Keys: original at `<site>/<yyyy>/<mm>/<uuid>.jpg` (the same path the database stores), small preview at `preview/<path>`.
// Links are signed by src/lib/sigv4.ts (owner 14-12-2026: same links as the AWS SDK, without its ~1.5 MB).
import { presign } from './sigv4';

// optional readable standard name before the id (bulk image import, owner 20-12-2026): <site>/<yyyy>/<mm>/S10-0001_<uuid>.jpg; the id keeps
// every key unique, so a re-import never meets the bucket lock
export const PHOTO_PATH = /^[A-Za-z0-9_-]{1,32}\/\d{4}\/\d{2}\/(?:[A-Z0-9][A-Z0-9-]{0,47}_)?[0-9a-fA-F-]{36}\.jpg$/;
// Old Kodllin photos copied to R2 (owner 13-12-2026): read only, never uploaded through the app.
export const KODLLIN_PATH = /^MASMA\/kodllin\/(seed_img|batch)\/[A-Za-z0-9_.-]{1,120}\.(jpe?g|png|webp)$/i;
export const MAX_BYTES = { original: 30 * 1024 * 1024, preview: 3 * 1024 * 1024 } as const;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export type Variant = 'original' | 'preview';
export const photoKey = (path: string, v: Variant) => (v === 'preview' ? `preview/${path}` : path);

export function s3Config() {
  const bucket = process.env.PHOTOS_S3_BUCKET, id = process.env.PHOTOS_S3_ACCESS_KEY_ID, secret = process.env.PHOTOS_S3_SECRET_ACCESS_KEY;
  if (!bucket || !id || !secret) return null;
  // the sandbox copy (docs/sandbox.md) never signs a link into the live photo bucket, whatever the dashboard says
  if (process.env.NEXT_PUBLIC_SANDBOX === '1' && bucket !== 'pearl-photos-sandbox') return null;
  const region = process.env.PHOTOS_S3_REGION || 'ap-south-1';
  // R2 (or a local MinIO) sets the endpoint; plain AWS S3 uses its regional address, path style
  const endpoint = process.env.PHOTOS_S3_ENDPOINT || `https://s3.${region}.amazonaws.com`;
  return { bucket, region, endpoint, accessKeyId: id, secretAccessKey: secret };
}

/** A link the phone uses to upload one file. Never overwrites (If-None-Match), and the checksum proves the bytes arrived whole
 *  (S3 Object Lock also requires one). Returns the headers the phone must send with it. */
export async function signPut(path: string, v: Variant, type: string, size: number, sha256: string) {
  const c = s3Config()!;
  const url = await presign({ ...c, method: 'PUT', key: photoKey(path, v), expiresIn: 900, query: { 'x-id': 'PutObject' },
    headers: { 'content-length': String(size), 'if-none-match': '*', 'x-amz-checksum-sha256': sha256, 'x-amz-sdk-checksum-algorithm': 'SHA256' } });
  return { url, headers: { 'content-type': type, 'x-amz-checksum-sha256': sha256, 'x-amz-sdk-checksum-algorithm': 'SHA256', 'if-none-match': '*' } };
}

export async function signGet(path: string, v: Variant) {
  const c = s3Config()!;
  // a stored photo never changes (unique path, 1-year lock): let the phone keep it for a day instead of downloading it again (owner 14-12-2026)
  return presign({ ...c, method: 'GET', key: photoKey(path, v), expiresIn: 3600,
    query: { 'response-cache-control': 'private, max-age=86400, immutable', 'x-amz-checksum-mode': 'ENABLED', 'x-id': 'GetObject' } });
}

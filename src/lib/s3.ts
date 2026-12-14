// Photo storage on AWS S3 (owner 12-12-2026: database stays on Supabase, photos go to AWS, full originals kept).
// Works with AWS S3 or Cloudflare R2 (owner 13-12-2026: R2; set PHOTOS_S3_ENDPOINT + region auto). Server only: the access key lives in the host's env vars, never in the browser. Phones get short-lived signed links.
// Keys: original at `<site>/<yyyy>/<mm>/<uuid>.jpg` (the same path the database stores), small preview at `preview/<path>`.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const PHOTO_PATH = /^[A-Za-z0-9_-]{1,32}\/\d{4}\/\d{2}\/[0-9a-fA-F-]{36}\.jpg$/;
// Old Kodllin photos copied to R2 (owner 13-12-2026): read only, never uploaded through the app.
export const KODLLIN_PATH = /^MASMA\/kodllin\/(seed_img|batch)\/[A-Za-z0-9_.-]{1,120}\.(jpe?g|png|webp)$/i;
export const MAX_BYTES = { original: 30 * 1024 * 1024, preview: 3 * 1024 * 1024 } as const;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export type Variant = 'original' | 'preview';
export const photoKey = (path: string, v: Variant) => (v === 'preview' ? `preview/${path}` : path);

let client: S3Client | null = null;
export function s3Config() {
  const bucket = process.env.PHOTOS_S3_BUCKET, id = process.env.PHOTOS_S3_ACCESS_KEY_ID, secret = process.env.PHOTOS_S3_SECRET_ACCESS_KEY;
  if (!bucket || !id || !secret) return null;
  if (!client) {
    const endpoint = process.env.PHOTOS_S3_ENDPOINT || undefined;   // only for a local test store (MinIO)
    client = new S3Client({
      region: process.env.PHOTOS_S3_REGION || 'ap-south-1', endpoint, forcePathStyle: !!endpoint,
      credentials: { accessKeyId: id, secretAccessKey: secret },
      // the phone sends its own SHA-256; never let the SDK add a checksum of an empty body to a signed link
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }
  return { client, bucket };
}

/** A link the phone uses to upload one file. Never overwrites (If-None-Match), and the checksum proves the bytes arrived whole
 *  (S3 Object Lock also requires one). Returns the headers the phone must send with it. */
export async function signPut(path: string, v: Variant, type: string, size: number, sha256: string) {
  const c = s3Config()!;
  const cmd = new PutObjectCommand({ Bucket: c.bucket, Key: photoKey(path, v), ContentType: type, ContentLength: size,
    ChecksumAlgorithm: 'SHA256', ChecksumSHA256: sha256, IfNoneMatch: '*' });
  const url = await getSignedUrl(c.client, cmd, { expiresIn: 900,
    unhoistableHeaders: new Set(['x-amz-checksum-sha256', 'x-amz-sdk-checksum-algorithm']) });
  return { url, headers: { 'content-type': type, 'x-amz-checksum-sha256': sha256, 'x-amz-sdk-checksum-algorithm': 'SHA256', 'if-none-match': '*' } };
}

export async function signGet(path: string, v: Variant) {
  const c = s3Config()!;
  // a stored photo never changes (unique path, 1-year lock): let the phone keep it for a day instead of downloading it again (owner 14-12-2026)
  return getSignedUrl(c.client, new GetObjectCommand({ Bucket: c.bucket, Key: photoKey(path, v), ResponseCacheControl: 'private, max-age=86400, immutable' }), { expiresIn: 3600 });
}

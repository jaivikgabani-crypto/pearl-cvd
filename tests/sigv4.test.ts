// Our signer must give exactly the link the AWS SDK gives (owner 14-12-2026: SDK removed from the app to save ~1.5 MB).
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { describe, expect, it } from 'vitest';
import { presign } from '../src/lib/sigv4';

const date = new Date('2026-12-14T10:00:00Z');
const c = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', endpoint: 'https://acct.r2.cloudflarestorage.com', bucket: 'pearl-photos', region: 'auto' };
const sdk = new S3Client({ region: c.region, endpoint: c.endpoint, forcePathStyle: true, credentials: c, requestChecksumCalculation: 'WHEN_REQUIRED' });
const sorted = (u: string) => { const x = new URL(u); return `${x.origin}${x.pathname}?${[...x.searchParams].sort().map(([k, v]) => `${k}=${v}`).join('&')}`; };

describe('presign matches the AWS SDK', () => {
  for (const key of ['MASMA/2026/12/0e48151e-99b0-4999-88e9-ef3bfd2b6c0f.jpg', 'preview/MASMA/kodllin/seed_img/1796718138_HnEZso (1).JPG']) {
    it(`GET ${key}`, async () => {
      const want = await getSignedUrl(sdk, new GetObjectCommand({ Bucket: c.bucket, Key: key, ResponseCacheControl: 'private, max-age=86400, immutable' }), { expiresIn: 3600, signingDate: date });
      const got = await presign({ ...c, method: 'GET', key, expiresIn: 3600, date, query: { 'response-cache-control': 'private, max-age=86400, immutable', 'x-amz-checksum-mode': 'ENABLED', 'x-id': 'GetObject' } });
      expect(sorted(got)).toBe(sorted(want));
    });
  }
  it('PUT with checksum and no-overwrite', async () => {
    const key = 'preview/MASMA/2026/12/0e48151e-99b0-4999-88e9-ef3bfd2b6c0f.jpg', sha = 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg=';
    const want = await getSignedUrl(sdk, new PutObjectCommand({ Bucket: c.bucket, Key: key, ContentType: 'image/jpeg', ContentLength: 12345, ChecksumAlgorithm: 'SHA256', ChecksumSHA256: sha, IfNoneMatch: '*' }),
      { expiresIn: 900, signingDate: date, signableHeaders: new Set(['content-type']), unhoistableHeaders: new Set(['x-amz-checksum-sha256', 'x-amz-sdk-checksum-algorithm']) });
    const got = await presign({ ...c, method: 'PUT', key, expiresIn: 900, date, query: { 'x-id': 'PutObject' },
      headers: { 'content-length': '12345', 'content-type': 'image/jpeg', 'if-none-match': '*', 'x-amz-checksum-sha256': sha, 'x-amz-sdk-checksum-algorithm': 'SHA256' } });
    expect(sorted(got)).toBe(sorted(want));
  });
});

// One dummy picture, stored under every photo path the seed wrote, in the SANDBOX bucket only. Without the two keys the
// data is still complete: pictures simply show as missing.
import fs from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { config } from './guard.mjs';

const ENDPOINT = 'https://290182ecfce075f3df4af1e975407160.r2.cloudflarestorage.com';
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const sha = (b) => createHash('sha256').update(b).digest('hex');

async function put(key, body, id, secret) {
  const url = new URL(`${ENDPOINT}/${config.photosBucket}/${key}`);
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const headers = { host: url.host, 'content-type': 'image/jpeg', 'x-amz-content-sha256': sha(body), 'x-amz-date': date };
  const names = Object.keys(headers).sort();
  const scope = `${date.slice(0, 8)}/auto/s3/aws4_request`;
  const canonical = ['PUT', url.pathname, '', ...names.map((n) => `${n}:${headers[n]}`), '', names.join(';'), headers['x-amz-content-sha256']].join('\n');
  const k = [date.slice(0, 8), 'auto', 's3', 'aws4_request'].reduce(hmac, `AWS4${secret}`);
  const signature = createHmac('sha256', k).update(['AWS4-HMAC-SHA256', date, scope, sha(canonical)].join('\n')).digest('hex');
  delete headers.host;
  const r = await fetch(url, { method: 'PUT', body, signal: AbortSignal.timeout(20_000),
    headers: { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` } });
  if (!r.ok) throw new Error(`photo upload: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

export async function uploadPhotos(db) {
  const { PHOTOS_S3_ACCESS_KEY_ID: id, PHOTOS_S3_SECRET_ACCESS_KEY: secret } = process.env;
  if (!id || !secret) return 'no photo keys: dummy pictures skipped';
  const { rows } = await db.query("select distinct storage_path as path from public.photos where storage_path like 'SANDBOX/%'");
  const body = fs.readFileSync(new URL('./dummy.jpg', import.meta.url));
  // thumbnails live under preview/ (src/lib/s3.ts)
  const keys = rows.flatMap((r) => [r.path, `preview/${r.path}`]);
  for (let i = 0; i < keys.length; i += 10) await Promise.all(keys.slice(i, i + 10).map((k) => put(k, body, id, secret)));
  return `${rows.length} dummy pictures uploaded`;
}

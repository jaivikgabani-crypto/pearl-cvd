// Signed R2/S3 links without the AWS SDK (owner 14-12-2026: the SDK was ~1.5 MB of the Worker, next to the 3 MB free limit).
// AWS Signature V4, query ("presigned URL") form, built to match @aws-sdk/s3-request-presigner exactly: tests/sigv4.test.ts
// checks the same inputs give the same link, signature included. Web Crypto only, so it runs in Workers and Node.
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key: BufferSource, s: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(s));
}
/** RFC 3986 encoding as SigV4 wants it (only A-Z a-z 0-9 - _ . ~ stay as they are). */
const uri = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface Presign {
  method: 'GET' | 'PUT'; endpoint: string; bucket: string; key: string; region: string; accessKeyId: string; secretAccessKey: string;
  expiresIn: number; query?: Record<string, string>; headers?: Record<string, string>; date?: Date;
}
export async function presign(p: Presign): Promise<string> {
  const ep = new URL(p.endpoint); const host = ep.host;
  const path = `${ep.pathname.replace(/\/$/, '')}/${p.bucket}/${p.key}`.split('/').map(uri).join('/');
  const amzDate = (p.date ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); const day = amzDate.slice(0, 8);
  const scope = `${day}/${p.region}/s3/aws4_request`;
  const headers: Record<string, string> = { host, ...Object.fromEntries(Object.entries(p.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).trim()])) };
  const names = Object.keys(headers).sort();
  const q: Record<string, string> = { ...(p.query ?? {}), 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
    'X-Amz-Credential': `${p.accessKeyId}/${scope}`, 'X-Amz-Date': amzDate, 'X-Amz-Expires': String(p.expiresIn), 'X-Amz-SignedHeaders': names.join(';') };
  const query = Object.keys(q).sort().map((k) => `${uri(k)}=${uri(q[k])}`).join('&');
  const canonical = [p.method, path, query, names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n');
  let k: ArrayBuffer = await hmac(enc.encode(`AWS4${p.secretAccessKey}`) as Uint8Array<ArrayBuffer>, day);
  for (const part of [p.region, 's3', 'aws4_request']) k = await hmac(k, part);
  return `${ep.protocol}//${host}${path}?${query}&X-Amz-Signature=${hex(await hmac(k, toSign))}`;
}

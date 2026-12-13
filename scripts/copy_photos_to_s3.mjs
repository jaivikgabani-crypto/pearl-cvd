// One-time copy of the photos already in Supabase Storage to S3 (owner 12-12-2026). Run by the "Database backup" GitHub
// workflow with copy_photos ticked. Safe to run again: a photo already in S3 is skipped (If-None-Match), never overwritten.
// Old photos are already small (≤ 1600 px), so the same file is stored as both the original and the preview.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PHOTOS_S3_BUCKET, PHOTOS_S3_REGION?, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, PHOTOS_S3_ENDPOINT?
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PHOTOS_S3_BUCKET } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !PHOTOS_S3_BUCKET) { console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or PHOTOS_S3_BUCKET'); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const endpoint = process.env.PHOTOS_S3_ENDPOINT || undefined;
const s3 = new S3Client({ region: process.env.PHOTOS_S3_REGION || 'ap-south-1', endpoint, forcePathStyle: !!endpoint });

async function listAll(prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from('photos').list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    for (const e of data) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id) out.push({ path: p, type: e.metadata?.mimetype || 'image/jpeg' }); else out.push(...await listAll(p));   // no id = a folder
    }
    if (data.length < 1000) return out;
  }
}

async function put(key, body, type) {
  try {
    await s3.send(new PutObjectCommand({ Bucket: PHOTOS_S3_BUCKET, Key: key, Body: body, ContentType: type, ChecksumAlgorithm: 'SHA256', IfNoneMatch: '*' }));
    return 'copied';
  } catch (e) {
    if (e?.$metadata?.httpStatusCode === 412) return 'already there';
    throw e;
  }
}

const files = await listAll();
const tally = { copied: 0, 'already there': 0, failed: 0 };
for (const f of files) {
  try {
    const { data, error } = await sb.storage.from('photos').download(f.path);
    if (error) throw error;
    const body = new Uint8Array(await data.arrayBuffer());
    const a = await put(f.path, body, f.type), b = await put(`preview/${f.path}`, body, f.type);
    tally[a === 'copied' || b === 'copied' ? 'copied' : 'already there']++;
  } catch (e) { tally.failed++; console.error(`FAILED ${f.path}: ${e?.message ?? e}`); }
}
console.log(`Photos in Supabase: ${files.length} · copied: ${tally.copied} · already in S3: ${tally['already there']} · failed: ${tally.failed}`);
if (tally.failed) process.exit(1);

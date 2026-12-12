// Signed links for photo upload/view on S3. Same rule the Supabase photo store had: any signed-in, active factory device.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { IMAGE_TYPES, MAX_BYTES, PHOTO_PATH, s3Config, signGet, signPut, type Variant } from '@/lib/s3';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
type Put = { path: string; variant: Variant; type: string; size: number; sha256: string };
type Body = { op: 'put'; items: Put[] } | { op: 'get'; paths: string[]; variant?: Variant };

export async function POST(req: Request) {
  if (!s3Config()) return NextResponse.json({ error: 'Photo storage is not set up on the server' }, { status: 500 });
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: who, error } = await asCaller.rpc('whoami');
  if (error || !(who as { device?: { id?: string } } | null)?.device?.id) return NextResponse.json({ error: 'Not a factory device' }, { status: 403 });

  const body = (await req.json().catch(() => null)) as Body | null;
  if (body?.op === 'get') {
    const paths = Array.isArray(body.paths) ? body.paths.filter((p) => typeof p === 'string' && PHOTO_PATH.test(p)).slice(0, 200) : [];
    const v: Variant = body.variant === 'original' ? 'original' : 'preview';
    const urls = Object.fromEntries(await Promise.all(paths.map(async (p) => [p, await signGet(p, v)] as const)));
    return NextResponse.json({ urls });
  }
  if (body?.op === 'put' && Array.isArray(body.items) && body.items.length && body.items.length <= 20) {
    for (const i of body.items) {
      if (!PHOTO_PATH.test(i?.path ?? '') || (i.variant !== 'original' && i.variant !== 'preview') || !IMAGE_TYPES.includes(i.type)
        || !Number.isInteger(i.size) || i.size <= 0 || i.size > MAX_BYTES[i.variant] || !/^[A-Za-z0-9+/]{43}=$/.test(i.sha256 ?? ''))
        return NextResponse.json({ error: 'Bad photo' }, { status: 400 });
    }
    return NextResponse.json({ links: await Promise.all(body.items.map((i) => signPut(i.path, i.variant, i.type, i.size, i.sha256))) });
  }
  return NextResponse.json({ error: 'Bad request' }, { status: 400 });
}

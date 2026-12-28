// Live telemetry from a reactor PC (tools/pc-collector, migration 0187): see src/lib/telemetryIngest.ts
import { callerClient } from '@/lib/dataApi';
import { ingest } from '@/lib/telemetryIngest';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const env = { serverKey: process.env.TELEMETRY_SERVER_KEY, email: process.env.TELEMETRY_DB_EMAIL, password: process.env.TELEMETRY_DB_PASSWORD,
    authUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  const r = await ingest(req, { env, rpc: async (jwt, args) => callerClient(jwt).rpc('telemetry_ingest', args) });
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}

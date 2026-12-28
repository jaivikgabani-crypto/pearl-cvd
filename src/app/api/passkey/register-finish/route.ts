// Biometric sign-in (PR 163, personal phones only): see src/lib/passkey/server.ts
import { passkeyRoute } from '@/lib/passkey/server';

export const dynamic = 'force-dynamic';
export const POST = passkeyRoute('register-finish');

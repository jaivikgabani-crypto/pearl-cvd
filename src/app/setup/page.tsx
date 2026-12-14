'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { loginEmail } from '@/lib/login';
import { useSession } from '@/lib/session';
import { Busy } from '@/components/ui';

export default function DeviceSetup() {
  const { signInDevice, signedIn, ready } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (ready && signedIn) router.replace('/'); }, [ready, signedIn, router]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      <img src="/logo.svg" alt="Pearl Exim · lab-grown diamonds" width={1340} height={1230} className="mx-auto mb-4 h-40 w-auto" />
      <h1 className="text-center text-2xl font-bold">Pearl CVD</h1>
      <p className="mb-6 text-slate-600">Sign in this phone or PC once with its device account. After that, each person uses their own PIN.</p>
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(await signInDevice(loginEmail(email), password)); setBusy(false); }} className="space-y-3">
        <label className="block text-sm font-medium">Device user name or mobile number
          <input type="text" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                 placeholder="e.g. laser-phone-1 or 98250 12345"
                 className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-4" />
        </label>
        <label className="block text-sm font-medium">Password
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password"
                 className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-4" />
        </label>
        {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
        <button disabled={busy} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">{busy ? <Busy>Signing in…</Busy> : 'Sign in device'}</button>
      </form>
    </main>
  );
}

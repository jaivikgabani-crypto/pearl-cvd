import type { Metadata, Viewport } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import SwRegister from '@/components/SwRegister';
import { SessionProvider } from '@/lib/session';

export const metadata: Metadata = {
  title: 'Pearl CVD',
  description: 'Production app for Pearl CVD diamond growing',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
};
export const viewport: Viewport = { themeColor: '#0f172a', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased">
        <SessionProvider>
          <AppShell>{children}</AppShell>
        </SessionProvider>
        <SwRegister />
      </body>
    </html>
  );
}

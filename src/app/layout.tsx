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
// cover: the page knows the iPhone home-bar / notch areas (env(safe-area-inset-*)), so the floating bar sits above them
export const viewport: Viewport = { themeColor: '#0f172a', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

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

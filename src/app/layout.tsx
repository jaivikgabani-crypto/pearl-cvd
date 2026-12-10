import type { Metadata, Viewport } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import SpeedInsights from '@/components/SpeedInsights';
import SwRegister from '@/components/SwRegister';
import { SessionProvider } from '@/lib/session';

export const metadata: Metadata = {
  title: 'Pearl CVD',
  description: 'Production app for Pearl CVD diamond growing',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/icon-192.png', type: 'image/png' }], apple: '/apple-touch-icon.png' },
};
// cover: the page knows the iPhone home-bar / notch areas (env(safe-area-inset-*)), so the floating bar sits above them
export const viewport: Viewport = { themeColor: '#0f172a', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="text-slate-900 antialiased">
        <SessionProvider>
          <AppShell>{children}</AppShell>
        </SessionProvider>
        <SwRegister />
        <SpeedInsights />
      </body>
    </html>
  );
}

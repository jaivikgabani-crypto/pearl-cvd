import type { Metadata, Viewport } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import SpeedInsights from '@/components/SpeedInsights';
import SwRegister from '@/components/SwRegister';
import { SessionProvider } from '@/lib/session';
import { THEME_SCRIPT } from '@/lib/theme';

export const metadata: Metadata = {
  title: 'Pearl CVD',
  description: 'Production app for Pearl CVD diamond growing',
  manifest: '/manifest.webmanifest',
  // tab icon: the logo only, transparent (owner 12-12-2026); white lines when the browser is dark. Full Pearl Exim mesh mark, line weight tuned per size; big PNGs so phones (Safari has no SVG tab icons) don't stretch the 32 px one (owner 12-12-2026: favicon was blurred). Home-screen icons keep their background.
  icons: { icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48' }, { url: '/favicon-96.png', sizes: '96x96', type: 'image/png' }, { url: '/favicon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/favicon-512.png', sizes: '512x512', type: 'image/png' }, { url: '/icon.svg', type: 'image/svg+xml' }], apple: '/apple-touch-icon.png' },
};
// cover: the page knows the iPhone home-bar / notch areas (env(safe-area-inset-*)), so the floating bar sits above them
export const viewport: Viewport = { themeColor: '#f3f5f8', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      {/* light / dark is set before the first paint (owner 10-12-2026), so a dark phone never flashes white */}
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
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

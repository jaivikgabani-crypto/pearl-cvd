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
  other: { 'pearl-build': process.env.NEXT_PUBLIC_BUILD ?? '' },   // which version a saved page belongs to (public/sw.js)
  // tab icon: the logo's P outline only (no mesh), white on a black circle, drawn per size so it is sharp (owner 13-12-2026).
  icons: { icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48' }, { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' }, { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' }, { url: '/favicon-48x48.png', sizes: '48x48', type: 'image/png' }, { url: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' }, { url: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }], apple: '/apple-touch-icon.png' },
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

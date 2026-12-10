// Vercel Speed Insights with the dependency-free script (the npm package's optional SvelteKit peer conflicts with vitest's vite).
// Only on Vercel builds, where /_vercel/speed-insights/script.js exists.
import Script from 'next/script';

export default function SpeedInsights() {
  if (!process.env.NEXT_PUBLIC_ON_VERCEL) return null;
  return (
    <>
      <Script id="vercel-si" strategy="afterInteractive">{'window.si = window.si || function () { (window.siq = window.siq || []).push(arguments); };'}</Script>
      <Script src="/_vercel/speed-insights/script.js" strategy="afterInteractive" />
    </>
  );
}

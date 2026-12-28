/** Face ID corners on an iPhone, a fingerprint elsewhere (PR 163) */
export default function BioIcon({ face, className = 'h-12 w-12' }: { face: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={face
        ? 'M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M8 9v1.5M16 9v1.5M12 9v4h-1M8.5 16c2 1.6 5 1.6 7 0'
        : 'M5 8.5a8 8 0 0 1 14 0M4 13a8 8 0 0 1 .3-2M20 11a10 10 0 0 1 0 5M7 19.5c.7-1.7 1-3.5 1-6a4 4 0 0 1 8 0c0 1.5 0 2.5-.2 3.8M12 13.5c0 3.2-.6 5.5-1.8 7.5M15 20.5c.2-.6.4-1.2.5-1.800'} />
    </svg>);
}

// One download shared by every screen (owner 05-12-2026 "the link takes a lot of time opening"):
// screens that open at the same time share one request, and a copy younger than `freshMs` is reused.
// `force` (after a save or a sync) always fetches again, after any request already running.
export function sharedRefresh(fn: (force: boolean) => Promise<boolean>, freshMs = 15_000) {
  let running: Promise<boolean> | null = null; let last = 0; let lastOk = false;
  const run = (force = false) => { running = fn(force).then((ok) => { if (ok) last = Date.now(); lastOk = ok; return ok; }).finally(() => { running = null; }); return running; };
  return (force = false): Promise<boolean> => {
    if (running) return force ? running.then(() => run(true)) : running;
    if (!force && Date.now() - last < freshMs) return Promise.resolve(lastOk);
    return run(force);
  };
}

/** Repeat `fn` every `ms` while the app is on screen; paused when the phone is locked or the app is in the background,
 *  and run once as soon as it comes back (owner 09-12-2026: fast app, little load on the server). Returns the stop function. */
export function poll(fn: () => void, ms: number, evenIdle = false) {
  // Owner 13-12-2026 (Neon bills while awake): a screen left open with nobody touching it stops refreshing after 10 minutes,
  // so the database can sleep at night; the first touch refreshes at once.
  const idle = () => !evenIdle && Date.now() - lastTouch > IDLE_MS;
  let paused = false;
  const t = setInterval(() => { if (document.hidden) return; if (idle()) paused = true; else fn(); }, ms);
  const back = () => { if (!document.hidden) fn(); };
  const touch = () => { lastTouch = Date.now(); if (paused && !document.hidden) { paused = false; fn(); } };
  document.addEventListener('visibilitychange', back);
  for (const e of TOUCH) window.addEventListener(e, touch, { passive: true, capture: true });
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); for (const e of TOUCH) window.removeEventListener(e, touch, { capture: true }); };
}
const IDLE_MS = 10 * 60_000, TOUCH = ['pointerdown', 'keydown'] as const;
let lastTouch = Date.now();

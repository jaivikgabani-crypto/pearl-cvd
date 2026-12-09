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
export function poll(fn: () => void, ms: number) {
  const t = setInterval(() => { if (!document.hidden) fn(); }, ms);
  const back = () => { if (!document.hidden) fn(); };
  document.addEventListener('visibilitychange', back);
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
}

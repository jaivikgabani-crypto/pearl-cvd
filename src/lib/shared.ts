// One download shared by every screen (owner 05-12-2026 "the link takes a lot of time opening"):
// screens that open at the same time share one request, and a copy younger than `freshMs` is reused.
// `force` (after a save or a sync) always fetches again, after any request already running.
export function sharedRefresh(fn: () => Promise<boolean>, freshMs = 15_000) {
  let running: Promise<boolean> | null = null; let last = 0; let lastOk = false;
  const run = () => { running = fn().then((ok) => { if (ok) last = Date.now(); lastOk = ok; return ok; }).finally(() => { running = null; }); return running; };
  return (force = false): Promise<boolean> => {
    if (running) return force ? running.then(run) : running;
    if (!force && Date.now() - last < freshMs) return Promise.resolve(lastOk);
    return run();
  };
}

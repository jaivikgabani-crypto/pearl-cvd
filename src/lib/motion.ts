// Liquid motion (owner 06-12-2026): real springs sampled into CSS linear() and run with the Web Animations API on
// transform only, so the phone's GPU does the work and the page never waits. The selection lens stretches while it travels
// and settles like a droplet. Falls back to a plain move where linear() is missing; no motion for "reduce motion".
const SMOOTH = 'linear(0, 0.013, 0.049, 0.1, 0.162, 0.23, 0.301, 0.373, 0.443, 0.51, 0.574, 0.632, 0.686, 0.735, 0.778, 0.817, 0.85, 0.88, 0.905, 0.926, 0.944, 0.959, 0.972, 0.982, 0.99, 0.996, 1.001, 1.005, 1.007, 1.009, 1.01, 1.011, 1.011, 1.011, 1.011, 1.01, 1.009, 1.008, 1.008, 1.007, 1.006, 1.005, 1.005, 1.004, 1.003, 1.003, 1.002, 1)';
const BOUNCY = 'linear(0, 0.02, 0.074, 0.152, 0.245, 0.347, 0.451, 0.554, 0.651, 0.74, 0.819, 0.888, 0.945, 0.992, 1.029, 1.057, 1.076, 1.088, 1.094, 1.095, 1.092, 1.086, 1.078, 1.069, 1.059, 1.049, 1.04, 1.031, 1.022, 1.015, 1.009, 1.004, 1, 0.996, 0.994, 0.992, 0.991, 0.991, 0.991, 0.991, 0.992, 0.993, 0.994, 0.995, 0.996, 0.997, 0.997, 1)';
export const SPRING = { smooth: { easing: SMOOTH, duration: 620 }, bouncy: { easing: BOUNCY, duration: 665 } };

const canLinear = () => typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)');
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Move a lens (absolutely placed at left: 0, transform-origin left) to x / width, stretching on the way. */
export function slideLens(el: HTMLElement, x: number, w: number) {
  const px = el.dataset.x != null ? Number(el.dataset.x) : null; const pw = Number(el.dataset.w || w);
  el.style.width = `${w}px`; el.style.transform = `translateX(${x}px)`;
  el.dataset.x = String(x); el.dataset.w = String(w);
  if (px == null || (px === x && pw === w) || reduced() || typeof el.animate !== 'function') return;
  const dist = Math.abs(x - px);
  const stretch = Math.min(1 + dist / (w * 3.2), 1.45);                    // longer jump → longer drop
  const mid = (px + pw / 2 + x + w / 2) / 2 - (w * stretch) / 2;            // centred between the two tabs
  el.getAnimations().forEach((a) => a.cancel());
  el.animate([
    { transform: `translateX(${px}px) scale(${pw / w}, 1)` },
    { transform: `translateX(${mid}px) scale(${stretch}, ${1 / Math.sqrt(stretch)})`, offset: 0.4 },
    { transform: `translateX(${x}px) scale(1, 1)` },
  ], canLinear() ? { duration: SPRING.smooth.duration, easing: SMOOTH } : { duration: 420, easing: 'cubic-bezier(.3, 1.25, .5, 1)' });
}

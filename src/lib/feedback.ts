'use client';
// Scan acknowledgement (owner 02-12-2026): the phone vibrates as soon as a code is read.
// Good read = one firm buzz; read but not accepted (not found, already in list) = two short buzzes.
// iPhone browsers have no vibration, so there a short beep is played instead.
let ctx: AudioContext | null = null;
function beep(ok: boolean) {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AC) return;
    ctx ??= new AC(); void ctx.resume();
    const tones = ok ? [[1800, 0]] : [[600, 0], [600, 0.16]];
    for (const [hz, at] of tones) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; o.type = 'square';
      const t = ctx.currentTime + at; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.12);
    }
  } catch { /* sound is optional */ }
}
export function scanFeedback(ok = true) {
  const v = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.vibrate(ok ? 200 : [90, 70, 90]);
  if (!v) beep(ok);
}

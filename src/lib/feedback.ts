'use client';
// Scan acknowledgement (owner 02-12-2026): the phone vibrates as soon as a code is read.
// Good read = one firm buzz; read but not accepted (not found, already in list) = two short buzzes.
// iPhone browsers have no vibration API. On iOS 18+ Safari, toggling a native switch control gives a system haptic tap, so we use that;
// a short beep is played too (iPhone only plays sound after the first tap on the page, so audio is unlocked on the first touch).
let ctx: AudioContext | null = null;
let sw: HTMLLabelElement | null = null;

const isIOS = () => typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function audio(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null; ctx ??= new AC(); return ctx;
  } catch { return null; }
}

/** start the audio; an iPhone that cannot (in a call, audio busy) refuses: stay quiet, sound is optional (Sentry PEARL-CVD-K) */
const wake = (a: AudioContext) => { a.resume().catch(() => {}); };

// iPhone: create/resume the audio on the first touch so later beeps (from the camera loop, no tap) are allowed
if (typeof window !== 'undefined') {
  const unlock = () => {
    const a = audio(); if (!a) return;
    wake(a); const b = a.createBuffer(1, 1, 22050); const s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(0);
    if (a.state === 'running') { window.removeEventListener('touchend', unlock, true); window.removeEventListener('pointerup', unlock, true); }
  };
  window.addEventListener('touchend', unlock, true); window.addEventListener('pointerup', unlock, true);
}

function beep(ok: boolean) {
  const a = audio(); if (!a) return;
  try {
    wake(a);
    const tones = ok ? [[1800, 0]] : [[600, 0], [600, 0.16]];
    for (const [hz, at] of tones) {
      const o = a.createOscillator(), g = a.createGain(); o.frequency.value = hz; o.type = 'square';
      const t = a.currentTime + at; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.12);
    }
  } catch { /* sound is optional */ }
}

/** iOS 18+: a hidden <input type=checkbox switch>; clicking its label makes Safari play the system haptic. */
function iosTap() {
  try {
    if (!sw) {
      sw = document.createElement('label'); sw.setAttribute('aria-hidden', 'true');
      sw.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
      sw.appendChild(i); document.body.appendChild(sw);
    }
    sw.click();
  } catch { /* haptic is optional */ }
}

export function scanFeedback(ok = true) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && !isIOS() && navigator.vibrate(ok ? 200 : [90, 70, 90])) return;
  if (isIOS()) { iosTap(); if (!ok) setTimeout(iosTap, 160); }
  beep(ok);
}

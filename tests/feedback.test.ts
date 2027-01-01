// Scan sound: an iPhone that cannot start its audio (in a call, audio busy) must stay quiet, not raise an error (Sentry PEARL-CVD-K).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const handlers: Record<string, () => void> = {};
const unhandled = vi.fn();
class NoAudio {
  state = 'suspended'; currentTime = 0; destination = {};
  resume() { return Promise.reject(new DOMException('Failed to start the audio device', 'InvalidStateError')); }
  createBuffer() { return {}; }
  createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
  createOscillator() { return { frequency: { value: 0 }, type: '', connect: (g: unknown) => g, start() {}, stop() {} }; }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
}
beforeEach(() => {
  vi.resetModules(); unhandled.mockClear(); process.on('unhandledRejection', unhandled);
  vi.stubGlobal('window', { AudioContext: NoAudio, addEventListener: (e: string, f: () => void) => { handlers[e] = f; }, removeEventListener() {} });
});
afterEach(() => { process.off('unhandledRejection', unhandled); vi.unstubAllGlobals(); });
const later = () => new Promise((r) => setTimeout(r, 20));

it('a touch while the audio cannot start raises no error', async () => {
  await import('../src/lib/feedback');
  handlers.touchend(); await later();
  expect(unhandled).not.toHaveBeenCalled();
});
it('a scan beep while the audio cannot start raises no error', async () => {
  const { scanFeedback } = await import('../src/lib/feedback');
  scanFeedback(true); await later();
  expect(unhandled).not.toHaveBeenCalled();
});

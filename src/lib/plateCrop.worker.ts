// the block finder off the main thread: { img, rows, total, box } in, Found[] out (more than one = the operator picks the rows)
import { find, type FindJob } from './blockFind';
const w = self as unknown as { onmessage: ((e: MessageEvent<FindJob>) => void) | null; postMessage(m: unknown): void };
w.onmessage = (e) => { try { w.postMessage({ ok: find(e.data) }); } catch (x) { w.postMessage({ err: x instanceof Error ? x.message : String(x) }); } };

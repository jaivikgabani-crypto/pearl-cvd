import { beforeEach, describe, expect, it, vi } from 'vitest';

// A form whose record has no number yet (utility, cylinders, maintenance, repair): PR 5B. The server answers a repeated client_id with
// the first answer (sync_push), so the ids must belong to the VALUES: same values → same ids, changed values → new ids.
type Item = { client_id: string; kind: string; payload: Record<string, unknown> };
const sent: Item[] = []; let answer: 'applied' | 'lost' = 'applied';
vi.mock('../src/lib/db', () => ({
  onceMore: async <T>(f: () => Promise<T>) => f(), kvGet: async (k: string) => (k === 'person_session' ? { id: 'ps', expiresAt: new Date(Date.now() + 3_600_000).toISOString() } : undefined), kvSet: async () => {}, kvSaveSoon: () => {},
  db: () => ({ outbox: { where: () => ({ equals: () => ({ toArray: async () => [] }) }) } }),
}));
vi.mock('../src/lib/photos', () => ({ ensurePhotosUploaded: async () => true }));
vi.mock('../src/lib/outbox', async (orig) => ({ ...(await orig<typeof import('../src/lib/outbox')>()), itemsSince: async () => [] }));
vi.mock('../src/lib/supabase', () => ({ supabase: () => ({ rpc: (name: string, args: { p_items?: Item[] }) => {
  const done = name === 'sync_push'
    ? Promise.resolve().then(() => { sent.push(...args.p_items!); return answer === 'lost' ? { data: null, error: new Error('lost') } : { data: args.p_items!.map((i) => ({ client_id: i.client_id, status: 'applied' })), error: null }; })
    : Promise.resolve({ data: null, error: null });
  return Object.assign(done, { abortSignal: () => done });
} }) }));
vi.stubGlobal('navigator', { onLine: true });
vi.stubGlobal('window', { dispatchEvent: () => true });
vi.stubGlobal('sessionStorage', { setItem: () => {}, getItem: () => null, removeItem: () => {} });
const { actOnce, RETRY_MS } = await import('../src/lib/floor');
const add = (v: string, by = 'a') => actOnce('utility.add', { form_id: 'f', unit_id: null, vals: { p: v }, signed_by: by }, 'ps', { idField: 'reading_id', stamp: () => ({ taken_at: new Date().toISOString() }) });

describe('actOnce', () => {
  beforeEach(() => { sent.length = 0; answer = 'applied'; });
  it('two taps while one is on its way send once', async () => {
    const [a, b] = await Promise.all([add('1'), add('1')]);
    expect(a).toBe(b); expect(sent).toHaveLength(1);
  });
  it('a retry of the same values after a lost answer keeps both ids, whoever signs it', async () => {
    answer = 'lost'; await expect(add('2')).rejects.toThrow(); answer = 'applied'; await add('2', 'b');
    expect(sent).toHaveLength(2);
    expect(sent[1].client_id).toBe(sent[0].client_id); expect(sent[1].payload.reading_id).toBe(sent[0].payload.reading_id);
  });
  it('changed values after a lost answer are a new save, never answered with the old one', async () => {
    answer = 'lost'; await expect(add('3')).rejects.toThrow(); answer = 'applied'; await add('4');
    expect(sent[1].client_id).not.toBe(sent[0].client_id); expect(sent[1].payload.reading_id).not.toBe(sent[0].payload.reading_id);
  });
  it('the same values again after a save, or long after a lost one, are a new record', async () => {
    await add('5'); await add('5');
    expect(sent[1].client_id).not.toBe(sent[0].client_id);
    answer = 'lost'; await expect(add('6')).rejects.toThrow(); answer = 'applied';
    const now = Date.now(); const spy = vi.spyOn(Date, 'now').mockReturnValue(now + RETRY_MS + 1);
    await add('6'); spy.mockRestore();
    expect(sent.at(-1)!.client_id).not.toBe(sent.at(-2)!.client_id);
  });
});

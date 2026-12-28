// Just enough CBOR (RFC 8949) for a WebAuthn attestation object and a COSE P-256 key: no package, to keep the Worker small (PR 163).

export type Cbor = number | string | boolean | null | Uint8Array | Cbor[] | Map<Cbor, Cbor>;

/** the value that starts at `at`, and where it ends. Definite lengths only; anything else is refused. */
export function cborDecode(b: Uint8Array, at = 0, depth = 0): { value: Cbor; end: number } {
  const need = (n: number) => { if (at + n > b.length) throw new Error('BAD_CBOR'); };
  if (depth > 8) throw new Error('BAD_CBOR');
  need(1);
  const head = b[at++], major = head >> 5, info = head & 31;
  let n = info;
  if (info > 26) throw new Error('BAD_CBOR');          // 64-bit and indefinite lengths never appear here
  if (info >= 24) { const size = 1 << (info - 24); need(size); n = 0; for (let i = 0; i < size; i++) n = n * 256 + b[at++]; }
  if (major === 0) return { value: n, end: at };
  if (major === 1) return { value: -1 - n, end: at };
  if (major === 2 || major === 3) {
    need(n); const bytes = b.slice(at, at + n);
    return { value: major === 2 ? bytes : new TextDecoder().decode(bytes), end: at + n };
  }
  if (major === 4) {
    const out: Cbor[] = [];
    for (let i = 0; i < n; i++) { const r = cborDecode(b, at, depth + 1); out.push(r.value); at = r.end; }
    return { value: out, end: at };
  }
  if (major === 5) {
    const out = new Map<Cbor, Cbor>();
    for (let i = 0; i < n; i++) { const k = cborDecode(b, at, depth + 1); const v = cborDecode(b, k.end, depth + 1); out.set(k.value, v.value); at = v.end; }
    return { value: out, end: at };
  }
  if (major === 7 && (info === 20 || info === 21)) return { value: info === 21, end: at };
  if (major === 7 && info === 22) return { value: null, end: at };
  throw new Error('BAD_CBOR');
}

/** DER header of a SubjectPublicKeyInfo for an uncompressed P-256 point; the point (04 · x · y) follows */
const SPKI_P256 = [0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00];

/** a COSE_Key (kty EC2, alg ES256, crv P-256) as SPKI bytes, which crypto.subtle can read; any other key is refused */
export function coseToSpki(key: Cbor): Uint8Array<ArrayBuffer> {
  if (!(key instanceof Map) || key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1) throw new Error('UNSUPPORTED_KEY');
  const x = key.get(-2), y = key.get(-3);
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) throw new Error('UNSUPPORTED_KEY');
  return new Uint8Array([...SPKI_P256, 0x04, ...x, ...y]);
}

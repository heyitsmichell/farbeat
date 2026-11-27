// Minimal UUID v7 (RFC 9562): 48-bit unix ms timestamp, version 7, 74 random bits.
// Monotonic within the same ms via a counter in rand_a so ids sort in generation order.
let lastMs = -1;
let seq = 0;

function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  const g = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (g?.getRandomValues) g.getRandomValues(b);
  else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256); // fallback: non-crypto, ids need uniqueness not secrecy
  return b;
}

export function uuidv7(nowMs: number = Date.now()): string {
  let ms = nowMs;
  if (ms <= lastMs) {
    ms = lastMs;
    seq++;
    if (seq > 0xfff) { ms = lastMs + 1; seq = 0; }
  } else {
    seq = 0;
  }
  lastMs = ms;
  const b = new Uint8Array(16);
  const r = randomBytes(10);
  // 48-bit timestamp
  const hi = Math.floor(ms / 0x10000);
  const lo = ms % 0x10000;
  b[0] = (hi / 0x1000000) & 0xff; b[1] = (hi >> 16) & 0xff; b[2] = (hi >> 8) & 0xff; b[3] = hi & 0xff;
  b[4] = (lo >> 8) & 0xff; b[5] = lo & 0xff;
  // version 7 + 12-bit counter
  b[6] = 0x70 | ((seq >> 8) & 0x0f); b[7] = seq & 0xff;
  // variant 10 + random
  b[8] = 0x80 | (r[0] & 0x3f);
  for (let i = 9; i < 16; i++) b[i] = r[i - 8];
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function uuidv7Timestamp(id: string): number {
  return parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}

/** Test helper: reset monotonic state. */
export function __resetUuidv7ForTests() { lastMs = -1; seq = 0; }

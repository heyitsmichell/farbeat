// Chunked SecureStore storage (values >2048 bytes are unreliable on some platforms). No dependency on the install check,
// so installCheck.ts can wipe through it without a cycle; supabase.ts wraps it with the "await install check" gate.
//
// Crash-safe writes (C-17): new chunks go under the other generation ('a'/'b'), the pointer `${key}__g` ("gen:count") switches
// last, and only then is the old data deleted. Whatever instant the app dies, getItem sees either the whole old value or the whole
// new one.
//
// Readable after the first unlock (QA-P2-269): iOS can start the app on a locked phone. This device only: a session restored
// from a backup onto a second phone would share one rotating refresh token, and the server then ends the session on both.
// An overwrite with this option also moves an old "when unlocked" item over (reads and deletes ignore it; Android too).
// One queue per key: a read or write overlapping a write would find chunks deleted or mixed (auth-js runs without a lock).
//
// Sessions written by the old format (`${key}__n` count + `${key}__${i}` chunks, or a plain `${key}`) are still read.
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;
const legacyCount = (k: string) => `${k}__n`;
const ptrKey = (k: string) => `${k}__g`;
const chunkKey = (k: string, gen: string, i: number) => `${k}__${gen}__${i}`;
type Ptr = { gen: 'a' | 'b'; n: number };
const write = (k: string, v: string) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });

const tails = new Map<string, Promise<unknown>>();
function queued<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (tails.get(key) ?? Promise.resolve()).then(job);
  tails.set(key, run.catch(() => {})); // a failed job must not block the next one
  return run;
}

function parsePtr(raw: string | null): Ptr | null {
  const m = raw ? /^([ab]):(\d+)$/.exec(raw) : null;
  return m ? { gen: m[1] as 'a' | 'b', n: Number(m[2]) } : null;
}

async function deleteGen(key: string, p: Ptr) {
  for (let i = 0; i < p.n; i++) await SecureStore.deleteItemAsync(chunkKey(key, p.gen, i));
}
async function deleteLegacy(key: string) {
  const n = await SecureStore.getItemAsync(legacyCount(key));
  if (n != null) {
    for (let i = 0; i < Number(n); i++) await SecureStore.deleteItemAsync(`${key}__${i}`);
    await SecureStore.deleteItemAsync(legacyCount(key));
  }
}

const unqueued = {
  async getItem(key: string): Promise<string | null> {
    const p = parsePtr(await SecureStore.getItemAsync(ptrKey(key)));
    if (p) {
      const parts: string[] = [];
      for (let i = 0; i < p.n; i++) {
        const part = await SecureStore.getItemAsync(chunkKey(key, p.gen, i));
        if (part == null) return null; // corrupted: treat as signed-out
        parts.push(part);
      }
      return parts.join('');
    }
    // Old format.
    const n = await SecureStore.getItemAsync(legacyCount(key));
    if (n == null) return SecureStore.getItemAsync(key);
    const parts: string[] = [];
    for (let i = 0; i < Number(n); i++) {
      const part = await SecureStore.getItemAsync(`${key}__${i}`);
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    const old = parsePtr(await SecureStore.getItemAsync(ptrKey(key)));
    if (value.length <= CHUNK) {
      // Single value: the write itself is atomic. The pointer is dropped after, so a crash in between still reads the old value.
      await write(key, value);
      await SecureStore.deleteItemAsync(ptrKey(key));
      if (old) await deleteGen(key, old);
      await deleteLegacy(key);
      return;
    }
    const gen: 'a' | 'b' = old?.gen === 'a' ? 'b' : 'a';
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await write(chunkKey(key, gen, i), value.slice(i * CHUNK, (i + 1) * CHUNK));
    await write(ptrKey(key), `${gen}:${n}`); // commit point
    if (old) await deleteGen(key, old);
    await deleteLegacy(key);
    await SecureStore.deleteItemAsync(key);
  },
  async removeItem(key: string): Promise<void> {
    const old = parsePtr(await SecureStore.getItemAsync(ptrKey(key)));
    await SecureStore.deleteItemAsync(ptrKey(key)); // invisible first, then tidy
    if (old) await deleteGen(key, old);
    await deleteLegacy(key);
    await SecureStore.deleteItemAsync(key);
  },
};

export const rawChunked = {
  getItem: (key: string) => queued(key, () => unqueued.getItem(key)),
  setItem: (key: string, value: string) => queued(key, () => unqueued.setItem(key, value)),
  removeItem: (key: string) => queued(key, () => unqueued.removeItem(key)),
  /** Deletes without reading, for an entry that cannot be read (its chunks stay behind, unreferenced). */
  forceRemove: (key: string) => queued(key, async () => { for (const k of [ptrKey(key), legacyCount(key), key]) await SecureStore.deleteItemAsync(k); }),
};

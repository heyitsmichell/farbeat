// Chunked SecureStore storage (values >2048 bytes are unreliable on some platforms). No dependency on the install check,
// so installCheck.ts can wipe through it without a cycle; supabase.ts wraps it with the "await install check" gate.
//
// Crash-safe writes (C-17): new chunks go under the other generation ('a'/'b'), the pointer `${key}__g` ("gen:count") switches
// last, and only then is the old data deleted. Whatever instant the app dies, getItem sees either the whole old value or the whole
// new one. Sessions written by the old format (`${key}__n` count + `${key}__${i}` chunks, or a plain `${key}`) are still read.
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;
const legacyCount = (k: string) => `${k}__n`;
const ptrKey = (k: string) => `${k}__g`;
const chunkKey = (k: string, gen: string, i: number) => `${k}__${gen}__${i}`;
type Ptr = { gen: 'a' | 'b'; n: number };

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

export const rawChunked = {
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
      await SecureStore.setItemAsync(key, value);
      await SecureStore.deleteItemAsync(ptrKey(key));
      if (old) await deleteGen(key, old);
      await deleteLegacy(key);
      return;
    }
    const gen: 'a' | 'b' = old?.gen === 'a' ? 'b' : 'a';
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(chunkKey(key, gen, i), value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(ptrKey(key), `${gen}:${n}`); // commit point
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

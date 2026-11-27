// Chunked SecureStore storage (values >2048 bytes are unreliable on some platforms). No dependency on the install check,
// so installCheck.ts can wipe through it without a cycle; supabase.ts wraps it with the "await install check" gate.
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;
const countKey = (k: string) => `${k}__n`;

export const rawChunked = {
  async getItem(key: string): Promise<string | null> {
    const n = await SecureStore.getItemAsync(countKey(key));
    if (n == null) return SecureStore.getItemAsync(key);
    const parts: string[] = [];
    for (let i = 0; i < Number(n); i++) {
      const p = await SecureStore.getItemAsync(`${key}__${i}`);
      if (p == null) return null; // corrupted: treat as signed-out
      parts.push(p);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    await rawChunked.removeItem(key);
    if (value.length <= CHUNK) return SecureStore.setItemAsync(key, value);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${key}__${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(countKey(key), String(n));
  },
  async removeItem(key: string): Promise<void> {
    const n = await SecureStore.getItemAsync(countKey(key));
    if (n != null) {
      for (let i = 0; i < Number(n); i++) await SecureStore.deleteItemAsync(`${key}__${i}`);
      await SecureStore.deleteItemAsync(countKey(key));
    }
    await SecureStore.deleteItemAsync(key);
  },
};

// MMKV for small KV (prefs, cached session hints). react-native-mmkv v4 exposes createMMKV().
// NOTE (QA-B14): checked against the installed typings still pending; v3 used `new MMKV()`; v4 (Nitro) uses `createMMKV()`. Adjust if the installed typings differ.
import { createMMKV } from 'react-native-mmkv';

export const storage = createMMKV({ id: 'ldr-prefs' });

export const prefs = {
  getString: (k: string) => storage.getString(k),
  set: (k: string, v: string | number | boolean) => storage.set(k, v),
  getBool: (k: string) => storage.getBoolean(k),
  remove: (k: string) => storage.remove(k),
};

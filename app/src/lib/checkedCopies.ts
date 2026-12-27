// The check and the phone's own copies of what gets checked. No React, so sign-out and unpair can empty it (AppProvider).
import { Directory, File, Paths } from 'expo-file-system';
import { checkImage, checkVideo, policy } from '../../modules/sensitive-check';
import { createSensitive } from './sensitiveStore';

export const sensitive = createSensitive({ policy, check: (uri, kind) => (kind === 'video' ? checkVideo(uri) : checkImage(uri)) });

const copies = new Map<string, Promise<string>>();
let generation = 0;
const folder = () => new Directory(Paths.cache, 'sensitive');
function deleteFolder(): void {
  try { const d = folder(); if (d.exists) d.delete(); } catch { /* the phone empties its cache itself */ }
}
deleteFolder(); // left over from the last run

/** Sign-out and the end of a space: no copy, result or "Show it" stays behind. */
export function forgetChecked(): void {
  generation++;
  copies.clear();
  sensitive.reset();
  deleteFolder();
}

export function copyOf(id: string, source: string | (() => Promise<string>)): Promise<string> {
  let p = copies.get(id);
  if (!p) {
    const mine = generation;
    p = (async () => {
      const d = folder();
      if (!d.exists) d.create({ intermediates: true });
      const file = new File(d, id.replace(/[^\w.-]/g, '_'));
      await File.downloadFileAsync(typeof source === 'string' ? source : await source(), file, { idempotent: true });
      if (mine !== generation) { file.delete(); throw new Error('FORGOTTEN'); }
      return file.uri;
    })();
    copies.set(id, p);
    p.catch(() => { if (mine === generation) copies.delete(id); });
  }
  return p;
}

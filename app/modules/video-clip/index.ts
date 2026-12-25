// Cuts a chosen video to the wanted part, makes it 720p (or 1080p with Farbeat Pro), and leaves out everything written in the file besides picture
// and sound: where it was filmed, when, and on which phone. The original is only read. (Media3 on Android, AVFoundation on iOS.)
import { requireOptionalNativeModule } from 'expo-modules-core';

export type ClipInput = { uri: string; startMs: number; endMs: number; outUri: string; /** Never enlarged: a smaller video keeps its size. */ shortSide: number; bitrate: number };
type Native = {
  durationMs(uri: string): Promise<number>;
  /** Writes a new mp4 at outUri. Rejects with ERR_CLIP_LOCATION (and deletes the file) if a location is still in it. */
  prepare(uri: string, startMs: number, endMs: number, outUri: string, shortSide: number, bitrate: number): Promise<{ durationMs: number }>;
  cancel(): Promise<void>;
  /** Android only: a new file in the gallery. */
  saveToGallery?(uri: string, name: string, mime: string): Promise<void>;
  addListener(event: 'onProgress', cb: (e: { progress: number }) => void): { remove(): void };
};
const native = requireOptionalNativeModule<Native>('VideoClip');
const need = (): Native => { if (!native) throw new Error('VIDEO_CLIP_UNAVAILABLE'); return native; };

export const clipDuration = async (uri: string): Promise<number> => need().durationMs(uri);
export const prepareClip = async (a: ClipInput): Promise<{ durationMs: number }> => need().prepare(a.uri, a.startMs, a.endMs, a.outUri, a.shortSide, a.bitrate);
export const cancelClip = async (): Promise<void> => { try { await native?.cancel(); } catch { /* nothing was running */ } };
export function onClipProgress(cb: (progress: number) => void): () => void {
  const sub = native?.addListener('onProgress', (e) => cb(e.progress));
  return () => sub?.remove();
}
export const saveToGallery = async (uri: string, name: string, mime: string): Promise<void> => {
  const n = need();
  if (!n.saveToGallery) throw new Error('VIDEO_CLIP_UNAVAILABLE');
  await n.saveToGallery(uri, name, mime);
};

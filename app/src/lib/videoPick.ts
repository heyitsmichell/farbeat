// A video from the phone's own gallery. The phone's picker shows it, so Farbeat never gets to look through the gallery.
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Sentry from '@sentry/react-native';
import type { VideoPlayer } from 'expo-video';
import { clipDuration, prepareClip } from '../../modules/video-clip';
import { newId } from './data';
import { fittingBitrate, type VideoMake } from './videoLogic';

export type PickedVideo = { uri: string; ms: number };

export async function pickVideo(): Promise<PickedVideo | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'], allowsEditing: false, exif: false,
    videoExportPreset: ImagePicker.VideoExportPreset.Passthrough, // we make it smaller ourselves, once
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  const ms = a.duration || await clipDuration(a.uri).catch(() => 0);
  return { uri: a.uri, ms };
}

/** Only the kind of error: the full message can hold a file name. */
export const pickErrorCode = (e: unknown): string => {
  const x = e as { code?: unknown; message?: unknown } | null;
  const domain = /\b[A-Za-z]+ErrorDomain\b[^0-9-]{0,12}-?\d+/.exec(String(x?.message ?? ''))?.[0];
  return [typeof x?.code === 'string' ? x.code : 'unknown', domain].filter(Boolean).join(' ');
};
export function reportPickError(e: unknown): void {
  try { Sentry.captureMessage(`video pick failed: ${pickErrorCode(e)}`, 'warning'); } catch { /* reporting is off */ }
}

/** Only ever deletes the picker's own copy, never the video in the gallery. */
export function forgetPicked(p: PickedVideo): void {
  if (!p.uri.startsWith(Paths.cache.uri)) return;
  try { new File(p.uri).delete(); } catch { /* the phone empties its cache itself */ }
}

const clips = () => { const d = new Directory(Paths.cache, 'video-clips'); if (!d.exists) d.create({ intermediates: true }); return d; };
/** The wanted part as a small mp4 without its location. */
export async function makeClip(p: PickedVideo, part: { startMs: number; endMs: number }, make: VideoMake): Promise<{ uri: string; ms: number }> {
  const out = new File(clips(), `${newId()}.mp4`);
  let { durationMs } = await prepareClip({ uri: p.uri, ...part, outUri: out.uri, ...make });
  const lower = fittingBitrate(make.bitrate, out.size ?? 0);
  if (lower) ({ durationMs } = await prepareClip({ uri: p.uri, ...part, outUri: out.uri, ...make, bitrate: lower }));
  return { uri: out.uri, ms: durationMs || part.endMs - part.startMs };
}

export const isTooBig = (uri: string, bitrate: number): boolean => { try { return fittingBitrate(bitrate, new File(uri).size ?? 0) != null; } catch { return false; } };
/** A recording over the server's limit is made again a little smaller. If that fails, the recording itself is kept. */
export async function fitRecording(uri: string, ms: number, make: VideoMake): Promise<string> {
  try {
    const bitrate = fittingBitrate(make.bitrate, new File(uri).size ?? 0) ?? make.bitrate;
    const clip = await makeClip({ uri, ms }, { startMs: 0, endMs: ms }, { ...make, bitrate });
    try { new File(uri).delete(); } catch { /* the phone empties its cache itself */ }
    return clip.uri;
  } catch { return uri; }
}

/** Small stills for the strip. They stay on this phone and are only decoration, so a failure leaves plain blocks. */
export async function stripStills(player: VideoPlayer, totalMs: number, count: number): Promise<string[]> {
  const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * (totalMs / 1000));
  const stills = await player.generateThumbnailsAsync(times, { maxHeight: 160, maxWidth: 160 });
  const out: string[] = [];
  for (const s of stills) out.push((await (await ImageManipulator.manipulate(s).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.6 })).uri);
  return out;
}

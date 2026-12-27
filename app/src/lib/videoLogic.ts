// Pure helpers for little videos.
import { errorCode } from './errors';
import type { WindowClass } from './windowClass';

/** column: phones. side: picture left, words right (unfolded). table: half-folded, picture above the hinge. */
export type VideoLayout =
  | { kind: 'column' }
  | { kind: 'side'; left: number; gap: number; right: number }
  | { kind: 'table'; top: number; band: number };
export const SIDE_PAD = 24;
export const TABLE_MAX = 464;
const SIDE_GAP = 48;
const MIN_BAND = 24;
/** At large text the words need this much beside the picture. */
const LARGE_RIGHT_MIN = 360;

export function videoLayout(o: {
  width: number; cls: WindowClass; fontScale: number;
  /** Safe-area insets at the sides: the pages lay out between them. */
  insets?: { left: number; right: number };
  fold: { tabletop: boolean; book: boolean; hingeX: number | null; bounds: { y: number; width: number; height: number } | null };
}): VideoLayout {
  const { tabletop, book, bounds } = o.fold;
  const inset = o.insets ?? { left: 0, right: 0 };
  const width = o.width - inset.left - inset.right;
  const hingeX = o.fold.hingeX == null ? null : o.fold.hingeX - inset.left;
  if (tabletop && bounds) return { kind: 'table', top: Math.max(0, bounds.y), band: Math.max(MIN_BAND, bounds.height) };
  if (o.cls !== 'expanded' && !book) return { kind: 'column' };
  const gap = Math.max(SIDE_GAP, hingeX != null ? bounds?.width ?? 0 : 0);
  const split = hingeX ?? width / 2;
  const left = split - gap / 2 - SIDE_PAD;
  const right = width - split - gap / 2 - SIDE_PAD;
  if (o.fontScale >= 1.35 && right < LARGE_RIGHT_MIN) return { kind: 'column' };
  return { kind: 'side', left, gap, right };
}

export const VIDEO_MAX_MS = 60_000;
export const VIDEO_MIN_MS = 1_000;
export const NOTE_MAX = 80;
/** How a video is made: the short side in pixels, and bits a second. */
export type VideoMake = { shortSide: number; bitrate: number };
/** About 20 MB a minute. */
export const VIDEO_NORMAL: VideoMake = { shortSide: 720, bitrate: 2_500_000 };
/** Farbeat Pro, when switched on: about 39 MB a minute. */
export const VIDEO_HIGH: VideoMake = { shortSide: 1080, bitrate: 5_000_000 };
/** The server takes 50 MB (52,428,800 bytes). Encoders do not hit their bitrate exactly, so stay a little under. */
export const VIDEO_MAX_BYTES = 50_000_000;
/** The bitrate for a second try, when the first came out at `bytes`; null when it already fits. */
export const fittingBitrate = (bitrate: number, bytes: number): number | null =>
  (bytes <= VIDEO_MAX_BYTES ? null : Math.floor(bitrate * (VIDEO_MAX_BYTES / bytes) * 0.85));
export const MIN_FREE_BYTES = 150 * 1024 * 1024;

export type VideoState = { enabled: boolean; premium: boolean; can_send: boolean; kept: number; paused?: boolean };
export type VideoRow = {
  id: string; sender_id: string; storage_path: string; duration_ms: number; note: string | null; reply_to: string | null; can_save: boolean;
  created_at: string; watched: boolean; hearted: boolean; answer: string | null; kept: boolean; ends_at: string | null;
};

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
/** What the server accepts. The recorder ends a moment before or after the limit: both are the full 60 seconds. */
export const clampVideoMs = (ms: number): number => (ms >= VIDEO_MAX_MS - 300 ? VIDEO_MAX_MS : Math.max(VIDEO_MIN_MS, Math.round(ms)));
/** A chosen video this long goes straight to the review; a longer one is cut first. */
export const needsTrim = (ms: number): boolean => ms > VIDEO_MAX_MS + 300;
/** The part of a chosen video that is sent: up to 60 seconds, always inside the video. */
export function clipPart(startMs: number, totalMs: number): { startMs: number; endMs: number } {
  const start = Math.round(Math.min(Math.max(0, startMs), Math.max(0, totalMs - VIDEO_MAX_MS)));
  return { startMs: start, endMs: Math.min(totalMs, start + VIDEO_MAX_MS) };
}
const PART_MIN = 44;
/** Where the frame sits on a strip `width` wide. A long video would make it too thin to hold, so it never gets under 44. */
export function partFrame(startMs: number, totalMs: number, width: number): { x: number; width: number } {
  const w = Math.min(width, Math.max(PART_MIN, (VIDEO_MAX_MS / Math.max(totalMs, 1)) * width));
  const room = totalMs - VIDEO_MAX_MS;
  return { x: room > 0 ? (clipPart(startMs, totalMs).startMs / room) * (width - w) : 0, width: w };
}
/** The other way round: the start of the part when the frame's left edge is at `x`. */
export function partStart(x: number, totalMs: number, width: number): number {
  const free = width - partFrame(0, totalMs, width).width;
  return free > 0 ? clipPart((x / free) * (totalMs - VIDEO_MAX_MS), totalMs).startMs : 0;
}
/** Their videos I have not watched yet, newest first. */
export const waitingVideos = (videos: VideoRow[] | undefined, me: string | undefined): VideoRow[] =>
  (videos ?? []).filter((v) => !!me && v.sender_id !== me && !v.watched).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
export const secondsLeft = (ms: number): number => Math.max(0, Math.ceil((VIDEO_MAX_MS - ms) / 1000));

export type CameraStep = 'ask' | 'denied' | 'camera' | 'silent';
type P = 'granted' | 'denied' | 'undetermined' | 'blocked';
/** `asked` = the phone's own questions were shown just now, so a "no" is an answer and not a reason to ask again. */
export function cameraStep(cam: P, mic: P, asked: boolean): CameraStep {
  if (cam === 'blocked' || (asked && cam !== 'granted')) return 'denied';
  if (cam !== 'granted') return 'ask';
  if (mic === 'granted') return 'camera';
  return mic === 'blocked' || asked ? 'silent' : 'ask';
}

export const videoPath = (coupleId: string, userId: string, id: string, file: string): string =>
  `${coupleId}/${userId}/${id}.${/\.mov$/i.test(file) ? 'mov' : 'mp4'}`;
export const videoMime = (file: string): string => (/\.mov$/i.test(file) ? 'video/quicktime' : 'video/mp4');

export function classifySendError(e: unknown, online: boolean): 'later' | 'limit' | 'paused' | 'failed' {
  if (errorCode(e) === 'VIDEO_LIMIT') return 'limit';
  if (errorCode(e) === 'VIDEO_PAUSED') return 'paused';
  const m = typeof e === 'string' ? e : (e as { message?: string } | null)?.message ?? '';
  if (!online || /network|timed? ?out|abort|connection|offline|hostname|fetch failed/i.test(m)) return 'later';
  return 'failed';
}

/** Memories and kept videos in one list, newest first. */
export function withKeptVideos<M extends { id: string; created_at: string }>(memories: M[], videos: VideoRow[]): (M | { id: string; created_at: string; video: VideoRow })[] {
  const kept = videos.filter((v) => v.kept).map((v) => ({ id: v.id, created_at: v.created_at, video: v }));
  return kept.length ? [...memories, ...kept].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)) : memories;
}

/** "Sat, Jan 23" */
export const endDay = (iso: string): string => new Date(iso).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
export const spokenSeconds = (ms: number): number => Math.max(1, Math.floor(ms / 1000));
/** How long a stopped recording is. Progress arrives in steps and can be late (QA-P2-186), so the time since the last one counts too. */
export function recordedMs(r: { ms: number; at: number; startedAt: number; stoppedAt: number | null }, now: number): number {
  if (r.stoppedAt == null) return r.ms || now - r.startedAt; // ended by itself: only what the camera said
  return r.ms ? r.ms + Math.max(0, r.stoppedAt - r.at) : r.stoppedAt - r.startedAt;
}

/** "Here until Sunday" only in the last three days; null otherwise. */
export function endingSoon(endsAt: string | null, now: Date): Date | null {
  if (!endsAt) return null;
  const end = new Date(endsAt);
  const left = end.getTime() - now.getTime();
  return left > 0 && left <= 3 * 86_400_000 ? end : null;
}

/** A spoken label: each part as its own short sentence; empty parts are left out. */
export const spokenSentences = (parts: (string | null | undefined)[]): string =>
  parts.map((p) => (p ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).map((p) => (/[.!?…]$/.test(p) ? p : `${p}.`)).join(' ');

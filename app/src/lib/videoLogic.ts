// Pure helpers for little videos.
import { errorCode } from './errors';

export const VIDEO_MAX_MS = 60_000;
export const VIDEO_MIN_MS = 1_000;
export const NOTE_MAX = 80;
/** 720p at this bitrate is about 19 MB a minute; the server takes 50 MB. */
export const VIDEO_BITRATE = 2_500_000;
export const MIN_FREE_BYTES = 150 * 1024 * 1024;

export type VideoState = { enabled: boolean; premium: boolean; can_send: boolean; kept: number };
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

export function classifySendError(e: unknown, online: boolean): 'later' | 'limit' | 'failed' {
  if (errorCode(e) === 'VIDEO_LIMIT') return 'limit';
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

import { parseSongLink } from './songs';

export type ClockSample = { t0: number; serverMs: number; t1: number };

export function clockOffset(samples: ClockSample[]): number {
  if (samples.length === 0) return 0;
  const best = samples.reduce((lowest, sample) =>
    sample.t1 - sample.t0 < lowest.t1 - lowest.t0 ? sample : lowest,
  );
  return best.serverMs - (best.t0 + best.t1) / 2;
}

export type Ctl = {
  action: 'start' | 'play' | 'pause' | 'seek' | 'skip' | 'next';
  queueId: string;
  videoId: string;
  positionMs: number;
  playing: boolean;
  at: number;
  sentAt: number;
  by: string;
  sessionId?: string;
  reason?: 'left' | 'buffering' | 'blocked' | 'ended';
};

export function expectedPositionMs(ctl: Ctl, serverNowMs: number): number {
  const position = ctl.playing ? ctl.positionMs + serverNowMs - ctl.at : ctl.positionMs;
  return Math.max(0, position);
}

export function driftAction(actualMs: number, expectedMs: number, thresholdMs = 1500): { seekTo: number } | null {
  return Math.abs(actualMs - expectedMs) > thresholdMs ? { seekTo: Math.max(0, expectedMs) } : null;
}

export type Presence = { userId: string; state: 'here' | 'ready' | 'playing' | 'buffering' | 'away' };

export function newerCtl(a: Ctl | null, b: Ctl): boolean {
  return a === null || b.sentAt > a.sentAt || (b.sentAt === a.sentAt && b.by > a.by);
}

export function bothReady(me: Presence | null, partner: Presence | null): boolean {
  return me?.state === 'ready' && partner?.state === 'ready';
}

export const COUNTDOWN_MS = 3000;

export function youtubeVideoId(text: string): string | null {
  const parsed = parseSongLink(text);
  if (parsed?.provider !== 'youtube') return null;
  try {
    const id = new URL(parsed.url).searchParams.get('v');
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function nextPicker(nextPick: string | null, myId: string): 'me' | 'partner' | 'anyone' {
  if (nextPick === null) return 'anyone';
  return nextPick === myId ? 'me' : 'partner';
}

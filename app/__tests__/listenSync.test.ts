import { bothReady, clockOffset, COUNTDOWN_MS, driftAction, expectedPositionMs, nextPicker, newerCtl, type Ctl, type Presence, youtubeVideoId } from '../src/lib/listenSync';

const ctl: Ctl = {
  action: 'play',
  queueId: 'queue-1',
  videoId: 'dQw4w9WgXcQ',
  positionMs: 2000,
  playing: true,
  at: 10_000,
  sentAt: 9_000,
  by: 'a',
};

describe('listen synchronization helpers', () => {
  it('uses the lowest round-trip clock sample', () => {
    expect(clockOffset([
      { t0: 1000, serverMs: 2000, t1: 1020 },
      { t0: 3000, serverMs: 4010, t1: 3008 },
      { t0: 5000, serverMs: 6010, t1: 5040 },
    ])).toBe(1006);
  });

  it('computes playing and paused positions without returning a negative position', () => {
    expect(expectedPositionMs(ctl, 12_500)).toBe(4500);
    expect(expectedPositionMs({ ...ctl, playing: false }, 12_500)).toBe(2000);
    expect(expectedPositionMs({ ...ctl, positionMs: 100, at: 1000 }, 0)).toBe(0);
  });

  it('seeks only when drift is greater than the threshold', () => {
    expect(driftAction(3500, 2000)).toBeNull();
    expect(driftAction(500, 2000)).toBeNull();
    expect(driftAction(3501, 2000)).toEqual({ seekTo: 2000 });
    expect(driftAction(499, 2000)).toEqual({ seekTo: 2000 });
  });

  it('orders controls by creation time and equal-time ties by sender id', () => {
    expect(newerCtl(null, ctl)).toBe(true);
    expect(newerCtl(ctl, { ...ctl, sentAt: ctl.sentAt + 1 })).toBe(true);
    expect(newerCtl(ctl, { ...ctl, sentAt: ctl.sentAt - 1 })).toBe(false);
    expect(newerCtl(ctl, { ...ctl, at: ctl.at + 5000, sentAt: ctl.sentAt - 1, by: 'z' })).toBe(false);
    expect(newerCtl(ctl, { ...ctl, by: 'b' })).toBe(true);
    expect(newerCtl({ ...ctl, by: 'b' }, ctl)).toBe(false);
    const now = 50_000;
    const start = { ...ctl, action: 'start' as const, at: now + 3000, sentAt: now };
    const pause = { ...ctl, action: 'pause' as const, at: now + 1000, sentAt: now + 1000 };
    expect(newerCtl(start, pause)).toBe(true);
  });

  it('requires both presences to be ready or playing', () => {
    const ready: Presence = { userId: 'a', state: 'ready' };
    const partnerReady: Presence = { userId: 'b', state: 'ready' };
    expect(bothReady(ready, partnerReady)).toBe(true);
    expect(bothReady(ready, { ...partnerReady, state: 'playing' })).toBe(false);
    expect(bothReady(ready, { ...partnerReady, state: 'here' })).toBe(false);
    expect(bothReady(null, partnerReady)).toBe(false);
  });

  it('extracts 11-character ids from supported YouTube link formats', () => {
    const id = 'AbC123_xYz0';
    const urls = [
      `https://youtu.be/${id}?si=share&t=12`,
      `https://www.youtube.com/watch?v=${id}&t=12`,
      `https://music.youtube.com/watch?v=${id}&si=share`,
      `https://www.youtube.com/shorts/${id}?si=share`,
      `https://www.youtube.com/embed/${id}?start=12`,
      `https://www.youtube.com/live/${id}?si=share`,
    ];
    for (const url of urls) expect(youtubeVideoId(url)).toBe(id);
  });

  it('rejects non-YouTube links and ids with the wrong length', () => {
    expect(youtubeVideoId('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')).toBeNull();
    expect(youtubeVideoId('https://example.com/watch?v=AbC123_xYz0')).toBeNull();
    expect(youtubeVideoId('https://youtu.be/AbC123_xYz')).toBeNull();
    expect(youtubeVideoId('https://youtu.be/AbC123_xYz00')).toBeNull();
    expect(youtubeVideoId('not a link')).toBeNull();
  });

  it('returns the next picker and the countdown duration', () => {
    expect(nextPicker(null, 'a')).toBe('anyone');
    expect(nextPicker('a', 'a')).toBe('me');
    expect(nextPicker('b', 'a')).toBe('partner');
    expect(COUNTDOWN_MS).toBe(3000);
  });
});

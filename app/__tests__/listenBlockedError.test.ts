import { blockedErrorDecision, canAcceptRemoteStart, oembedStatusDecision, shouldCancelStartForPartnerNotReady, isStaleNowPlaying, shouldRefetchQueueForControl, type BlockedErrorEntry } from '../src/lib/listenRoomLogic';
import type { Ctl } from '../src/lib/listenSync';

const startCtl = (at: number): Ctl => ({ action: 'start', queueId: 'q1', videoId: 'v1', positionMs: 0, playing: true, at, sentAt: 0, by: 'a' });

describe('QA-P2-108 blockedErrorDecision', () => {
  test('first error on a track retries', () => {
    expect(blockedErrorDecision([], 'A', 1000)).toBe('retry');
  });
  test('second error on the same track marks it blocked', () => {
    expect(blockedErrorDecision([{ trackId: 'A', at: 1000 }], 'A', 3000)).toBe('mark_blocked');
  });
  test('errors on two different tracks within the window mean the player is broken', () => {
    const history: BlockedErrorEntry[] = [{ trackId: 'A', at: 1000 }, { trackId: 'A', at: 2000 }];
    expect(blockedErrorDecision(history, 'B', 6000)).toBe('player_broken');
    expect(blockedErrorDecision([{ trackId: 'A', at: 1000 }], 'B', 5000)).toBe('player_broken');
  });
  test('errors outside the window are forgotten', () => {
    expect(blockedErrorDecision([{ trackId: 'A', at: 0 }], 'B', 60_001)).toBe('retry');
    expect(blockedErrorDecision([{ trackId: 'A', at: 0 }], 'A', 60_001)).toBe('retry');
    expect(blockedErrorDecision([{ trackId: 'A', at: 0 }], 'B', 60_000)).toBe('player_broken');
  });
});

describe('QA-P2-109 helpers', () => {
  test('blocked next/skip controls refetch the queue', () => {
    expect(shouldRefetchQueueForControl('next', 'blocked')).toBe(true);
    expect(shouldRefetchQueueForControl('skip', 'blocked')).toBe(true);
    expect(shouldRefetchQueueForControl('next', undefined)).toBe(false);
    expect(shouldRefetchQueueForControl('pause', 'blocked')).toBe(false);
  });
  test('leftover Now playing from an interrupted start is stale', () => {
    expect(isStaleNowPlaying(true, false, false, null, 1000, 'here')).toBe(true);
    expect(isStaleNowPlaying(true, false, false, startCtl(500), 5000, 'here')).toBe(true);
  });
  test('live countdown, ready tap, shared start or ready partner are not stale', () => {
    expect(isStaleNowPlaying(true, false, false, startCtl(5000), 4000, 'here')).toBe(false);
    expect(isStaleNowPlaying(true, false, true, null, 1000, 'here')).toBe(false);
    expect(isStaleNowPlaying(true, true, false, null, 1000, 'here')).toBe(false);
    expect(isStaleNowPlaying(true, false, false, null, 1000, 'ready')).toBe(false);
    expect(isStaleNowPlaying(false, false, false, null, 1000, 'here')).toBe(false);
  });
});

describe('oEmbed verification and lone countdown', () => {
  test('maps oEmbed status to a decision', () => {
    for (const status of [401, 403, 404]) expect(oembedStatusDecision(status)).toBe('block');
    expect(oembedStatusDecision(200)).toBe('player_failed');
    for (const status of [null, 429, 500, 503]) expect(oembedStatusDecision(status)).toBe('unknown');
  });
  test('a live start is cancelled unless the partner is ready', () => {
    const live = startCtl(5000);
    expect(shouldCancelStartForPartnerNotReady(live, false, 4000, 'here')).toBe(true);
    expect(shouldCancelStartForPartnerNotReady(live, false, 4000, null)).toBe(true);
    expect(shouldCancelStartForPartnerNotReady(live, false, 4000, 'ready')).toBe(false);
    expect(shouldCancelStartForPartnerNotReady(live, true, 4000, 'here')).toBe(false);
    expect(shouldCancelStartForPartnerNotReady(live, false, 9000, 'here')).toBe(false);
  });
  test('a remote start needs a connected, ready phone and a present partner', () => {
    expect(canAcceptRemoteStart(true, true, 'ready')).toBe(true);
    expect(canAcceptRemoteStart(false, true, 'ready')).toBe(false);
    expect(canAcceptRemoteStart(true, false, 'ready')).toBe(false);
    expect(canAcceptRemoteStart(true, true, null)).toBe(false);
    expect(canAcceptRemoteStart(true, true, 'away')).toBe(false);
  });
});

import { ctlBelongsToSession } from '../src/lib/listenRoomLogic';
describe('ctlBelongsToSession', () => {
  it('accepts matching, unstamped or unknown-session controls', () => {
    expect(ctlBelongsToSession('a', 'a')).toBe(true);
    expect(ctlBelongsToSession(undefined, 'a')).toBe(true);
    expect(ctlBelongsToSession('a', null)).toBe(true);
  });
  it('rejects controls from another session', () => {
    expect(ctlBelongsToSession('a', 'b')).toBe(false);
  });
});

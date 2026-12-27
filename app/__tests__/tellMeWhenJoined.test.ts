import {
  tellMeState, foregroundBehavior, tapNeedsCoupleRefetch, decideTapTarget, isTargetAlreadyOnTop,
  listenNotificationMatchesCouple, shouldShowNotificationsPrompt,
} from '../src/lib/notificationsLogic';

describe('tell me when they join: what the waiting page shows', () => {
  test.each([
    [null, null, null],
    ['undetermined', false, 'ask'],
    ['denied', false, 'off'],
    ['granted', null, null],
    ['granted', true, 'on'],
    ['granted', false, 'ask'], // allowed, but the phone could not be registered: keep the button
  ] as const)('%s, registered %s -> %s', (status, registered, view) => expect(tellMeState(status, registered)).toBe(view));
});

describe('the question after pairing', () => {
  const ctx = { status: 'undetermined' as const, alreadyShown: true, paired: true, onToday: true, live: false, busyScreen: false };
  // Android can still report 'undetermined' after one "Don't allow", so the stored answer has to block it.
  test('does not come again after an answer on the waiting page', () => expect(shouldShowNotificationsPrompt(ctx)).toBe(false));
});

describe('partner_joined push', () => {
  const data = { kind: 'partner_joined', couple_id: 'c1' };
  const facts = { now: 0, myId: 'me', proposals: null, letters: null };

  it('opens Today, without stacking it twice', () => {
    expect(decideTapTarget(data, facts)).toEqual({ pathname: '/' });
    expect(isTargetAlreadyOnTop({ pathname: '/' }, '/')).toBe(true);
    expect(isTargetAlreadyOnTop({ pathname: '/' }, '/pair')).toBe(false);
  });
  it('looks the couple up again while the cached one is not active', () => {
    expect(tapNeedsCoupleRefetch(data, 'pending')).toBe(true);
    expect(tapNeedsCoupleRefetch(data, undefined)).toBe(true);
    expect(tapNeedsCoupleRefetch(data, 'active')).toBe(false);
    expect(tapNeedsCoupleRefetch({ kind: 'tap' }, 'pending')).toBe(false);
  });
  it('is ignored for another couple', () => {
    expect(listenNotificationMatchesCouple(data, 'c1')).toBe(true);
    expect(listenNotificationMatchesCouple(data, 'c2')).toBe(false);
  });
  it('shows nothing while the app is open; other pushes show as before', () => {
    expect(foregroundBehavior(data)).toEqual({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false });
    expect(foregroundBehavior({ kind: 'tap' })).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true });
    expect(foregroundBehavior(undefined).shouldShowBanner).toBe(true);
  });
});

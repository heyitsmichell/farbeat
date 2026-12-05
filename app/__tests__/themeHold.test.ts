import { getHeldTheme, holdTheme, releaseTheme } from '../src/theme/themeHold';

describe('theme hold on the code screen (R15-56)', () => {
  afterEach(() => { releaseTheme(); jest.useRealTimers(); });
  it('holds a mode until released', () => {
    holdTheme('light');
    expect(getHeldTheme()).toBe('light');
    releaseTheme();
    expect(getHeldTheme()).toBeNull();
  });
  it('releases by itself after a safety timeout', () => {
    jest.useFakeTimers();
    holdTheme('light');
    jest.advanceTimersByTime(14_000);
    expect(getHeldTheme()).toBe('light');
    jest.advanceTimersByTime(2_000);
    expect(getHeldTheme()).toBeNull();
  });
  it('release without a hold is a no-op', () => {
    releaseTheme();
    expect(getHeldTheme()).toBeNull();
  });
});

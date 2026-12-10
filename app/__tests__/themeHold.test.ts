import { getHeldTheme, holdTheme, pickOverride, releaseTheme } from '../src/theme/themeHold';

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

describe('frozen screen look (R15-56 on iOS)', () => {
  it('a frozen screen keeps its look after the global hold is released', () => {
    expect(pickOverride(undefined, 'light', null)).toBe('light');
  });
  it('an explicit mode wins, then the frozen screen, then the hold', () => {
    expect(pickOverride('oled', 'light', 'dark')).toBe('oled');
    expect(pickOverride(undefined, 'light', 'dark')).toBe('light');
    expect(pickOverride(undefined, null, 'dark')).toBe('dark');
    expect(pickOverride(undefined, null, null)).toBeUndefined();
  });
});

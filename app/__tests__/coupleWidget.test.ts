const mockCreateWidget = jest.fn();
jest.mock('expo-widgets', () => ({ createWidget: (...a: unknown[]) => mockCreateWidget(...a) }));
jest.mock('../src/widgets/CoupleWidgetLayout', () => ({ CoupleWidgetLayout: 'layout' }));

describe('stripNulls', () => {
  it('removes null and undefined but keeps 0, false and empty string', () => {
    const { stripNulls } = require('../src/widgets/CoupleWidget');
    expect(stripNulls({ a: null, b: undefined, c: 0, d: false, e: '', f: 'x' })).toEqual({ c: 0, d: false, e: '', f: 'x' });
  });
});

describe('getCoupleWidget', () => {
  beforeEach(() => { jest.resetModules(); mockCreateWidget.mockReset(); });

  it('returns null without throwing when mockCreateWidget throws, and caches', () => {
    mockCreateWidget.mockImplementation(() => { throw new Error('boom'); });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { getCoupleWidget, refreshCoupleWidget } = require('../src/widgets/CoupleWidget');
    expect(getCoupleWidget()).toBeNull();
    expect(getCoupleWidget()).toBeNull();
    expect(mockCreateWidget).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(() => refreshCoupleWidget({ props: {}, partnerTz: 'UTC', nextVisitAt: null })).not.toThrow();
    warn.mockRestore();
  });

  it('creates once with null-free initial props', () => {
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    const { getCoupleWidget } = require('../src/widgets/CoupleWidget');
    expect(getCoupleWidget()).toBe(w);
    expect(getCoupleWidget()).toBe(w);
    expect(mockCreateWidget).toHaveBeenCalledTimes(1);
    const initial = mockCreateWidget.mock.calls[0][2];
    expect(Object.values(initial).some((v) => v === null || v === undefined)).toBe(false);
  });
});

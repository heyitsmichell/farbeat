import { goBack } from '../src/lib/goBack';

const mockRouter = { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ get router() { return mockRouter; } }));
const { addNewestLink } = require('../plugins/withNewestLink');

beforeEach(() => jest.clearAllMocks());

describe('goBack', () => {
  it('goes back when there is a page behind', () => {
    mockRouter.canGoBack.mockReturnValue(true);
    goBack();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
  it('goes to Today when a link opened the page', () => {
    mockRouter.canGoBack.mockReturnValue(false);
    goBack();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('newest link plugin', () => {
  const src = 'class MainActivity : ReactActivity() {\n  fun a() {}\n}\n';
  it('keeps the intent before React Native sees it, once', () => {
    const out = addNewestLink(src);
    expect(out.indexOf('setIntent(intent)')).toBeLessThan(out.indexOf('super.onNewIntent(intent)'));
    expect(out.trimEnd().endsWith('}')).toBe(true);
    expect(addNewestLink(out)).toBe(out);
  });
});

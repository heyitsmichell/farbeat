jest.mock('react-native', () => ({ Platform: { select: (o: any) => o.android } }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
const mockPurchases = { configure: jest.fn(), isAnonymous: jest.fn(), logOut: jest.fn() };
jest.mock('react-native-purchases', () => ({ __esModule: true, default: mockPurchases }));
jest.mock('expo-updates', () => ({ channel: null }));

import { normalizeOtpInput } from '../src/lib/otpFlow';

describe('normalizeOtpInput', () => {
  it.each([['123 456', '123456'], ['12-34-56', '123456'], ['Your code is 482193.', '482193'], ['12', '12'], ['1234567', '123456']])('%s', (i, o) => {
    expect(normalizeOtpInput(i)).toBe(o);
  });
});

describe('logOutPurchaser', () => {
  beforeEach(() => { jest.resetModules(); jest.clearAllMocks(); (global as any).__DEV__ = true; process.env.EXPO_PUBLIC_RC_ANDROID_KEY = 'goog_x'; });
  const load = () => require('../src/lib/purchases');
  it('skips when not configured', async () => {
    await load().logOutPurchaser();
    expect(mockPurchases.isAnonymous).not.toHaveBeenCalled();
  });
  it('skips logOut when anonymous', async () => {
    const m = load(); m.configurePurchases(); mockPurchases.isAnonymous.mockResolvedValue(true);
    await m.logOutPurchaser();
    expect(mockPurchases.logOut).not.toHaveBeenCalled();
  });
  it('logs out when identified, swallows errors', async () => {
    const m = load(); m.configurePurchases(); mockPurchases.isAnonymous.mockResolvedValue(false); mockPurchases.logOut.mockRejectedValue(new Error('x'));
    await expect(m.logOutPurchaser()).resolves.toBeUndefined();
    expect(mockPurchases.logOut).toHaveBeenCalled();
  });
});

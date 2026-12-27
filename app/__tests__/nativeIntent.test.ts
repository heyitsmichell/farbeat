import { Linking, Platform } from 'react-native';
import { redirectSystemPath } from '../app/+native-intent';
import { __resetQueue, releaseHeld, setLinkOpener } from '../src/lib/lockGateQueue';

jest.mock('expo-linking', () => ({ createURL: () => 'farbeat:///' }));
jest.mock('../src/lib/appLock', () => ({ isLockedNow: () => mockLocked }));
let mockLocked = false;

const os = Platform.OS;
beforeAll(() => { Platform.OS = 'android'; });
afterAll(() => { Platform.OS = os; });
afterEach(() => { jest.restoreAllMocks(); mockLocked = false; __resetQueue(); });

it('picks up a link the router gave up waiting for', async () => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('farbeat://video');
  await expect(redirectSystemPath({ path: 'farbeat:///', initial: true })).resolves.toBe('farbeat://video');
});

it('opens Today when there was no link, and leaves other links alone', async () => {
  const ask = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  await expect(redirectSystemPath({ path: 'farbeat:///', initial: true })).resolves.toBe('farbeat:///');
  ask.mockClear();
  await expect(redirectSystemPath({ path: 'farbeat://memories', initial: true })).resolves.toBe('farbeat://memories');
  expect(ask).not.toHaveBeenCalled();
});

it('does not wait for ever', async () => {
  jest.useFakeTimers();
  jest.spyOn(Linking, 'getInitialURL').mockReturnValue(new Promise(() => {}));
  const out = redirectSystemPath({ path: 'farbeat:///', initial: true });
  jest.advanceTimersByTime(3000);
  await expect(out).resolves.toBe('farbeat:///');
  jest.useRealTimers();
});

describe('locked (R2-C-01)', () => {
  const opened = () => { const open = jest.fn(); setLinkOpener(open); releaseHeld(); return open.mock.calls; };

  it('a running app stays where it is and keeps the link', async () => {
    mockLocked = true;
    await expect(redirectSystemPath({ path: 'farbeat://vibe', initial: false })).resolves.toBe('');
    expect(opened()).toEqual([['/vibe']]);
  });

  it('a start shows the root page and keeps the link, also one the router gave up on', async () => {
    mockLocked = true;
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('farbeat://letters');
    await expect(redirectSystemPath({ path: 'farbeat:///', initial: true })).resolves.toBe('farbeat:///');
    expect(opened()).toEqual([['/letters']]);
  });

  it('a plain start holds nothing', async () => {
    mockLocked = true;
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
    await expect(redirectSystemPath({ path: 'farbeat:///', initial: true })).resolves.toBe('farbeat:///');
    expect(opened()).toEqual([]);
  });
});

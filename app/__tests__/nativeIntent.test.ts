import { Linking, Platform } from 'react-native';
import { redirectSystemPath } from '../app/+native-intent';

jest.mock('expo-linking', () => ({ createURL: () => 'farbeat:///' }));

const os = Platform.OS;
beforeAll(() => { Platform.OS = 'android'; });
afterAll(() => { Platform.OS = os; });
afterEach(() => { jest.restoreAllMocks(); });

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

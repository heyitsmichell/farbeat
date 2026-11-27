import { formatCountdown } from '../src/lib/countdown';

test('formats seconds as m:ss', () => {
  expect(formatCountdown(60)).toBe('1:00');
  expect(formatCountdown(59)).toBe('0:59');
  expect(formatCountdown(5)).toBe('0:05');
  expect(formatCountdown(0)).toBe('0:00');
  expect(formatCountdown(-3)).toBe('0:00');
});

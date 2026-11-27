import { uuidv7, uuidv7Timestamp, __resetUuidv7ForTests } from '../src/sync/uuidv7';

beforeEach(() => __resetUuidv7ForTests());

test('format: version 7, variant 10', () => {
  const id = uuidv7();
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('embeds timestamp', () => {
  expect(uuidv7Timestamp(uuidv7(1_700_000_000_123))).toBe(1_700_000_000_123);
});
test('lexicographic order follows generation order, even within the same ms', () => {
  const ids = [uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_001), uuidv7(5_000_000_100_000)];
  expect([...ids].sort()).toEqual(ids);
  expect(new Set(ids).size).toBe(ids.length);
});
test('clock going backwards keeps monotonic order', () => {
  const a = uuidv7(6_000_000_000_000); const b = uuidv7(5_999_999_999_000);
  expect(b > a).toBe(true);
});

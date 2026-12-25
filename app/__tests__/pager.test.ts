import { pageAt } from '../src/lib/pager';

test('the page comes from the offset only when the event has the current width', () => {
  expect(pageAt(764, 382, 382)).toBe(2);
  expect(pageAt(382, 902, 382)).toBeNull();
  expect(pageAt(382, 382, 902)).toBeNull();
  expect(pageAt(0, 0, 0)).toBeNull();
});

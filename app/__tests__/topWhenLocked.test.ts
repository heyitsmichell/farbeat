import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { useTopWhenLocked } from '../src/lib/useTopWhenLocked';

test('a scroller goes to the top when it is turned off, and is left alone while it scrolls', () => {
  const scroller = { current: { scrollTo: jest.fn() } };
  const Page = ({ locked }: { locked: boolean }) => { useTopWhenLocked(locked, scroller); return null; };
  let r!: ReturnType<typeof create>;
  act(() => { r = create(createElement(Page, { locked: false })); });
  expect(scroller.current.scrollTo).not.toHaveBeenCalled();
  act(() => { r.update(createElement(Page, { locked: true })); });
  expect(scroller.current.scrollTo.mock.calls).toEqual([[{ y: 0, animated: false }]]);
});

/** R2-C-01: links and taps wait for the lock. Only the last one opens. */
import { __resetQueue, holdLink, holdUntilUnlock, hrefFromUrl, releaseHeld, setLinkOpener } from '../src/lib/lockGateQueue';

beforeEach(() => __resetQueue());

it('holds nothing when there is no lock', () => {
  const open = jest.fn();
  setLinkOpener(open);
  expect(holdLink('farbeat://vibe', false)).toBe(false);
  releaseHeld();
  expect(open).not.toHaveBeenCalled();
});

it('holds, and opens only the last one, once', () => {
  const open = jest.fn();
  setLinkOpener(open);
  expect(holdLink('farbeat://vibe', true)).toBe(true);
  holdLink('farbeat://memories/7?x=1', true);
  expect(open).not.toHaveBeenCalled();
  releaseHeld();
  releaseHeld();
  expect(open.mock.calls).toEqual([['/memories/7?x=1']]);
});

it('a newer one drops the older, link or tap', () => {
  const open = jest.fn(); const dropped = jest.fn(); const tap = jest.fn();
  setLinkOpener(open);
  holdUntilUnlock(tap, dropped);
  holdLink('farbeat://letters', true);
  expect(dropped).toHaveBeenCalledTimes(1);
  holdUntilUnlock(tap);
  releaseHeld();
  expect(tap).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
});

it('keeps a released link until the root layout can open it', () => {
  holdLink('farbeat://settings', true);
  releaseHeld();
  const open = jest.fn();
  setLinkOpener(open);
  expect(open).toHaveBeenCalledWith('/settings');
});

it.each([
  ['farbeat://vibe', '/vibe'],
  ['farbeat:///letters', '/letters'],
  ['farbeat://i/ABC123', '/i/ABC123'],
])('turns %s into %s', (url, href) => expect(hrefFromUrl(url)).toBe(href));

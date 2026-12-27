/** R2-C-12: the player hands only https addresses to the phone. */
import { createElement, createRef } from 'react';
import { Linking, Platform } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { YouTubeRoomPlayer } from '../src/components/listen/YouTubeRoomPlayer';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));

it('opens https outside, and nothing else', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(createElement(YouTubeRoomPlayer, { ref: createRef(), onEvent: jest.fn() } as never)); });
  const web = tree.root.findAll((n) => (n.type as unknown) === 'WebView')[0];
  if (!web) throw new Error('player did not draw its WebView');
  const load = web.props.onShouldStartLoadWithRequest as (r: { url: string; isTopFrame: boolean }) => boolean;
  for (const url of ['intent://x#Intent;end', 'tel:123', 'market://details?id=x', 'farbeat://settings', 'http://example.com']) {
    expect(load({ url, isTopFrame: true })).toBe(false);
  }
  expect(open).not.toHaveBeenCalled();
  load({ url: 'https://example.com/', isTopFrame: true });
  expect(open.mock.calls).toEqual([['https://example.com/']]);
  await act(async () => { tree.unmount(); });
  Platform.OS = os;
});

jest.mock('expo-router', () => ({ useRoute: () => ({ key: 'video-1' }) }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
import { createElement, Fragment } from 'react';
import { Platform } from 'react-native';
import { act, create } from 'react-test-renderer';
import { AppStatusBar, useStatusBarOptions } from '../src/components/AppStatusBar';

let options!: ReturnType<typeof useStatusBarOptions>;
function Root({ dark }: { dark: boolean }) {
  options = useStatusBarOptions('dark');
  return dark ? createElement(AppStatusBar, { style: 'light' }) : null;
}
const app = (dark: boolean) => createElement(Fragment, null, createElement(Root, { dark }));
const os = Platform.OS;
afterAll(() => { Platform.OS = os; });

test('on iOS a dark page gets light text on its own screen only, and gives it back', () => {
  Platform.OS = 'ios';
  let r!: ReturnType<typeof create>;
  act(() => { r = create(app(false)); });
  expect(options('video-1')).toEqual({ statusBarStyle: 'dark' });
  act(() => { r.update(app(true)); });
  expect(options('video-1')).toEqual({ statusBarStyle: 'light' });
  expect(options('today')).toEqual({ statusBarStyle: 'dark' });
  act(() => { r.update(app(false)); });
  expect(options('video-1')).toEqual({ statusBarStyle: 'dark' });
  act(() => { r.unmount(); });
});

test('on Android the screens are given no status bar option', () => {
  Platform.OS = 'android';
  let r!: ReturnType<typeof create>;
  act(() => { r = create(app(true)); });
  expect(options('video-1')).toEqual({});
  act(() => { r.unmount(); });
});

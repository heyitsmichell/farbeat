import { skyStatusBarStyle } from '../src/lib/skyStatusBar';

const dark = ['dusk', 'midnight', 'oled'];

describe('skyStatusBarStyle (R18-10)', () => {
  it('asks for light icons over a night sky in the light app theme', () => {
    expect(skyStatusBarStyle(true, 'light', true)).toBe('light');
  });
  it('asks for dark icons over a day sky in the dark app themes', () => {
    for (const mode of dark) expect(skyStatusBarStyle(false, mode, true)).toBe('dark');
  });
  it('leaves the app style alone when it already suits the sky', () => {
    expect(skyStatusBarStyle(false, 'light', true)).toBeNull();
    for (const mode of dark) expect(skyStatusBarStyle(true, mode, true)).toBeNull();
  });
  it('gives the style back when Today is not the focused screen', () => {
    expect(skyStatusBarStyle(true, 'light', false)).toBeNull();
    expect(skyStatusBarStyle(false, 'dusk', false)).toBeNull();
  });
});

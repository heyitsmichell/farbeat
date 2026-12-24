import { skyStatusBarStyle } from '../src/lib/skyStatusBar';

describe('skyStatusBarStyle (R18-10)', () => {
  it('asks for light icons over a dark sky in the light app theme', () => {
    expect(skyStatusBarStyle(true, 'light', true)).toBe('light');
  });
  it('leaves the app style alone for a light sky', () => {
    expect(skyStatusBarStyle(false, 'light', true)).toBeNull();
  });
  it('leaves the app style alone in the dark app themes', () => {
    for (const mode of ['dusk', 'midnight', 'oled']) expect(skyStatusBarStyle(true, mode, true)).toBeNull();
  });
  it('gives the style back when Today is not the focused screen', () => {
    expect(skyStatusBarStyle(true, 'light', false)).toBeNull();
  });
});

import { CONTENT_MAX, EXPANDED_MIN, MEDIUM_MIN, windowClass } from '../src/lib/windowClass';

// R15-14: breakpoints from Figma "12 · Responsive" (600 and 840 dp).
describe('windowClass', () => {
  it('phones and fold cover screens are compact', () => {
    for (const w of [320, 360, 393, 440, 599]) expect(windowClass(w)).toBe('compact');
  });
  it('600 to 839 is medium (iPhone Duo inner ~669 pt, split windows)', () => {
    for (const w of [MEDIUM_MIN, 669, 839]) expect(windowClass(w)).toBe('medium');
  });
  it('840 and wider is expanded (book foldables open, tablets)', () => {
    for (const w of [EXPANDED_MIN, 1024, 1280]) expect(windowClass(w)).toBe('expanded');
  });
  it('the single column is no wider than the medium breakpoint', () => {
    expect(CONTENT_MAX).toBeLessThanOrEqual(MEDIUM_MIN);
  });
});

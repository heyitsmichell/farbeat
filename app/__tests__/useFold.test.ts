import { deriveFold } from '../src/lib/useFold';

const bounds = { x: 400, y: 0, width: 20, height: 800 };

describe('useFold', () => {
  it('without the native module there is no fold', () => {
    jest.isolateModules(() => {
      const mod = require('../modules/fold-state');
      expect(mod.getFoldState()).toBeNull();
      expect(mod.isFoldStateAvailable()).toBe(false);
      expect(() => mod.subscribeFoldState(() => {})()).not.toThrow();
    });
    expect(deriveFold(null)).toEqual({ state: null, tabletop: false, book: false, hingeX: null });
  });
  it('a flat separating vertical hinge gives hingeX and book', () => {
    const f = deriveFold({ posture: 'flat', orientation: 'vertical', separating: true, occludes: false, bounds });
    expect(f.hingeX).toBe(410);
    expect(f.book).toBe(true);
    expect(f.tabletop).toBe(false);
  });
  it('half-opened horizontal is tabletop', () => {
    const f = deriveFold({ posture: 'half-opened', orientation: 'horizontal', separating: true, occludes: false, bounds: { x: 0, y: 400, width: 1000, height: 0 } });
    expect(f.tabletop).toBe(true);
    expect(f.hingeX).toBeNull();
    expect(f.book).toBe(false);
  });
  it('posture null means no fold', () => {
    expect(deriveFold({ posture: null, orientation: null, separating: false, occludes: false, bounds: null }).state).toBeNull();
  });
});

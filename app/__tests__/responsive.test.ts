import { CONTENT_MAX, EXPANDED_MIN, MEDIUM_MIN, windowClass } from '../src/lib/windowClass';
import { chunk, leftPaneWidth } from '../src/lib/twoPane';
import { deriveFold } from '../src/lib/useFold';

// From windowClass.test.ts (merged 2026-12-04)
describe('windowClass', () => {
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
});

// From twoPane.test.ts (merged 2026-12-04)
describe('twoPane', () => {
  describe('leftPaneWidth', () => {
    it('centres the gutter on splitX', () => {
      expect(leftPaneWidth(420, 24, 80)).toBe(328); // 420 - 12 - 80
    });
    it('is null until measured', () => expect(leftPaneWidth(420, 24, null)).toBeNull());
    it('falls back below 280', () => expect(leftPaneWidth(300, 24, 80)).toBeNull());
  });

  describe('chunk', () => {
    it('groups into rows', () => expect(chunk([1, 2, 3, 4, 5], 3)).toEqual([[1, 2, 3], [4, 5]]));
    it('handles empty', () => expect(chunk([], 3)).toEqual([]));
  });
});

// From useFold.test.ts (merged 2026-12-04)
describe('useFold', () => {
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
});

describe('sky card compact stars (R15-33)', () => {
  const { compactStars } = require('../src/lib/delight/skyStars');
  // Same projection as the component: scene covers the card, anchored bottom-right.
  const spot = (w: number, h: number, [x, y]: number[]) => { const s = Math.max(w / 384, h / 272); return [w - 384 * s + x * s, h - 272 * s + y * s]; };
  it('keeps no star inside the text column of a 1:1 foldable pane card', () => {
    const w = 287, h = 295, tw = 16 + 190, th = 14 + 120;
    const kept = compactStars(w, h, tw, th);
    expect(kept.length).toBeGreaterThan(0);
    for (const st of kept) { const [sx, sy] = spot(w, h, st); expect(sx >= tw + 8 || sy >= th + 8).toBe(true); }
  });
  it('draws nothing before the card is measured', () => { expect(compactStars(0, 0, 0, 0)).toEqual([]); });
});

describe('sky card compact sun/moon (R15-44)', () => {
  const { compactSun } = require('../src/lib/delight/skyStars');
  // Apply the group transform, then the scene projection (cover, anchored bottom-right), to a viewBox point.
  const onScreen = (w: number, h: number, tf: string, [x, y]: number[]) => {
    const n = tf.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number); // tx ty k cx cy
    const [tx, ty, k, , cy] = [n[0], n[1], n[2], -n[3], -n[4]];
    const gx = tx + k * (x - 300), gy = ty + k * (y - cy);
    const s = Math.max(w / 384, h / 272);
    return [w - 384 * s + gx * s, h - 272 * s + gy * s];
  };
  const moonLeft = [272, 62];
  it('stays clear of the time when "here now" makes the card taller', () => {
    const w = 287, textRight = 16 + 156; // "10:55 pm" at 34 sp
    for (const h of [250, 295, 340]) {
      const tf = compactSun(w, h, textRight, 62)!;
      expect(tf).not.toBeNull();
      expect(onScreen(w, h, tf, moonLeft)[0]).toBeGreaterThanOrEqual(textRight + 8 - 0.5);
    }
  });
  it('keeps the same spot and size whatever the card height', () => {
    const a = onScreen(287, 250, compactSun(287, 250, 172, 62)!, [300, 62]);
    const b = onScreen(287, 340, compactSun(287, 340, 172, 62)!, [300, 62]);
    expect(b[0]).toBeCloseTo(a[0], 5); expect(b[1]).toBeCloseTo(a[1], 5);
  });
  it('hides the sun/moon when the card is too narrow, and before it is measured', () => {
    expect(compactSun(200, 300, 16 + 156, 62)).toBeNull();
    expect(compactSun(0, 0, 0, 62)).toBeNull();
  });
});

describe('keyboard avoid offset (R15-37)', () => {
  const { parentWindowOffset } = require('../src/components/KeyboardAvoid');
  it('is the window y of the parent top: window y minus layout y', () => {
    expect(parentWindowOffset(40.2, 0)).toBe(40);
    expect(parentWindowOffset(140, 100)).toBe(40);
  });
  it('never goes negative', () => expect(parentWindowOffset(0, 12)).toBe(0));
  it('every screen uses KeyboardAvoid, not the raw KeyboardAvoidingView', () => {
    const fs = require('fs'); const path = require('path');
    const hits: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e: any) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name) && !p.endsWith('KeyboardAvoid.tsx') && fs.readFileSync(p, 'utf8').includes('<KeyboardAvoidingView')) hits.push(p);
    });
    walk(path.join(__dirname, '..', 'app')); walk(path.join(__dirname, '..', 'src'));
    expect(hits).toEqual([]);
  });
});

describe('offline paused queries (R15-40)', () => {
  const { offlineNoData } = require('../src/lib/queryState');
  it('true only when paused with no data yet', () => {
    expect(offlineNoData({ data: undefined, fetchStatus: 'paused' })).toBe(true);
    expect(offlineNoData({ data: [], fetchStatus: 'paused' })).toBe(false);
    expect(offlineNoData({ data: undefined, fetchStatus: 'fetching' })).toBe(false);
    expect(offlineNoData({ data: undefined, fetchStatus: 'idle' })).toBe(false);
    expect(offlineNoData(null)).toBe(false);
  });
});

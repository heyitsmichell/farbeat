import { videoLayout } from '../src/lib/videoLogic';

const flat = { tabletop: false, book: false, hingeX: null, bounds: null };
const at = (width: number, cls: 'compact' | 'medium' | 'expanded', fontScale = 1, fold: Parameters<typeof videoLayout>[0]['fold'] = flat) =>
  videoLayout({ width, cls, fontScale, fold });

test('phones, cover screens and a flat medium window keep one column', () => {
  expect(at(390, 'compact')).toEqual({ kind: 'column' });
  expect(at(700, 'medium')).toEqual({ kind: 'column' });
});

test('unfolded: picture left and words right of the middle', () => {
  expect(at(1024, 'expanded')).toEqual({ kind: 'side', left: 464, gap: 48, right: 464 });
});

test('book posture splits on the hinge and the gap is at least as wide as it', () => {
  const fold = { tabletop: false, book: true, hingeX: 350, bounds: { y: 0, width: 60, height: 800 } };
  expect(at(700, 'medium', 1, fold)).toEqual({ kind: 'side', left: 296, gap: 60, right: 296 });
});

test('large text: one column only when the words would not fit beside the picture', () => {
  expect(at(1024, 'expanded', 2).kind).toBe('side');
  expect(at(840, 'expanded', 1.35).kind).toBe('side');
  const fold = { tabletop: false, book: true, hingeX: 350, bounds: { y: 0, width: 0, height: 800 } };
  expect(at(700, 'medium', 1.35, fold).kind).toBe('column');
  expect(at(700, 'medium', 1.34, fold).kind).toBe('side');
});

test('half-folded on a table: picture above the hinge and an empty band of at least 24', () => {
  const fold = { tabletop: true, book: false, hingeX: null, bounds: { y: 372, width: 1024, height: 0 } };
  expect(at(1024, 'expanded', 2, fold)).toEqual({ kind: 'table', top: 372, band: 24 });
  expect(at(1024, 'expanded', 1, { ...fold, bounds: { y: 372, width: 1024, height: 40 } })).toEqual({ kind: 'table', top: 372, band: 40 });
});

test('side insets come off the width, and the split stays on the hinge', () => {
  const none = { left: 0, right: 0 };
  expect(videoLayout({ width: 1024, cls: 'expanded', fontScale: 1, insets: none, fold: flat })).toEqual(at(1024, 'expanded'));
  expect(videoLayout({ width: 951, cls: 'expanded', fontScale: 1, insets: { left: 0, right: 63 }, fold: flat })).toEqual({ kind: 'side', left: 396, gap: 48, right: 396 });
  const fold = { tabletop: false, book: true, hingeX: 350, bounds: { y: 0, width: 0, height: 800 } };
  const l = videoLayout({ width: 700, cls: 'medium', fontScale: 1, insets: { left: 40, right: 20 }, fold });
  expect(l).toEqual({ kind: 'side', left: 262, gap: 48, right: 282 });
});

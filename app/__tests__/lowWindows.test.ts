import { fitMapHeight, MAP_MIN } from '../src/lib/mapFit';
import { ringInBackdrop } from '../src/lib/sleepTogether';

test('the map gives up only what the things under it need (QA-P2-260)', () => {
  expect(fitMapHeight(426, 568, 132)).toBe(412); // iPhone 15
  expect(fitMapHeight(426, 700, 132)).toBe(426); // room enough: as it was
  expect(fitMapHeight(339, 394, 170)).toBe(MAP_MIN); // too low: the page scrolls
  expect(fitMapHeight(220, 300, 200)).toBe(220);
  expect(fitMapHeight(426, 0, 132)).toBe(426); // not measured yet
});

test('only a tall phone keeps the ring in the backdrop (QA-P2-252)', () => {
  expect(ringInBackdrop(393, 852)).toBe(true);
  expect(ringInBackdrop(412, 915)).toBe(true);
  expect(ringInBackdrop(375, 812)).toBe(true);
  expect(ringInBackdrop(466, 678)).toBe(false); // folded iPhone Duo
  expect(ringInBackdrop(951, 669)).toBe(false); // open iPhone Duo
  expect(ringInBackdrop(432, 768)).toBe(false); // foldable cover
  expect(ringInBackdrop(864, 864)).toBe(false);
});

// Ending the Live Activity forgets it was started, so a later visit at the same time starts again.
import { endVisitActivity, syncVisitActivity } from '../src/widgets/VisitLiveActivity';

const mockStart = jest.fn();
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));
jest.mock('expo-widgets', () => ({ createLiveActivity: () => ({ start: () => mockStart(), getInstances: () => [] }), addPushToStartTokenListener: () => {} }));

it('starts again for the same visit time after an end from outside', async () => {
  const now = new Date();
  const visit = new Date(now.getTime() + 3_600_000);
  const props = {} as Parameters<typeof syncVisitActivity>[2];
  expect(await syncVisitActivity(now, visit, props)).toBe('start');
  expect(await syncVisitActivity(now, visit, props)).toBe('none'); // dismissed by hand: left alone
  await endVisitActivity();
  expect(await syncVisitActivity(now, visit, props)).toBe('start');
  expect(mockStart).toHaveBeenCalledTimes(2);
});

import { dayPartLabel } from '../src/lib/time';
import { shouldRefreshWidgets, kindFromTaskData } from '../src/lib/widgetBackground';

jest.mock('expo-notifications', () => ({}));
jest.mock('../modules/couple-widget-actions', () => ({ setDoodleWidget: jest.fn() }));
jest.mock('../src/lib/togetherApi', () => ({ latestDoodleForMe: jest.fn() }));

describe('widget freshness', () => {
  it('labels day parts in the partner zone', () => {
    const t = new Date('2026-11-27T11:46:00Z');
    expect(dayPartLabel(t, 'UTC')).toBe('morning');
    expect(dayPartLabel(t, 'Asia/Tokyo')).toBe('evening');
  });
  it('filters kinds', () => {
    expect(shouldRefreshWidgets('doodle')).toBe(true);
    expect(shouldRefreshWidgets('letter')).toBe(false);
  });
  it('extracts kind from payloads', () => {
    expect(kindFromTaskData({ notification: { data: { kind: 'doodle' } } })).toBe('doodle');
    expect(kindFromTaskData({ data: { body: '{"kind":"vibe"}' } })).toBe('vibe');
  });
});

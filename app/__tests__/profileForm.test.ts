// QA-P2-308: saving in Settings > You must not replace the saved time zone with the phone's.
import { createElement } from 'react';
import { TextInput } from 'react-native';
import { ProfileForm } from '../src/components/ProfileForm';
import { Button } from '../src/ui';

const mockUpdate = jest.fn(async (_fields: Record<string, unknown>) => {});
let mockProfile: Record<string, unknown> = {};
jest.mock('../src/lib/phase2Hooks', () => ({ useMyProfile: () => ({ data: mockProfile }), useUpdateMyProfile: () => mockUpdate }));
jest.mock('../src/lib/profile', () => ({ deviceTimezone: () => 'Asia/Singapore' }));
jest.mock('../src/lib/clockFormat', () => ({ useUses24h: () => true, formatClockMinutes: (m: number) => String(m) }));
jest.mock('../src/lib/errors', () => ({ friendlyError: String }));
jest.mock('../src/components/TimePickerSheet', () => ({ TimePickerSheet: () => null }));
jest.mock('../src/components/CityRow', () => ({ CityRow: () => null }));
jest.mock('../src/ui', () => ({ Body: () => null, Button: () => null, Caption: () => null, Chip: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));

const { act, create } = require('react-test-renderer');

async function saveNewName(keepTimezone: boolean, timezone: string | null) {
  mockProfile = { display_name: 'Sam', timezone };
  mockUpdate.mockClear();
  let tree: any;
  act(() => { tree = create(createElement(ProfileForm, { submitLabel: 'Save', keepTimezone })); });
  act(() => { tree.root.findByType(TextInput).props.onChangeText('Alex'); });
  await act(async () => { await tree.root.findByType(Button).props.onPress(); });
  act(() => { tree.unmount(); });
  return mockUpdate.mock.calls[0][0];
}

it('keepTimezone leaves a saved time zone alone', async () => {
  const sent = await saveNewName(true, 'America/Toronto');
  expect(sent.display_name).toBe('Alex');
  expect(sent).not.toHaveProperty('timezone');
});
it('keepTimezone fills in the phone time zone when none is saved', async () => {
  expect((await saveNewName(true, null)).timezone).toBe('Asia/Singapore');
});
it('without keepTimezone the phone time zone is sent', async () => {
  expect((await saveNewName(false, 'America/Toronto')).timezone).toBe('Asia/Singapore');
});

const mockNotifGet = jest.fn();
const mockNotifReq = jest.fn();
const mockMicGet = jest.fn();
const mockMicReq = jest.fn();
jest.mock('react-native', () => ({ Linking: { openSettings: jest.fn() }, Platform: { OS: 'ios' } }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: (...a: unknown[]) => mockNotifGet(...a), requestPermissionsAsync: (...a: unknown[]) => mockNotifReq(...a) }));
jest.mock('expo-audio', () => ({ getRecordingPermissionsAsync: (...a: unknown[]) => mockMicGet(...a), requestRecordingPermissionsAsync: (...a: unknown[]) => mockMicReq(...a) }));

import { getPermission, requestPermission, voiceGate, mapState } from '../src/lib/permissions';

describe('permissions', () => {
  it('maps statuses', () => {
    expect(mapState({ granted: true, status: 'granted' })).toBe('granted');
    expect(mapState({ status: 'denied', canAskAgain: true })).toBe('denied');
    expect(mapState({ status: 'denied', canAskAgain: false })).toBe('blocked');
    expect(mapState({ status: 'undetermined', canAskAgain: true })).toBe('undetermined');
  });
  it('reads each kind from its module', async () => {
    mockNotifGet.mockResolvedValue({ status: 'denied', canAskAgain: false });
    mockMicGet.mockResolvedValue({ status: 'granted', granted: true });
    expect(await getPermission('notifications')).toBe('blocked');
    expect(await getPermission('microphone')).toBe('granted');
  });
  it('requests and survives errors', async () => {
    mockMicReq.mockResolvedValue({ status: 'denied', canAskAgain: true });
    expect(await requestPermission('microphone')).toBe('denied');
    mockNotifReq.mockRejectedValue(new Error('x'));
    mockNotifGet.mockResolvedValue({ status: 'undetermined' });
    expect(await requestPermission('notifications')).toBe('undetermined');
  });
  it('voice gate', () => {
    expect(voiceGate('granted')).toBe('record');
    expect(voiceGate('undetermined')).toBe('pre-ask');
    expect(voiceGate('denied')).toBe('pre-ask'); // can still ask again
    expect(voiceGate('blocked')).toBe('denied');
  });
});

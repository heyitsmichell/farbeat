// Apple's on-device check for nudity (iOS 17+). 'off' on Android, in tests, in builds without the entitlement and for anyone who
// has not turned on Sensitive Content Warning or Communication Safety. Results must never be logged, stored or sent.
import { requireOptionalNativeModule } from 'expo-modules-core';

export type Policy = 'off' | 'simple' | 'descriptive';
type Native = { policy(): Policy; checkImage(uri: string): Promise<boolean>; checkVideo(uri: string): Promise<boolean> };
const native = requireOptionalNativeModule<Native>('SensitiveCheck');

export function policy(): Policy {
  try { return native?.policy() ?? 'off'; } catch { return 'off'; }
}
const need = (): Native => { if (!native) throw new Error('SENSITIVE_CHECK_UNAVAILABLE'); return native; };
/** true = sensitive. Local files only. */
export const checkImage = async (uri: string): Promise<boolean> => need().checkImage(uri);
export const checkVideo = async (uri: string): Promise<boolean> => need().checkVideo(uri);

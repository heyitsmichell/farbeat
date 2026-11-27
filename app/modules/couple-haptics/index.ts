// Core Haptics (iOS) / VibrationEffect.createWaveform (Android). Never throws: haptics are non-critical (ADR-016).
import { requireOptionalNativeModule } from 'expo-modules-core';

export type HapticEvent = { t_ms: number; dur_ms: number; intensity: number };

type Native = {
  isSupported(): boolean;
  playPattern(events: HapticEvent[]): boolean;
  cancel(): void;
};

const native = requireOptionalNativeModule<Native>('CoupleHaptics');

export function isHapticsSupported(): boolean {
  try { return native?.isSupported() ?? false; } catch { return false; }
}

/** Plays the pattern; resolves false when unsupported or the native call fails. */
export function playPattern(events: HapticEvent[]): boolean {
  try { return native?.playPattern(events) ?? false; } catch { return false; }
}

export function cancelPattern(): void {
  try { native?.cancel(); } catch { /* ignore */ }
}

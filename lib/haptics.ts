// ============================================================
// haptics — settings-aware haptic feedback
// ============================================================
//
// Routes all haptic feedback through the user's "Вибрация" (vibration) setting,
// so turning it off in Settings actually silences haptics app-wide. Also
// swallows the promise rejection Expo Haptics throws on devices without a
// haptic engine, which previously surfaced as unhandled rejections.

import * as ExpoHaptics from 'expo-haptics';
import { useSettingsStore } from '@/store/useSettingsStore';

// Re-export the namespace so callers can keep using the enums, e.g.
// `haptics.impact(Haptics.ImpactFeedbackStyle.Heavy)`.
export const Haptics = ExpoHaptics;

const enabled = () => useSettingsStore.getState().vibration;

export const haptics = {
  impact(style: ExpoHaptics.ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle.Light) {
    if (enabled()) ExpoHaptics.impactAsync(style).catch(() => {});
  },
  notify(type: ExpoHaptics.NotificationFeedbackType = ExpoHaptics.NotificationFeedbackType.Success) {
    if (enabled()) ExpoHaptics.notificationAsync(type).catch(() => {});
  },
  selection() {
    if (enabled()) ExpoHaptics.selectionAsync().catch(() => {});
  },
};

export default haptics;

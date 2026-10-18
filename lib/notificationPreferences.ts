// ============================================================
// notificationPreferences — server-side copy of notification toggles
// ============================================================
// The switches in Settings are stored locally for instant UI feedback, but the
// push sender runs on the server and cannot read AsyncStorage. This helper
// mirrors the four notification-related flags into profiles.ui_preferences.

import { supabase } from './supabase';

export const NOTIFICATION_PREFERENCE_KEYS = [
  'pushNotifications',
  'messageSounds',
  'vibration',
  'messagePreview',
] as const;

export type NotificationPreferenceKey = (typeof NOTIFICATION_PREFERENCE_KEYS)[number];

export function isNotificationPreferenceKey(key: string): key is NotificationPreferenceKey {
  return (NOTIFICATION_PREFERENCE_KEYS as readonly string[]).includes(key);
}

export async function syncNotificationPreferences(
  prefs: Partial<Record<NotificationPreferenceKey, boolean>>
): Promise<void> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return;

    const { data: profile } = await supabase
      .from('profiles')
      .select('ui_preferences')
      .eq('id', session.user.id)
      .maybeSingle();

    const current =
      profile?.ui_preferences &&
      typeof profile.ui_preferences === 'object' &&
      !Array.isArray(profile.ui_preferences)
        ? profile.ui_preferences
        : {};

    const { error } = await supabase
      .from('profiles')
      .update({ ui_preferences: { ...current, ...prefs } })
      .eq('id', session.user.id);

    if (error && __DEV__) {
      console.warn('[Notifications] Could not sync preferences:', error.message);
    }
  } catch (error) {
    if (__DEV__) console.warn('[Notifications] Preference sync failed:', error);
  }
}

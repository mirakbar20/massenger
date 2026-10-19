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

async function performNotificationPreferenceSync(
  prefs: Partial<Record<NotificationPreferenceKey, boolean>>
): Promise<boolean> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return false;

    const { data: profile, error: readError } = await supabase
      .from('profiles')
      .select('ui_preferences')
      .eq('id', session.user.id)
      .maybeSingle();
    if (readError) throw readError;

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

    if (error) throw error;
    return true;
  } catch (error) {
    if (__DEV__) console.warn('[Notifications] Preference sync failed:', error);
    return false;
  }
}

// Serialize read-modify-write calls. Two switches toggled within the same
// second used to read the same ui_preferences snapshot and the later write
// silently dropped the earlier key.
let notificationSyncQueue: Promise<unknown> = Promise.resolve();

export function syncNotificationPreferences(
  prefs: Partial<Record<NotificationPreferenceKey, boolean>>
): Promise<boolean> {
  const run = notificationSyncQueue.then(() => performNotificationPreferenceSync(prefs));
  notificationSyncQueue = run.catch(() => undefined);
  return run;
}

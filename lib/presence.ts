// ============================================================
// presence — privacy-aware online/last-seen visibility
// ============================================================
// profiles.status and profiles.last_seen are readable by clients, so every
// place that renders presence must apply the owner's lastSeen rule. The
// security-definer RPC also resolves the "contacts" case against the owner's
// contact list, which the viewer cannot query through RLS.

import { supabase } from './supabase';

export type PresenceVisibility = Map<string, boolean>;

export async function fetchPresenceVisibility(userIds: string[]): Promise<PresenceVisibility> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return new Map();

  try {
    const { data, error } = await supabase.rpc('get_presence_visibility', {
      user_ids: ids,
    });
    if (error) throw error;
    return new Map(
      (data || []).map((row: { user_id: string; can_see: boolean }) => [
        row.user_id,
        row.can_see === true,
      ])
    );
  } catch (error) {
    if (__DEV__) console.warn('[Presence] Visibility check failed:', error);
    return new Map();
  }
}

// Conservative fallback for old deployments where the RPC is missing. Only
// "everyone" is safe to show without a server-side contacts check.
export function isPresenceVisibleWithoutRpc(profile: any): boolean {
  const rule = profile?.privacy_settings?.lastSeen;
  return rule !== 'none' && rule !== 'contacts';
}

export function canShowOnline(
  profile: any,
  visibility: PresenceVisibility | null | undefined
): boolean {
  if (!profile) return false;
  const allowed = visibility && visibility.size > 0
    ? visibility.get(profile.id) === true
    : isPresenceVisibleWithoutRpc(profile);
  return allowed && profile.status === 'online';
}

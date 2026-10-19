// ============================================================
// presence — privacy-aware online/last-seen visibility
// ============================================================
// profiles.status and profiles.last_seen are not readable by clients anymore
// (column-level grants are revoked in 202610190003_profile_presence_hardening).
// The security-definer RPC resolves the owner's lastSeen rule, including the
// "contacts" case against the owner's contact list, which the viewer cannot
// query through RLS. If the RPC is unavailable we deliberately show nothing.

import { supabase } from './supabase';

export interface PresenceEntry {
  canSee: boolean;
  status: string | null;
  lastSeen: string | null;
}

export type PresenceMap = Map<string, PresenceEntry>;

export async function fetchPresence(userIds: string[]): Promise<PresenceMap> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return new Map();

  try {
    const { data, error } = await supabase.rpc('get_presence', {
      user_ids: ids,
    });
    if (error) throw error;
    return new Map(
      (data || []).map((row: {
        user_id: string;
        can_see: boolean;
        status: string | null;
        last_seen: string | null;
      }) => [
        row.user_id,
        {
          canSee: row.can_see === true,
          status: row.status ?? null,
          lastSeen: row.last_seen ?? null,
        },
      ])
    );
  } catch (error) {
    if (__DEV__) console.warn('[Presence] Fetch failed:', error);
    return new Map();
  }
}

export function getPresenceEntry(
  profile: { id?: string } | null | undefined,
  presence: PresenceMap | null | undefined
): PresenceEntry | null {
  if (!profile?.id) return null;
  return presence?.get(profile.id) ?? null;
}

export function canShowOnline(
  profile: { id?: string } | null | undefined,
  presence: PresenceMap | null | undefined
): boolean {
  const entry = getPresenceEntry(profile, presence);
  return entry?.canSee === true && entry.status === 'online';
}

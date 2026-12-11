import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useChatStore } from '@/store/useChatStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { deletePrivateKey } from '@/lib/keyStorage';
import { revokeCurrentSession } from '@/lib/sessionRegistry';
import { markPresenceOffline } from '@/lib/presenceHeartbeat';
import { flushPendingLegalConsent } from '@/lib/legalConsent';
import { consumePendingWorkspaceInvite } from '@/lib/workspaceInvite';

import { User as AppUser } from '@/types';

const clearWorkspaceCache = () => {
  useWorkspaceStore.setState({
    rooms: [],
    activeRoomId: null,
    tasks: {},
    files: {},
    transactions: {},
    feedItems: {},
    roomWidgets: {},
  });
};

// The Supabase client owns the real session and stores it securely. Remove
// legacy Zustand auth snapshots so old access/refresh tokens cannot be
// rehydrated from AsyncStorage.
const authStoreStorage = createJSONStorage(() => ({
  getItem: async (name: string) => {
    const legacy = await AsyncStorage.getItem(name);
    if (legacy) await AsyncStorage.removeItem(name);
    return null;
  },
  setItem: (name: string, value: string) => AsyncStorage.setItem(name, value),
  removeItem: (name: string) => AsyncStorage.removeItem(name),
}));

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: AppUser | null;
  isInitialized: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: AppUser | null) => void;
  updateProfile: (updates: Partial<AppUser>) => Promise<boolean>;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      session: null,
      user: null,
      profile: null,
      isInitialized: false,
  setSession: async (session) => {
    const previousUserId = get().user?.id;
    const nextUserId = session?.user?.id;
    if (previousUserId !== nextUserId) {
      clearWorkspaceCache();
    }
    set({ session, user: session?.user || null, isInitialized: true });
    if (session?.user) {
      // OAuth sign-up stores consent locally before leaving the app; attach it
      // to user metadata once the session exists.
      void flushPendingLegalConsent();
      void consumePendingWorkspaceInvite();
      // Update last_seen timestamp
      try {
        await supabase.rpc('touch_last_seen');
      } catch (err) {
        if (__DEV__) console.warn('[Auth] Failed to update last_seen:', err);
      }

      const fallbackProfile: AppUser = {
        id: session.user.id,
        name: session.user.user_metadata?.full_name || session.user.user_metadata?.username || session.user.email?.split('@')[0] || 'User',
        username: session.user.user_metadata?.username || '',
        email: session.user.email,
        avatar: session.user.user_metadata?.avatar_url,
        phone: session.user.phone || '',
        isOnline: true,
        privacySettings: {
          lastSeen: 'contacts',
          groupInvites: 'contacts',
          readReceipts: true,
        },
      };

      try {
        // status/last_seen are intentionally not selectable by clients; own
        // presence is always visible and the session itself is online.
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, full_name, avatar_url, cover_url, bio, rich_status, is_premium, is_bot, privacy_settings')
          .eq('id', session.user.id)
          .single();
        const { data: privateProfile } = await supabase.rpc('get_my_private_profile');
        const privateRow = Array.isArray(privateProfile) ? privateProfile[0] : privateProfile;
        if (data && !error) {
          set({
            profile: {
              id: data.id,
              name: data.full_name || data.username || session.user.email?.split('@')[0] || 'User',
              username: data.username || '',
              email: session.user.email,
              avatar: data.avatar_url,
              phone: privateRow?.phone || '',
              birthday: privateRow?.birthday || '',
              isOnline: true,
              isPremium: data.is_premium,
              isBot: data.is_bot,
              coverUrl: data.cover_url,
              bio: data.bio,
              richStatus: data.rich_status,
              privacySettings: data.privacy_settings,
            }
          });
        } else {
          set({
            profile: {
              ...fallbackProfile,
              phone: privateRow?.phone || fallbackProfile.phone || '',
              birthday: privateRow?.birthday || '',
            },
          });
        }
      } catch (err) {
        if (__DEV__) console.warn('[Auth] Failed to fetch profile:', err);
        set({ profile: fallbackProfile });
      }
    } else {
      set({ profile: null });
    }
  },
  setProfile: (profile) => set({ profile }),
  updateProfile: async (updates) => {
    const { profile, user } = get();
    if (!user || !profile) return false;

    const dbUpdates: any = { id: user.id };
    if (updates.name !== undefined) dbUpdates.full_name = updates.name;
    if (updates.username !== undefined) dbUpdates.username = updates.username || null;
    if (updates.phone !== undefined) dbUpdates.phone = updates.phone || null;
    if (updates.birthday !== undefined) dbUpdates.birthday = updates.birthday || null;
    if (updates.bio !== undefined) dbUpdates.bio = updates.bio || null;
    if (updates.avatar !== undefined) dbUpdates.avatar_url = updates.avatar || null;
    if (updates.coverUrl !== undefined) dbUpdates.cover_url = updates.coverUrl || null;
    if (updates.richStatus !== undefined) dbUpdates.rich_status = updates.richStatus;
    if (updates.privacySettings !== undefined) dbUpdates.privacy_settings = updates.privacySettings;

    if (__DEV__) console.log('[Profile] Saving:', JSON.stringify(dbUpdates));

    // Optimistic update
    set({ profile: { ...profile, ...updates } });

    try {
      const { data, error } = await supabase
        .from('profiles')
        .upsert(dbUpdates, { onConflict: 'id' })
        .select('id, username, full_name, avatar_url, cover_url, bio, rich_status, is_premium, is_bot, privacy_settings')
        .single();

      if (error) {
        if (__DEV__) console.error('[Profile] DB Error:', error.message);
        set({ profile });
        return false;
      }

      if (__DEV__) console.log('[Profile] DB Result:', JSON.stringify(data));

      set({
        profile: {
          id: data.id,
          name: data.full_name || data.username || user.email?.split('@')[0] || 'User',
          username: data.username || '',
          email: user.email,
          avatar: data.avatar_url,
          phone: updates.phone !== undefined ? updates.phone : profile.phone,
          birthday: updates.birthday !== undefined ? updates.birthday : profile.birthday,
          isOnline: true,
          isPremium: data.is_premium,
          isBot: data.is_bot,
          coverUrl: data.cover_url,
          bio: data.bio || '',
          richStatus: data.rich_status,
          privacySettings: data.privacy_settings,
        }
      });
    } catch (err) {
      if (__DEV__) console.error('[Profile] Error:', err);
      set({ profile });
      return false;
    }
    return true;
  },
  signOut: async () => {
    const currentUser = get().user;
    if (currentUser) {
      // Remove push tokens from server
      try {
        await supabase.from('push_tokens').delete().eq('user_id', currentUser.id);
      } catch (err) {
        if (__DEV__) console.warn('[Auth] Failed to remove push tokens:', err);
      }
      // Delete encryption keys from device
      try {
        await deletePrivateKey(currentUser.id);
      } catch (err) {
        if (__DEV__) console.warn('[Auth] Failed to delete private key:', err);
      }
    }
    // Stop showing this device as online before its session row disappears.
    // The RPC keeps the account online if another device is still active.
    try {
      await markPresenceOffline();
    } catch (err) {
      if (__DEV__) console.warn('[Auth] Failed to mark presence offline:', err);
    }
    // Mark this device's row as revoked before the refresh token disappears.
    try {
      await revokeCurrentSession();
    } catch (err) {
      if (__DEV__) console.warn('[Auth] Failed to revoke session row:', err);
    }
    await supabase.auth.signOut();
    // Clear chat store to prevent data leak between accounts (including the
    // offline queue and drafts: otherwise account B would send account A's
    // pending messages under its own identity).
    useChatStore.getState().unsubscribeFromMessages();
    useChatStore.setState({
      chats: [],
      messagesByChat: {},
      pendingMutations: [],
      drafts: {},
      activeChatId: null,
      hasMoreByChat: {},
      olderLoadingByChat: {},
      messagesLoadingByChat: {},
      messagesErrorByChat: {},
      isRealtimeEnabled: false,
      isChatsLoading: false,
      chatLoadError: null,
    });
    clearWorkspaceCache();
    set({ session: null, user: null, profile: null });
  },
}),
    {
      name: 'auth-storage',
      storage: authStoreStorage,
      partialize: () => ({}),
    }
  )
);

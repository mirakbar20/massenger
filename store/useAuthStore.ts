import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useChatStore } from '@/store/useChatStore';
import { deletePrivateKey } from '@/lib/keyStorage';

import { User as AppUser } from '@/types';

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: AppUser | null;
  isInitialized: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: AppUser | null) => void;
  updateProfile: (updates: Partial<AppUser>) => Promise<void>;
  signOut: () => Promise<void>;
  setDemoSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      session: null,
      user: null,
      profile: null,
      isInitialized: false,
  setSession: async (session) => {
    set({ session, user: session?.user || null, isInitialized: true });
    if (session?.user) {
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
        const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single();
        if (data && !error) {
          set({
            profile: {
              id: data.id,
              name: data.full_name || data.username || session.user.email?.split('@')[0] || 'User',
              username: data.username || '',
              email: session.user.email,
              avatar: data.avatar_url,
              phone: data.phone || '',
              birthday: data.birthday || '',
              isOnline: data.status === 'online',
              isPremium: data.is_premium,
              isBot: data.is_bot,
              coverUrl: data.cover_url,
              bio: data.bio,
              richStatus: data.rich_status,
              privacySettings: data.privacy_settings,
            }
          });
        } else {
          set({ profile: fallbackProfile });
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
    if (!user || !profile) return;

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
        .select()
        .single();

      if (error) {
        if (__DEV__) console.error('[Profile] DB Error:', error.message);
        return;
      }

      if (__DEV__) console.log('[Profile] DB Result:', JSON.stringify(data));

      set({
        profile: {
          id: data.id,
          name: data.full_name || data.username || user.email?.split('@')[0] || 'User',
          username: data.username || '',
          email: user.email,
          avatar: data.avatar_url,
          phone: data.phone || '',
          birthday: data.birthday || '',
          isOnline: data.status === 'online',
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
    }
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
    await supabase.auth.signOut();
    // Clear chat store to prevent data leak between accounts
    useChatStore.setState({ chats: [], messagesByChat: {} });
    set({ session: null, user: null, profile: null });
  },
  setDemoSession: () => {
    const demoUser = {
      id: 'demo-user-id',
      email: 'demo@nexus.chat',
      user_metadata: {
        full_name: 'Демо Пользователь',
        username: 'demouser',
        avatar_url: 'https://ui-avatars.com/api/?name=Demo+User'
      }
    } as any;
    
    const demoSession = {
      access_token: 'demo-token',
      refresh_token: 'demo-token',
      expires_in: 3600,
      token_type: 'bearer',
      user: demoUser,
    } as any;

    set({
      session: demoSession,
      user: demoUser,
      profile: {
        id: 'demo-user-id',
        name: 'Демо Пользователь',
        username: 'demouser',
        email: 'demo@nexus.chat',
        avatar: 'https://ui-avatars.com/api/?name=Demo+User',
        phone: '+7 999 123 45 67',
        isOnline: true,
        privacySettings: {
          lastSeen: 'contacts',
          groupInvites: 'contacts',
          readReceipts: true,
        },
      },
      isInitialized: true
    });
  },
}),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        profile: state.profile,
        session: state.session,
        user: state.user,
      }),
    }
  )
);

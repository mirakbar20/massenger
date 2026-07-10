import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

export type AppTheme = 'light' | 'dark' | 'system' | 'neon' | 'ocean' | 'sunset';
export type BubbleStyle = 'classic' | 'rounded' | 'neumorphism';

export interface NavTab {
  id: string;
  nameKey: string; // key for i18n
  icon: string;
  path: string;
  visible: boolean;
}

export const DEFAULT_TABS: NavTab[] = [
  { id: 'chats', nameKey: 'sidebar.chats', icon: 'chatbubbles', path: '/chats', visible: true },
  { id: 'calls', nameKey: 'sidebar.voice_rooms', icon: 'call', path: '/calls', visible: true },
  { id: 'profile', nameKey: 'sidebar.settings', icon: 'person-circle', path: '/profile', visible: true },
  { id: 'projects', nameKey: 'sidebar.projects', icon: 'folder', path: '/projects', visible: false },
  { id: 'integrations', nameKey: 'sidebar.integrations', icon: 'apps', path: '/integrations', visible: false },
  { id: 'workflow', nameKey: 'sidebar.workflow', icon: 'git-network', path: '/workflow', visible: false },
  { id: 'assistant', nameKey: 'sidebar.assistant', icon: 'notifications', path: '/assistant', visible: false },
];

export interface AppearanceState {
  theme: AppTheme;
  tintColor: string;
  bubbleStyle: BubbleStyle;
  chatBackground: string | null;
  navTabs: NavTab[];
  
  // Actions
  setTheme: (theme: AppTheme) => void;
  setTintColor: (color: string) => void;
  setBubbleStyle: (style: BubbleStyle) => void;
  setChatBackground: (bg: string | null) => void;
  setNavTabs: (tabs: NavTab[]) => void;
  
  // Sync
  syncFromSupabase: (userId: string) => Promise<void>;
  saveToSupabase: (userId: string) => Promise<void>;
}

export const useAppearanceStore = create<AppearanceState>()(
  persist(
    (set, get) => ({
      theme: 'system',
      tintColor: '#007AFF', // Default iOS blue
      bubbleStyle: 'classic',
      chatBackground: null,
      navTabs: DEFAULT_TABS,

      setTheme: (theme) => {
        set({ theme });
      },
      setTintColor: (tintColor) => {
        set({ tintColor });
      },
      setBubbleStyle: (bubbleStyle) => {
        set({ bubbleStyle });
      },
      setChatBackground: (chatBackground) => {
        set({ chatBackground });
      },
      setNavTabs: (navTabs) => {
        set({ navTabs });
      },

      syncFromSupabase: async (userId: string) => {
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select('ui_preferences')
            .eq('id', userId)
            .single();

          if (error) throw error;

          if (data && data.ui_preferences && Object.keys(data.ui_preferences).length > 0) {
            const prefs = data.ui_preferences as Partial<AppearanceState>;
            set((state) => ({
              ...state,
              theme: prefs.theme ?? state.theme,
              tintColor: prefs.tintColor ?? state.tintColor,
              bubbleStyle: prefs.bubbleStyle ?? state.bubbleStyle,
              chatBackground: prefs.chatBackground ?? state.chatBackground,
              navTabs: prefs.navTabs ?? state.navTabs,
            }));
          }
        } catch (error) {
          console.error('Error syncing appearance from Supabase:', error);
        }
      },

      saveToSupabase: async (userId: string) => {
        const state = get();
        const prefs = {
          theme: state.theme,
          tintColor: state.tintColor,
          bubbleStyle: state.bubbleStyle,
          chatBackground: state.chatBackground,
          navTabs: state.navTabs,
        };

        try {
          await supabase
            .from('profiles')
            .update({ ui_preferences: prefs })
            .eq('id', userId);
        } catch (error) {
          console.error('Error saving appearance to Supabase:', error);
        }
      },
    }),
    {
      name: 'messenger-appearance-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        theme: state.theme,
        tintColor: state.tintColor,
        bubbleStyle: state.bubbleStyle,
        chatBackground: state.chatBackground,
        navTabs: state.navTabs,
      }),
    }
  )
);

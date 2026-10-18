import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useThemeStore } from './useThemeStore';

export interface ChatFolder {
  id: string;
  name: string;
  filters: ('personal' | 'groups' | 'unread' | 'projects')[];
}

interface SettingsState {
  // Notifications
  pushNotifications: boolean;
  messageSounds: boolean;
  vibration: boolean;
  messagePreview: boolean;
  
  // Privacy
  lastSeen: 'everyone' | 'contacts' | 'nobody';
  readReceipts: boolean;
  whoCanCallMe: 'everyone' | 'contacts' | 'nobody';
  appLock: boolean;
  biometricLock: boolean;
  hasPinCode: boolean; // whether a PIN is set; the PIN hash lives in SecureStore (lib/pinStorage)

  // Storage & Data
  autoDownloadWiFi: boolean;
  autoDownloadCellular: boolean;
  dataSaver: boolean;

  // Appearance
  theme: 'light' | 'dark' | 'auto' | 'neon' | 'ocean';
  textSize: number; // 12 to 24

  // Translation
  nativeLanguage: string;
  autoTranslatePremium: boolean;

  // Chat Folders
  folders: ChatFolder[];

  // Advanced settings
  onboardingReset: boolean;

  // Audio & Video
  microphoneEnabled: boolean;
  cameraEnabled: boolean;
  noiseSuppression: boolean;
  hdVideo: boolean;
  screenSharing: boolean;

  // Battery & Animation
  reduceAnimations: boolean;
  lowPowerMode: boolean;
  animatedBackgrounds: boolean;
  compactMode: boolean;
  mediaAutoplay: boolean;

  // Actions
  setSetting: <K extends keyof Omit<SettingsState, 'setSetting'>>(key: K, value: SettingsState[K]) => void;
  addFolder: (folder: ChatFolder) => void;
  removeFolder: (id: string) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      // Notifications
      pushNotifications: true,
      messageSounds: true,
      vibration: true,
      messagePreview: true,

      // Privacy
      lastSeen: 'everyone',
      readReceipts: true,
      whoCanCallMe: 'everyone',
      appLock: false,
      biometricLock: false,
      hasPinCode: false,

      // Storage
      autoDownloadWiFi: true,
      autoDownloadCellular: false,
      dataSaver: false,

      // Appearance
      theme: 'auto',
      textSize: 16,

      // Translation
      nativeLanguage: 'ru',
      autoTranslatePremium: false,

      // Chat Folders
      folders: [
        { id: 'f-1', name: 'Личные', filters: ['personal'] },
        { id: 'f-2', name: 'Группы', filters: ['groups'] },
      ],

      // Advanced Settings
      onboardingReset: false,

      // Audio & Video
      microphoneEnabled: true,
      cameraEnabled: true,
      noiseSuppression: true,
      hdVideo: false,
      screenSharing: false,

      // Battery & Animation
      reduceAnimations: false,
      lowPowerMode: false,
      animatedBackgrounds: true,
      compactMode: false,
      mediaAutoplay: true,

      setSetting: (key, value) => {
        set({ [key]: value });
        if (key === 'theme') {
          const themeName = value === 'auto' ? 'system' : (value as any);
          useThemeStore.getState().setTheme(themeName);
        }

        // Mirror notification switches to the server so push delivery can
        // honour them while the app is closed. Dynamic import avoids pulling
        // Supabase into every settings screen at startup.
        if (typeof value === 'boolean' && key !== 'theme') {
          void import('@/lib/notificationPreferences').then(
            ({ isNotificationPreferenceKey, syncNotificationPreferences }) => {
              if (isNotificationPreferenceKey(key)) {
                return syncNotificationPreferences({ [key]: value });
              }
              return undefined;
            }
          );
        }
      },

      addFolder: (folder) => set((state) => ({
        folders: [...state.folders, folder]
      })),

      removeFolder: (id) => set((state) => ({
        folders: state.folders.filter(f => f.id !== id)
      }))
    }),
    {
      name: 'messenger-settings',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      migrate: (persisted: any, version: number) => {
        // v0 → v1: pinCode was stored as plaintext in AsyncStorage.
        // Move it to SecureStore (hashed) and keep only a boolean flag.
        if (version === 0 && persisted?.pinCode) {
          const plainPin: string = persisted.pinCode;
          persisted.hasPinCode = true;
          delete persisted.pinCode;
          // Fire-and-forget: hash + store the old PIN so the user keeps their lock.
          import('@/lib/pinStorage')
            .then(({ savePin }) => savePin(plainPin))
            .catch(() => {});
        }
        return persisted;
      },
    }
  )
);

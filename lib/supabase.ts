import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

// Never crash the whole native process during module initialization when a
// local/manual build forgot its public env. EAS profiles and .env provide the
// real values; the inert URL/key only keep the app renderable so network
// actions can report a normal configuration error.
const hasSupabaseConfig = Boolean(supabaseUrl && supabaseAnonKey);
const clientUrl = supabaseUrl || 'https://invalid.local';
const clientAnonKey = supabaseAnonKey || 'missing-supabase-config';

if (!hasSupabaseConfig && __DEV__) {
  console.error(
    '[Supabase] Missing configuration. Set EXPO_PUBLIC_SUPABASE_URL and ' +
      'EXPO_PUBLIC_SUPABASE_ANON_KEY in your .env file (see .env.example).'
  );
}

// Diagnostic logging for debugging connection issues (never log the key)
if (__DEV__ && hasSupabaseConfig) console.log('[Supabase] URL:', clientUrl);

const SupabaseAuthStorage: any = {
  getItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.getItem(key);
    return SecureStore.getItemAsync(`nexus-auth-${key}`).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore read failed:', error);
      return null;
    });
  },
  setItem: (key: string, value: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.setItem(key, value);
    return SecureStore.setItemAsync(`nexus-auth-${key}`, value).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore write failed:', error);
    });
  },
  removeItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.removeItem(key);
    return SecureStore.deleteItemAsync(`nexus-auth-${key}`).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore delete failed:', error);
    });
  },
};

export const supabase = createClient(clientUrl, clientAnonKey, {
  auth: {
    storage: SupabaseAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Tells Supabase Auth to continuously refresh the session automatically
// if the app is in the foreground. When this is added, you will continue
// to receive `onAuthStateChange` events with the `TOKEN_REFRESHED` or
// `SIGNED_OUT` event if the user's session is terminated. This should
// only be registered once.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

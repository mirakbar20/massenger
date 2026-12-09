import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { Platform } from 'react-native';
import { chunkCountKey, chunkKey, splitIntoChunks } from './secureStoreChunks';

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

const AUTH_KEY_PREFIX = 'nexus-auth-';

async function secureGetItem(storageKey: string): Promise<string | null> {
  const manifest = await SecureStore.getItemAsync(chunkCountKey(storageKey));
  if (manifest) {
    const count = Number(manifest);
    if (!Number.isInteger(count) || count <= 0) return null;
    const parts = await Promise.all(
      Array.from({ length: count }, (_, index) => SecureStore.getItemAsync(chunkKey(storageKey, index)))
    );
    if (parts.some((part) => part == null)) return null;
    return parts.join('');
  }
  return SecureStore.getItemAsync(storageKey);
}

async function secureSetItem(storageKey: string, value: string): Promise<void> {
  const previousManifest = await SecureStore.getItemAsync(chunkCountKey(storageKey));
  const previousCount = Number(previousManifest);
  const chunks = splitIntoChunks(value);

  if (chunks.length <= 1) {
    await SecureStore.setItemAsync(storageKey, value);
    await SecureStore.deleteItemAsync(chunkCountKey(storageKey));
    if (Number.isInteger(previousCount)) {
      for (let index = 0; index < previousCount; index += 1) {
        await SecureStore.deleteItemAsync(chunkKey(storageKey, index));
      }
    }
    return;
  }

  // Write all chunks before publishing the manifest so a crash never makes a
  // half-written session look complete.
  for (let index = 0; index < chunks.length; index += 1) {
    await SecureStore.setItemAsync(chunkKey(storageKey, index), chunks[index]);
  }
  await SecureStore.setItemAsync(chunkCountKey(storageKey), String(chunks.length));
  await SecureStore.deleteItemAsync(storageKey);

  if (Number.isInteger(previousCount) && previousCount > chunks.length) {
    for (let index = chunks.length; index < previousCount; index += 1) {
      await SecureStore.deleteItemAsync(chunkKey(storageKey, index));
    }
  }
}

async function secureRemoveItem(storageKey: string): Promise<void> {
  const manifest = await SecureStore.getItemAsync(chunkCountKey(storageKey));
  const count = Number(manifest);
  if (Number.isInteger(count)) {
    for (let index = 0; index < count; index += 1) {
      await SecureStore.deleteItemAsync(chunkKey(storageKey, index));
    }
  }
  await SecureStore.deleteItemAsync(chunkCountKey(storageKey));
  await SecureStore.deleteItemAsync(storageKey);
}

const SupabaseAuthStorage: any = {
  getItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.getItem(key);
    return secureGetItem(`${AUTH_KEY_PREFIX}${key}`).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore read failed:', error);
      return null;
    });
  },
  setItem: (key: string, value: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.setItem(key, value);
    return secureSetItem(`${AUTH_KEY_PREFIX}${key}`, value).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore write failed:', error);
    });
  },
  removeItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window === 'undefined') return null;
    if (Platform.OS === 'web') return AsyncStorage.removeItem(key);
    return secureRemoveItem(`${AUTH_KEY_PREFIX}${key}`).catch((error) => {
      if (__DEV__) console.warn('[Supabase] SecureStore delete failed:', error);
    });
  },
};

export const supabase = createClient(clientUrl, clientAnonKey, {
  auth: {
    storage: SupabaseAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    // On web, let Supabase auto-parse the OAuth redirect (?code=...) so Google
    // sign-in completes without manual token handling. On native we exchange
    // the code ourselves (see lib/authProviders.ts).
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'pkce',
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

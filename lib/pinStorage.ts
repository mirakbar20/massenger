// ============================================================
// PIN Storage — secure, hashed PIN persistence
// Stores a salted SHA-256 hash of the PIN (never the PIN itself),
// in SecureStore on native. On web the app lock is disabled anyway
// (see AppLock), so web falls back to a no-op-ish localStorage store.
// ============================================================

import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';

const PIN_KEY = 'app_lock_pin_hash';
const SALT_KEY = 'app_lock_pin_salt';

async function secureSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(key, value);
    return;
  }
  const SecureStore = require('expo-secure-store');
  await SecureStore.setItemAsync(key, value);
}

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return localStorage.getItem(key);
  }
  const SecureStore = require('expo-secure-store');
  return SecureStore.getItemAsync(key);
}

async function secureDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(key);
    return;
  }
  const SecureStore = require('expo-secure-store');
  await SecureStore.deleteItemAsync(key);
}

function randomSalt(): string {
  const bytes = Crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${pin}`
  );
}

// Persist a new PIN (stores only its salted hash).
export async function savePin(pin: string): Promise<void> {
  const salt = randomSalt();
  const hash = await hashPin(pin, salt);
  await secureSet(SALT_KEY, salt);
  await secureSet(PIN_KEY, hash);
}

// Verify an entered PIN against the stored hash (constant-ish time
// via string compare of fixed-length hex hashes).
export async function verifyPin(pin: string): Promise<boolean> {
  const [salt, storedHash] = await Promise.all([
    secureGet(SALT_KEY),
    secureGet(PIN_KEY),
  ]);
  if (!salt || !storedHash) return false;
  const hash = await hashPin(pin, salt);
  return hash === storedHash;
}

export async function hasPin(): Promise<boolean> {
  const storedHash = await secureGet(PIN_KEY);
  return storedHash !== null;
}

export async function clearPin(): Promise<void> {
  await Promise.all([secureDelete(PIN_KEY), secureDelete(SALT_KEY)]);
}

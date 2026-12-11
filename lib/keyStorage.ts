// ============================================================
// Key Storage — Cross-platform storage for encryption keys
// Uses SecureStore on native, localStorage on web
// ============================================================

import { Platform } from 'react-native';
import { supabase } from './supabase';
import type { KeyPair } from './crypto';

// Platform-specific storage
async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return localStorage.getItem(key);
  }
  const SecureStore = require('expo-secure-store');
  return SecureStore.getItemAsync(key);
}

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(key, value);
    return;
  }
  const SecureStore = require('expo-secure-store');
  await SecureStore.setItemAsync(key, value);
}

async function removeItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(key);
    return;
  }
  const SecureStore = require('expo-secure-store');
  await SecureStore.deleteItemAsync(key);
}

// Save private key
export async function savePrivateKey(userId: string, privateKey: string): Promise<void> {
  try {
    await setItem(`private_key_${userId}`, privateKey);
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to save private key:', error);
    throw error;
  }
}

// Get private key
export async function getPrivateKey(userId: string): Promise<string | null> {
  try {
    return await getItem(`private_key_${userId}`);
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to get private key:', error);
    return null;
  }
}

// Delete private key
export async function deletePrivateKey(userId: string): Promise<void> {
  try {
    await removeItem(`private_key_${userId}`);
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to delete private key:', error);
  }
}

// Save public key to Supabase
export async function savePublicKeyToServer(userId: string, publicKey: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('profiles')
      .update({ public_key: publicKey })
      .eq('id', userId);
    if (error) throw error;
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to save public key:', error);
    throw error;
  }
}

// Get public key from Supabase
export async function getPublicKeyFromServer(userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('public_key')
      .eq('id', userId)
      .single();
    if (error) throw error;
    return data?.public_key || null;
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to get public key:', error);
    return null;
  }
}

// Save session key
export async function saveSessionKey(chatId: string, userId: string, sessionKey: string): Promise<void> {
  try {
    await setItem(`session_key_${chatId}_${userId}`, sessionKey);
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to save session key:', error);
    throw error;
  }
}

// Get session key
export async function getSessionKey(chatId: string, userId: string): Promise<string | null> {
  try {
    return await getItem(`session_key_${chatId}_${userId}`);
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to get session key:', error);
    return null;
  }
}

// Save session key to server
export async function saveSessionKeyToServer(chatId: string, userId: string, encryptedKey: string): Promise<void> {
  try {
    // Wrapped group keys must be writable for other participants, which RLS
    // forbids directly. The SECURITY DEFINER RPC verifies chat membership.
    const { error } = await supabase.rpc('set_group_session_key', {
      p_chat_id: chatId,
      p_user_id: userId,
      p_key: encryptedKey,
    });
    if (error) throw error;
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to save session key to server:', error);
    throw error;
  }
}

// Get encrypted session key from server
export async function getEncryptedSessionKey(chatId: string, userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('chat_participants')
      .select('encrypted_session_key')
      .eq('chat_id', chatId)
      .eq('user_id', userId)
      .single();
    if (error) throw error;
    return data?.encrypted_session_key || null;
  } catch (error) {
    if (__DEV__) console.error('[KeyStorage] Failed to get encrypted session key:', error);
    return null;
  }
}

// Initialize keys for a new user
export async function initializeUserKeys(userId: string, keyPair: KeyPair): Promise<void> {
  await savePrivateKey(userId, keyPair.privateKey);
  await savePublicKeyToServer(userId, keyPair.publicKey);
}

// Check if user has keys
export async function hasKeys(userId: string): Promise<boolean> {
  const privateKey = await getPrivateKey(userId);
  return privateKey !== null;
}

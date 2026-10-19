// ============================================================
// sessionRegistry — real device/session list for Settings → Sessions
// ============================================================
// Supabase Auth owns refresh tokens; the public.user_sessions table mirrors
// active devices so the UI can show a list and let the user revoke others.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const CURRENT_SESSION_KEY = 'messenger-current-session-id';

let cachedUserId: string | null = null;
let cachedSessionId: string | null = null;

function browserName(): string {
  if (typeof navigator === 'undefined') return 'Браузер';
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Браузер';
}

export function buildDeviceInfo(): { deviceInfo: string; userAgent: string } {
  if (Platform.OS === 'web') {
    return {
      deviceInfo: `Web • ${browserName()}`,
      userAgent:
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 500) : 'Web',
    };
  }

  return {
    deviceInfo: `${Device.modelName || Device.osName || 'Мобильное устройство'} • ${
      Platform.OS === 'ios' ? 'iOS' : 'Android'
    }`,
    userAgent: `${Device.osName || Platform.OS} ${Device.osVersion || ''}`.trim().slice(0, 500),
  };
}

export async function registerCurrentSession(userId?: string): Promise<string | null> {
  let uid = userId;
  if (!uid) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    uid = session?.user?.id;
  }
  if (!uid) return null;

  if (cachedUserId === uid && cachedSessionId) return cachedSessionId;

  const { deviceInfo, userAgent } = buildDeviceInfo();
  const { data, error } = await supabase.rpc('register_session', {
    _device_info: deviceInfo,
    _user_agent: userAgent,
  });

  if (error || !data) {
    if (__DEV__) console.warn('[Sessions] Could not register current session:', error?.message);
    // Still identify this device if the RPC is temporarily unavailable; the
    // screen will at least keep the current row out of "other devices".
    const stored = await AsyncStorage.getItem(CURRENT_SESSION_KEY).catch(() => null);
    if (stored) {
      cachedUserId = uid;
      cachedSessionId = stored;
    }
    return stored;
  }

  const sessionId = String(data);
  cachedUserId = uid;
  cachedSessionId = sessionId;
  await AsyncStorage.setItem(CURRENT_SESSION_KEY, sessionId).catch(() => {});
  return sessionId;
}

export async function getCurrentSessionId(): Promise<string | null> {
  if (cachedSessionId) return cachedSessionId;
  return AsyncStorage.getItem(CURRENT_SESSION_KEY).catch(() => null);
}

export async function revokeCurrentSession(): Promise<void> {
  const sessionId = await getCurrentSessionId();
  if (sessionId) {
    try {
      await supabase.rpc('revoke_session', { _session_id: sessionId });
    } catch {
      // Best-effort: logout must never be blocked by session bookkeeping.
    }
  }
  cachedUserId = null;
  cachedSessionId = null;
  await AsyncStorage.removeItem(CURRENT_SESSION_KEY).catch(() => {});
}

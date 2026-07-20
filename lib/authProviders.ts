// ============================================================
// authProviders — social sign-in helpers (Google), platform-correct
// ------------------------------------------------------------
// Web: full-page redirect; Supabase (detectSessionInUrl) finishes the login.
// Native: open an auth session, then exchange the returned PKCE code.
// ============================================================

import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase';

// Lets the opened auth browser dismiss itself on native.
WebBrowser.maybeCompleteAuthSession();

export interface AuthResult {
  ok: boolean;
  error?: string;
  cancelled?: boolean;
}

export async function signInWithGoogle(): Promise<AuthResult> {
  try {
    if (Platform.OS === 'web') {
      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) return { ok: false, error: error.message };
      // The browser navigates away; session is picked up on return.
      return { ok: true };
    }

    // --- Native ---
    const redirectTo = Linking.createURL('/');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) return { ok: false, error: error.message };
    if (!data?.url) return { ok: false, error: 'Не получен URL авторизации Google' };

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type === 'cancel' || result.type === 'dismiss') {
      return { ok: false, cancelled: true };
    }
    if (result.type !== 'success' || !result.url) {
      return { ok: false, error: 'Авторизация не завершена' };
    }

    // The redirect can carry a PKCE ?code= (preferred) or a #access_token=.
    const url = result.url;
    const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
    const hash = url.includes('#') ? url.split('#').slice(1).join('#') : '';
    const queryParams = new URLSearchParams(query);
    const hashParams = new URLSearchParams(hash);

    const code = queryParams.get('code');
    if (code) {
      const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
      if (exErr) return { ok: false, error: exErr.message };
      return { ok: true };
    }

    const access_token = hashParams.get('access_token');
    const refresh_token = hashParams.get('refresh_token');
    if (access_token && refresh_token) {
      const { error: sErr } = await supabase.auth.setSession({
        access_token,
        refresh_token,
      });
      if (sErr) return { ok: false, error: sErr.message };
      return { ok: true };
    }

    return { ok: false, error: 'Не удалось получить токен от Google' };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Не удалось войти через Google' };
  }
}

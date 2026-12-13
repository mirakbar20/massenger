import 'react-native-gesture-handler';
// NOTE: LiveKit/WebRTC globals are registered lazily — `lib/livekit-setup` is
// imported (side effect: registerGlobals) by `hooks/useLiveKitRoom`, which only
// loads when a call/voice screen is opened. Keeping it out of the root layout
// avoids paying WebRTC init cost on every cold start.
// ============================================================
// Root Layout — App entry point with theme provider & auth flow
// ============================================================

import React from 'react';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, useColorScheme, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import 'react-native-reanimated';
import '@/lib/i18n';
import AsyncStorage from '@react-native-async-storage/async-storage';

export {
  ErrorBoundary,
} from 'expo-router';

import { router, useSegments } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { useOrgStore } from '@/store/useOrgStore';
import { useCallStore } from '@/store/useCallStore';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppLock } from '@/components/ui';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { usePresenceHeartbeat } from '@/hooks/usePresenceHeartbeat';
import { useChatStore } from '@/store/useChatStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useNetworkState } from 'expo-network';
import { registerCurrentSession } from '@/lib/sessionRegistry';

export const unstable_settings = {
  initialRouteName: 'index',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
// Never leave an unhandled rejection at module scope in a release build.
void SplashScreen.preventAutoHideAsync().catch((error) => {
  if (__DEV__) console.warn('[SplashScreen] Could not prevent auto-hide:', error);
});

// Navigation theme mirrors constants/Colors.ts so stack backgrounds match screens
const MessengerDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#0B0F16',
    card: '#141A24',
    text: '#F3F7FB',
    border: '#263241',
    primary: '#2AABEE',
  },
};

const MessengerLightTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#F5F7FB',
    card: '#FFFFFF',
    text: '#1A1A2E',
    border: '#E5E7EB',
    primary: '#2AABEE',
  },
};

export default function RootLayout() {
  const systemColorScheme = useColorScheme();
  // Follow the theme picked in Settings (system/light/dark/neon/ocean/sunset),
  // not just the OS scheme — otherwise navigation/StatusBar contradict the screens.
  const selectedTheme = useThemeStore((state) => state.theme);
  const isDark =
    selectedTheme === 'dark' ||
    selectedTheme === 'neon' ||
    selectedTheme === 'ocean' ||
    (selectedTheme === 'system' && systemColorScheme === 'dark');
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    // Ionicons — отдельный шрифт. Без предзагрузки на Android первые секунды
    // (пока expo-font докачает файл) иконки рисуются пустыми «тофу»-квадратами.
    // Раскладываем карту Ionicons.font, чтобы сплэш скрывался только после готовности.
    ...Ionicons.font,
  });
  const fontsReady = loaded || Boolean(error);

  const setSession = useAuthStore((state) => state.setSession);
  const session = useAuthStore((state) => state.session);
  const isInitialized = useAuthStore((state) => state.isInitialized);
  const segments = useSegments();
  const setOnlineStatus = useChatStore((state) => state.setOnlineStatus);
  const processQueue = useChatStore((state) => state.processQueue);
  const fetchChats = useChatStore((state) => state.fetchChats);
  const fetchMessages = useChatStore((state) => state.fetchMessages);
  const refreshPresence = useChatStore((state) => state.refreshPresence);
  const networkState = useNetworkState();
  const isOnline = networkState.isConnected !== false;
  // MFA gate: OAuth and restored sessions can be AAL1 even when the account has
  // a verified TOTP factor. Route them through the challenge screen instead of
  // letting a Google login bypass 2FA.
  const [mfaGate, setMfaGate] = useState<{ checked: boolean; required: boolean }>({
    checked: false,
    required: false,
  });
  const [mfaCheckedUserId, setMfaCheckedUserId] = useState<string | null>(null);
  // Only blank the app for a different user, not for every hourly token refresh.
  const mfaUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!session?.user?.id) {
      mfaUserIdRef.current = null;
      setMfaCheckedUserId(null);
      setMfaGate({ checked: true, required: false });
      return;
    }

    const isSameUser = mfaUserIdRef.current === session.user.id;
    mfaUserIdRef.current = session.user.id;
    if (!isSameUser) {
      setMfaGate({ checked: false, required: false });
    }

    supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data, error }) => {
        if (cancelled) return;
        setMfaCheckedUserId(session.user.id);
        if (error) {
          // Fail closed: an AAL1 session must not enter the app just because
          // the local assurance check failed.
          setMfaGate({ checked: true, required: true });
          return;
        }
        setMfaGate({
          checked: true,
          required: data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2',
        });
      })
      .catch(() => {
        if (cancelled) return;
        setMfaCheckedUserId(session.user.id);
        setMfaGate({ checked: true, required: true });
      });

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, session?.access_token]);

  // While an AAL1 session is being challenged, do not load chat data, presence,
  // or call subscriptions. Navigation gating alone would still mount the data
  // layer in the background.
  const hydrateIntegrationSecrets = useIntegrationStore((state) => state.hydrateSecrets);
  const fetchWorkspaces = useOrgStore((state) => state.fetchWorkspaces);

  useEffect(() => {
    void hydrateIntegrationSecrets();
  }, [hydrateIntegrationSecrets]);

  const mfaAccessGranted = !session?.user?.id
    ? true
    : mfaGate.checked && !mfaGate.required;

  useEffect(() => {
    if (session?.user?.id && mfaAccessGranted) {
      void fetchWorkspaces();
    }
  }, [session?.user?.id, mfaAccessGranted, fetchWorkspaces]);

  // Sync online status + process pending queue when connectivity returns
  useEffect(() => {
    setOnlineStatus(isOnline);
  }, [isOnline, setOnlineStatus, processQueue]);

  // Mirror the signed-in device into public.user_sessions so Settings → Sessions
  // can show a real list instead of pretending Supabase Auth exposes devices.
  useEffect(() => {
    if (session?.user?.id && mfaAccessGranted) {
      void registerCurrentSession(session.user.id);
    }
  }, [session?.user?.id, mfaAccessGranted]);

  // Keep server-side presence fresh while the app is active. The server marks
  // us offline if the heartbeat is older than two minutes, so a killed app
  // cannot stay "online" forever.
  usePresenceHeartbeat(Boolean(session?.user?.id) && mfaAccessGranted);

  // Re-render online dots/lastSeen without reloading the inbox.
  useEffect(() => {
    if (!session?.user?.id || !mfaAccessGranted) return;
    void refreshPresence();
    const interval = setInterval(() => {
      void refreshPresence();
    }, 60_000);
    return () => clearInterval(interval);
  }, [session?.user?.id, mfaAccessGranted, refreshPresence]);

  // Очередь отправки должна проигрываться при старте приложения, после
  // возврата из фона и по таймеру — раньше она ждала только события
  // offline→online, поэтому сообщения из прошлой сессии «висели» вечно.
  useEffect(() => {
    if (!session || !mfaAccessGranted) return;
    void processQueue();
    const interval = setInterval(() => {
      void processQueue();
    }, 30_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // Realtime мог пропустить события, пока приложение было в фоне.
        void processQueue();
        void fetchChats();
        const activeChatId = useChatStore.getState().activeChatId;
        if (activeChatId) void fetchMessages(activeChatId);
      }
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [session, mfaAccessGranted, processQueue, fetchChats, fetchMessages]);

  usePushNotifications();

  // One-time clear of old mock data from AsyncStorage
  useEffect(() => {
    const clearOldMockData = async () => {
      try {
        const cleared = await AsyncStorage.getItem('mock_data_cleared_v3');
        if (!cleared) {
          // Only clear old demo/mock data, NOT user data
          await AsyncStorage.removeItem('workspace-storage');
          await AsyncStorage.removeItem('workflow-storage');
          // DO NOT clear chat-storage - it contains real user messages!
          await AsyncStorage.setItem('mock_data_cleared_v3', 'true');
          if (__DEV__) console.log('[Storage] Cleared old mock data');
        }
      } catch (e) {
        if (__DEV__) console.warn('[Storage] Could not clear mock data:', e);
      }
    };
    clearOldMockData();
  }, []);

  useEffect(() => {
    if (error && __DEV__) {
      // A font failure must not terminate the whole release application. The
      // system font is a safe fallback for all screens.
      console.warn('[Fonts] SpaceMono could not be loaded; using system fonts.', error);
    }
  }, [error]);

  useEffect(() => {
    // Hide splash screen only when fonts are loaded and auth state is initialized
    if (fontsReady && isInitialized) {
      void SplashScreen.hideAsync().catch((hideError) => {
        if (__DEV__) console.warn('[SplashScreen] Could not hide:', hideError);
      });
    }
    
    // Failsafe timeout to prevent ANR if state hangs
    const failsafe = setTimeout(() => {
      console.warn('[SplashScreen] Failsafe timeout triggered, forcing hide.');
      if (!isInitialized) useAuthStore.setState({ isInitialized: true });
      void SplashScreen.hideAsync().catch(() => {});
    }, 3000);
    
    return () => clearTimeout(failsafe);
  }, [fontsReady, isInitialized]);

  useEffect(() => {
    // First try to get session from Supabase
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    }).catch((err) => {
      console.warn('[Auth] Failed to get session:', err);
      // If Supabase fails, mark as initialized anyway so app can load
      useAuthStore.setState({ isInitialized: true });
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Handle routing based on auth state
  useEffect(() => {
    if (!fontsReady || !isInitialized) return;
    // Wait for the local AAL check before deciding where an authenticated
    // session may land.
    if (!mfaGate.checked) return;

    const currentSegment = segments[0] as string | undefined;
    const inAuthGroup = currentSegment === '(auth)';
    const isPasswordResetRoute = currentSegment === 'settings' && (segments[1] as string | undefined) === 'reset-password';
    const isMfaRoute = currentSegment === '(auth)' && (segments[1] as string | undefined) === 'mfa';
    const isJoinRoute = currentSegment === 'join';
    const isChannelJoinRoute = currentSegment === 'channel' && (segments[1] as string | undefined) === 'join';
    const isWorkspaceJoinRoute = currentSegment === 'workspace' && (segments[1] as string | undefined) === 'join';
    const isPublicProfileRoute = currentSegment === 'user';
    // Store listings and pre-signup readers must be able to open the
    // privacy/terms/copyright pages without a session.
    const isPublicLegalRoute = currentSegment === 'legal';

    if (session && mfaGate.required) {
      if (!isMfaRoute) {
        router.replace('/(auth)/mfa' as any);
      }
      return;
    }

    if (session && inAuthGroup && !isMfaRoute) {
      // Redirect away from auth screens if signed in
      router.replace('/(tabs)/chats');
    } else if (
      !session
      && !inAuthGroup
      && !isPasswordResetRoute
      && !isJoinRoute
      && !isChannelJoinRoute
      && !isWorkspaceJoinRoute
      && !isPublicProfileRoute
      && !isPublicLegalRoute
      && currentSegment !== 'index'
    ) {
      // Redirect to auth screens if not signed in
      router.replace('/(auth)/onboarding');
    }
  }, [session, isInitialized, fontsReady, segments, mfaGate.checked, mfaGate.required]);

  const subscribeToCalls = useCallStore((state) => state.subscribeToCalls);
  const unsubscribeFromCalls = useCallStore((state) => state.unsubscribeFromCalls);
  const incomingCalls = useCallStore((state) => state.incomingCalls);

  useEffect(() => {
    if (session && mfaAccessGranted) {
      subscribeToCalls();
      return () => {
        unsubscribeFromCalls();
      };
    }
  }, [session, mfaAccessGranted, subscribeToCalls, unsubscribeFromCalls]);

  useEffect(() => {
    if (!fontsReady || !isInitialized || !session || !mfaAccessGranted) return;
    if (incomingCalls.length > 0) {
      const latestCall = incomingCalls[incomingCalls.length - 1];
      const pathStr = segments.join('/');
      const isCallScreen = pathStr.includes('call/incoming') || pathStr.includes('call/');
      if (!isCallScreen) {
        router.push({
          pathname: '/call/incoming' as any,
          params: {
            callId: latestCall.id,
            callerId: latestCall.callerId,
            isVideo: latestCall.type === 'video' ? 'true' : 'false',
            roomName: latestCall.roomName || '',
          },
        });
      }
    }
  }, [incomingCalls, session, fontsReady, isInitialized, segments, mfaAccessGranted]);

  if (!fontsReady || !isInitialized) {
    return null;
  }

  const currentSegment = segments[0] as string | undefined;
  const isMfaRoute = currentSegment === '(auth)' && (segments[1] as string | undefined) === 'mfa';
  const mfaPending = Boolean(session?.user?.id) && mfaCheckedUserId !== session?.user?.id;
  if (session?.user?.id && (mfaPending || !mfaGate.checked || (mfaGate.required && !isMfaRoute))) {
    // Do not mount tabs/index until the AAL check is known, and do not let an
    // AAL1 session render the app while it is being redirected to the challenge.
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: isDark ? '#0B0F16' : '#F5F7FB',
        }}
      >
        <ActivityIndicator size="large" color="#2AABEE" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
      <ThemeProvider
        value={isDark ? MessengerDarkTheme : MessengerLightTheme}
      >
        <BottomSheetModalProvider>
          <AppLock>
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'slide_from_right',
                animationDuration: 240,
                gestureEnabled: true,
                fullScreenGestureEnabled: true,
                contentStyle: { backgroundColor: isDark ? '#0B0F16' : '#F5F7FB' },
              }}
            >
              <Stack.Screen name="index" options={{ animation: 'fade' }} />
              <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
              <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
              <Stack.Screen
                name="chat/[id]"
                options={{
                  animation: 'slide_from_right',
                  animationDuration: 220,
                }}
              />
              <Stack.Screen
                name="chat/media/[id]"
                options={{
                  animation: 'slide_from_right',
                  animationDuration: 220,
                }}
              />
              <Stack.Screen
                name="call/[id]"
                options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
              />
              <Stack.Screen
                name="call/incoming"
                options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
              />
              <Stack.Screen
                name="settings/language"
                options={{ animation: 'slide_from_right' }}
              />
              <Stack.Screen
                name="settings/set-pin"
                options={{ animation: 'slide_from_bottom' }}
              />
              <Stack.Screen
                name="settings/blocked"
                options={{ animation: 'slide_from_right' }}
              />
            </Stack>
            <StatusBar style={isDark ? 'light' : 'dark'} />
          </AppLock>
        </BottomSheetModalProvider>
      </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

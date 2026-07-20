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
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import 'react-native-reanimated';
import '@/lib/i18n';
import AsyncStorage from '@react-native-async-storage/async-storage';

export {
  ErrorBoundary,
} from 'expo-router';

import { router, useSegments } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useCallStore } from '@/store/useCallStore';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppLock } from '@/components/ui';
import { usePushNotifications } from '@/hooks/usePushNotifications';

export const unstable_settings = {
  initialRouteName: 'index',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

// Custom dark theme for premium feel
const MessengerDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#0F0F1A',
    card: '#1A1A2E',
    text: '#F0F0F5',
    border: '#2D2D44',
    primary: '#A29BFE',
  },
};

const MessengerLightTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#F8F9FE',
    card: '#FFFFFF',
    text: '#1A1A2E',
    border: '#E5E7EB',
    primary: '#6C5CE7',
  },
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  const setSession = useAuthStore((state) => state.setSession);
  const session = useAuthStore((state) => state.session);
  const isInitialized = useAuthStore((state) => state.isInitialized);
  const segments = useSegments();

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
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    // Hide splash screen only when fonts are loaded and auth state is initialized
    if (loaded && isInitialized) {
      SplashScreen.hideAsync();
    }
    
    // Failsafe timeout to prevent ANR if state hangs
    const failsafe = setTimeout(() => {
      console.warn('[SplashScreen] Failsafe timeout triggered, forcing hide.');
      if (!isInitialized) useAuthStore.setState({ isInitialized: true });
      SplashScreen.hideAsync();
    }, 3000);
    
    return () => clearTimeout(failsafe);
  }, [loaded, isInitialized]);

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
    if (!loaded || !isInitialized) return;

    const currentSegment = segments[0] as string | undefined;
    const inAuthGroup = currentSegment === '(auth)';

    if (session && inAuthGroup) {
      // Redirect away from auth screens if signed in
      router.replace('/(tabs)/chats');
    } else if (!session && !inAuthGroup && currentSegment !== 'index') {
      // Redirect to auth screens if not signed in
      router.replace('/(auth)/onboarding');
    }
  }, [session, isInitialized, loaded, segments]);

  const subscribeToCalls = useCallStore((state) => state.subscribeToCalls);
  const unsubscribeFromCalls = useCallStore((state) => state.unsubscribeFromCalls);
  const incomingCalls = useCallStore((state) => state.incomingCalls);

  useEffect(() => {
    if (session) {
      subscribeToCalls();
      return () => {
        unsubscribeFromCalls();
      };
    }
  }, [session]);

  useEffect(() => {
    if (!loaded || !isInitialized || !session) return;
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
          },
        });
      }
    }
  }, [incomingCalls, session, loaded, isInitialized, segments]);

  if (!loaded || !isInitialized) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
      <ThemeProvider
        value={colorScheme === 'dark' ? MessengerDarkTheme : MessengerLightTheme}
      >
        <BottomSheetModalProvider>
          <AppLock>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" options={{ animation: 'fade' }} />
              <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
              <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
              <Stack.Screen
                name="chat/[id]"
                options={{
                  animation: 'slide_from_right',
                }}
              />
              <Stack.Screen
                name="settings/language"
                options={{ animation: 'slide_from_right' }}
              />
              <Stack.Screen
                name="settings/set-pin"
                options={{ animation: 'slide_from_bottom' }}
              />
            </Stack>
            <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
          </AppLock>
        </BottomSheetModalProvider>
      </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

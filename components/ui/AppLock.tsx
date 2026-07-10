import React, { useEffect, useState, useRef } from 'react';
import { AppState, StyleSheet, Platform, View, Text } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { BlurView } from 'expo-blur';
import { useAuthStore } from '@/store/useAuthStore';
import { Ionicons } from '@expo/vector-icons';
import { AppButton } from './AppButton';
import { useAppTheme } from '@/hooks/useAppTheme';

interface AppLockProps {
  children: React.ReactNode;
}

export function AppLock({ children }: AppLockProps) {
  const { colors } = useAppTheme();
  const appState = useRef(AppState.currentState);
  const [appStateVisible, setAppStateVisible] = useState(appState.current);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const session = useAuthStore((state) => state.session);

  // By default, if there is no session (user not logged in), we don't need to lock the app
  const shouldLock = session !== null;

  useEffect(() => {
    // Initial check on mount if should be locked
    if (shouldLock && !isUnlocked && appStateVisible === 'active') {
      authenticate();
    }

    const subscription = AppState.addEventListener('change', nextAppState => {
      if (
        appState.current.match(/inactive|background/) &&
        nextAppState === 'active'
      ) {
        // App has come to the foreground!
        if (shouldLock && !isUnlocked) {
          authenticate();
        }
      } else if (nextAppState.match(/inactive|background/)) {
        // App went to background, lock it again
        if (shouldLock) {
          setIsUnlocked(false);
        }
      }

      appState.current = nextAppState;
      setAppStateVisible(appState.current);
    });

    return () => {
      subscription.remove();
    };
  }, [shouldLock, isUnlocked]);

  const authenticate = async () => {
    if (isChecking || Platform.OS === 'web') {
      // For web, local auth is not well supported, so we mock unlock
      setIsUnlocked(true);
      return;
    }

    setIsChecking(true);
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();

      if (hasHardware && isEnrolled) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Разблокируйте Мессенджер',
          fallbackLabel: 'Использовать пароль',
          disableDeviceFallback: false,
        });

        if (result.success) {
          setIsUnlocked(true);
        }
      } else {
        // Device doesn't support biometrics or has none set up.
        // We could implement a custom PIN fallback here. For now, unlock.
        setIsUnlocked(true);
      }
    } catch (e) {
      console.warn('Biometric auth failed', e);
    } finally {
      setIsChecking(false);
    }
  };

  // If we shouldn't lock (e.g. user not logged in), just render children
  if (!shouldLock) {
    return <>{children}</>;
  }

  return (
    <View style={styles.container}>
      {children}
      
      {/* Task Switcher Hiding (Blur) / Active Lock Screen */}
      {(!isUnlocked || appStateVisible !== 'active') && (
        <BlurView 
          intensity={100} 
          tint="dark" 
          style={StyleSheet.absoluteFill}
        >
          <View style={styles.lockContainer}>
            <Ionicons name="lock-closed" size={64} color="#FFF" />
            <Text style={styles.lockText}>Мессенджер заблокирован</Text>
            
            {appStateVisible === 'active' && !isUnlocked && (
              <AppButton 
                title="Разблокировать" 
                onPress={authenticate} 
                style={styles.unlockButton}
              />
            )}
          </View>
        </BlurView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  lockContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  lockText: {
    color: '#FFF',
    fontSize: 20,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 32,
  },
  unlockButton: {
    paddingHorizontal: 32,
  },
});

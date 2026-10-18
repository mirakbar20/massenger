// ============================================================
// AppLock — Блокировка приложения с PIN и биометрией
// ============================================================

import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  AppState,
  StyleSheet,
  Platform,
  View,
  Text,
  Pressable,
  Vibration,
} from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { BlurView } from 'expo-blur';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { verifyPin } from '@/lib/pinStorage';
import { Ionicons } from '@expo/vector-icons';

interface AppLockProps {
  children: React.ReactNode;
}

// PIN dot display
function PinDots({ length, filled }: { length: number; filled: number }) {
  return (
    <View style={pinStyles.dotsRow}>
      {Array.from({ length }).map((_, i) => (
        <View
          key={i}
          style={[
            pinStyles.dot,
            i < filled ? pinStyles.dotFilled : pinStyles.dotEmpty,
          ]}
        />
      ))}
    </View>
  );
}

// Numeric keypad
function PinKeypad({ onPress, onDelete }: { onPress: (d: string) => void; onDelete: () => void }) {
  const keys = ['1','2','3','4','5','6','7','8','9','','0','⌫'];
  return (
    <View style={pinStyles.keypad}>
      {keys.map((key, i) => (
        <Pressable
          key={i}
          style={({ pressed }) => [
            pinStyles.key,
            key === '' && { opacity: 0 },
            pressed && key !== '' && pinStyles.keyPressed,
          ]}
          onPress={() => {
            if (key === '⌫') onDelete();
            else if (key !== '') onPress(key);
          }}
          disabled={key === ''}
        >
          <Text style={pinStyles.keyText}>{key}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function AppLock({ children }: AppLockProps) {
  const appState = useRef(AppState.currentState);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [appStateVisible, setAppStateVisible] = useState(appState.current);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState(false);
  const [hasBiometric, setHasBiometric] = useState(false);
  const [isCheckingBio, setIsCheckingBio] = useState(false);

  const session = useAuthStore((state) => state.session);
  const { appLock, hasPinCode, biometricLock } = useSettingsStore();
  const shouldLock = session !== null && appLock && hasPinCode;

  // Check if device has biometric hardware
  useEffect(() => {
    if (!shouldLock || Platform.OS === 'web') return;
    let mounted = true;
    (async () => {
      try {
        const has = await LocalAuthentication.hasHardwareAsync();
        const enrolled = await LocalAuthentication.isEnrolledAsync();
        if (mounted) setHasBiometric(has && enrolled);
      } catch (error) {
        // Biometrics are optional. A broken/unavailable native provider must
        // fall back to the PIN screen instead of crashing the app at launch.
        if (__DEV__) console.warn('[AppLock] Biometric check failed:', error);
        if (mounted) setHasBiometric(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [shouldLock]);

  const unlock = useCallback(() => {
    setIsUnlocked(true);
    setPin('');
    setPinError(false);
  }, []);

  const tryBiometric = useCallback(async () => {
    if (!hasBiometric || !biometricLock || Platform.OS === 'web' || isCheckingBio) return;
    setIsCheckingBio(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Разблокируйте приложение',
        fallbackLabel: 'Ввести PIN',
        disableDeviceFallback: true,
      });
      if (result.success) unlock();
    } catch (e) {
      // ignore — fall through to PIN
    } finally {
      setIsCheckingBio(false);
    }
  }, [hasBiometric, biometricLock, isCheckingBio, unlock]);

  // Lock on background, try biometric on foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (appState.current.match(/inactive|background/) && next === 'active') {
        if (shouldLock) {
          setIsUnlocked(false);
          setPin('');
          if (biometricLock && hasBiometric) tryBiometric();
        }
      } else if (next.match(/inactive|background/)) {
        if (shouldLock) setIsUnlocked(false);
      }
      appState.current = next;
      setAppStateVisible(next);
    });
    return () => sub.remove();
  }, [shouldLock, biometricLock, hasBiometric, tryBiometric]);

  // Try biometric on initial mount
  useEffect(() => {
    if (shouldLock && !isUnlocked && biometricLock && hasBiometric) {
      tryBiometric();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldLock]);

  // PIN input handler
  const handleDigit = (digit: string) => {
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      // Check after short delay so user sees 4 dots filled
      setTimeout(async () => {
        const ok = await verifyPin(next);
        if (ok) {
          unlock();
        } else {
          Vibration.vibrate(300);
          setPinError(true);
          setPin('');
          setTimeout(() => setPinError(false), 600);
        }
      }, 100);
    }
  };

  const handleDelete = () => {
    setPin(p => p.slice(0, -1));
  };

  // Web: no biometrics, unlock immediately if no PIN
  if (Platform.OS === 'web') {
    return <>{children}</>;
  }

  // No lock configured → just render app
  if (!shouldLock) {
    return <>{children}</>;
  }

  const showLock = !isUnlocked && appStateVisible === 'active';

  return (
    <View style={{ flex: 1 }}>
      {children}
      {(!isUnlocked || appStateVisible !== 'active') && (
        <BlurView intensity={100} tint="dark" style={StyleSheet.absoluteFill}>
          <View style={styles.lockContainer}>
            {showLock ? (
              <>
                {/* Logo */}
                <View style={styles.logoWrap}>
                  <Ionicons name="lock-closed" size={40} color="#A29BFE" />
                </View>
                <Text style={styles.title}>Мессенджер заблокирован</Text>
                <Text style={styles.subtitle}>Введите PIN-код для входа</Text>

                {/* Dots */}
                <PinDots length={4} filled={pin.length} />
                {pinError && (
                  <Text style={styles.errorText}>Неверный PIN-код</Text>
                )}

                {/* Keypad */}
                <PinKeypad onPress={handleDigit} onDelete={handleDelete} />

                {/* Biometric button */}
                {biometricLock && hasBiometric && (
                  <Pressable style={styles.bioBtn} onPress={tryBiometric}>
                    <Ionicons name="finger-print-outline" size={28} color="#A29BFE" />
                    <Text style={styles.bioText}>Использовать биометрию</Text>
                  </Pressable>
                )}
              </>
            ) : (
              /* Task switcher blur — just show icon, no controls */
              <Ionicons name="lock-closed" size={64} color="rgba(255,255,255,0.4)" />
            )}
          </View>
        </BlurView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lockContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  logoWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(162,155,254,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    color: '#FFF',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 6,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 15,
    marginBottom: 32,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 14,
    marginTop: 8,
    marginBottom: 4,
    fontWeight: '600',
  },
  bioBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 28,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: 'rgba(162,155,254,0.12)',
  },
  bioText: {
    color: '#A29BFE',
    fontSize: 15,
    fontWeight: '600',
  },
});

const pinStyles = StyleSheet.create({
  dotsRow: {
    flexDirection: 'row',
    gap: 18,
    marginBottom: 8,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  dotFilled: {
    backgroundColor: '#A29BFE',
  },
  dotEmpty: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 240,
    marginTop: 28,
    gap: 8,
  },
  key: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  keyPressed: {
    backgroundColor: 'rgba(162,155,254,0.3)',
  },
  keyText: {
    color: '#FFF',
    fontSize: 26,
    fontWeight: '500',
  },
});

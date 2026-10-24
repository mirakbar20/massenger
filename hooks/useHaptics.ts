import { useState, useEffect } from 'react';
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSettingsStore } from '@/store/useSettingsStore';
import { AccessibilityInfo } from 'react-native';
import { useSystemReduceMotion } from './useReduceMotion';

export type HapticStyle = 
  | 'light' 
  | 'medium' 
  | 'heavy' 
  | 'selection' 
  | 'success' 
  | 'warning' 
  | 'error';

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);
  return reduce;
}

export function useHaptics() {
  const vibrationEnabled = useSettingsStore(s => s.vibration);
  const userReduceMotion = useSettingsStore(s => s.reduceAnimations);
  const systemReduceMotion = useSystemReduceMotion();
  const reduceMotion = userReduceMotion || systemReduceMotion;

  const trigger = (style: HapticStyle) => {
    // Web has no native haptics; navigator.vibrate is blocked until a user
    // gesture and otherwise just adds console noise.
    if (Platform.OS === 'web' || !vibrationEnabled || reduceMotion) return;
    
    try {
      switch (style) {
        case 'light':
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          break;
        case 'medium':
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          break;
        case 'heavy':
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          break;
        case 'selection':
          Haptics.selectionAsync();
          break;
        case 'success':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          break;
        case 'warning':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          break;
        case 'error':
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          break;
      }
    } catch {
      // silently ignore on unsupported platforms
    }
  };

  return { trigger };
}

export function pressedStyle(scale = 0.98, opacity = 0.9) {
  return ({ pressed }: { pressed: boolean }) => ({
    transform: pressed ? [{ scale }] : [],
    opacity: pressed ? opacity : 1,
  });
}
import { Platform } from 'react-native';
import * as Device from 'expo-device';

/**
 * Coarse device capability check for expensive visual effects. This is not a
 * benchmark: it only separates 2–3 GB Android devices from the rest so blur,
 * shared transitions and large decoded bitmaps can fall back to opaque UI.
 */
export function useLowEndDevice(): boolean {
  if (Platform.OS !== 'android') return false;
  const totalMemory = Device.totalMemory;
  return typeof totalMemory === 'number' && totalMemory > 0 && totalMemory <= 3 * 1024 * 1024 * 1024;
}

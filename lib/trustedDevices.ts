// ============================================================
// trustedDevices - local trusted-device registry for safety numbers
// ============================================================
// Trust is stored only in AsyncStorage on this installation. There is no
// server-side sync, so other sessions and reinstalls do not see this list,
// and a security-number verification does not propagate across devices.
// Removing a device from this list never deletes the saved safety number
// (see keyVerification.ts); it only clears the local trust marker.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';

const DEVICE_ID_KEY = 'trusted_devices_device_id_v1';
const TRUSTED_DEVICES_KEY = 'trusted_devices_v1';

export interface TrustedDevice {
  id: string;
  name: string;
  platform: string;
  verifiedAt: string;
}

export interface CurrentDevice {
  id: string;
  name: string;
  platform: string;
  displayName: string;
}

let deviceIdPromise: Promise<string> | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();

function enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = mutationQueue.then(task, task);
  mutationQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function platformLabel(): string {
  switch (Platform.OS) {
    case 'android':
      return 'Android';
    case 'ios':
      return 'iOS';
    case 'web':
      return 'Web';
    default:
      return Platform.OS;
  }
}

function deviceModelName(): string {
  return (
    Device.modelName ||
    Device.designName ||
    Device.productName ||
    (Platform.OS === 'web' ? Device.osName : null) ||
    (Platform.OS === 'web' ? 'Браузер' : 'Устройство')
  );
}

async function getNativeDeviceId(): Promise<string | null> {
  try {
    if (Platform.OS === 'android') {
      const androidId = Application.getAndroidId();
      return androidId ? `android:${androidId}` : null;
    }
    if (Platform.OS === 'ios') {
      const vendorId = await Application.getIosIdForVendorAsync();
      return vendorId ? `ios:${vendorId}` : null;
    }
  } catch {
    // The native module can be unavailable (web, Expo Go, or a build that
    // does not include expo-application). Fall back to a generated UUID.
  }
  return null;
}

async function readOrCreateFallbackId(): Promise<string> {
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const generated = Crypto.randomUUID();
    await AsyncStorage.setItem(DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    // AsyncStorage is unavailable; keep a process-scoped id so the modal
    // still works, even though trust will not survive a restart.
    return Crypto.randomUUID();
  }
}

/**
 * Stable id for this app installation. Prefers a platform id from
 * expo-application (Android ID / iOS IDFV) and otherwise persists a
 * generated UUID in AsyncStorage.
 */
export function getDeviceId(): Promise<string> {
  if (!deviceIdPromise) {
    deviceIdPromise = (async () => {
      const nativeId = await getNativeDeviceId();
      if (nativeId) return nativeId;
      return readOrCreateFallbackId();
    })().catch(() => Crypto.randomUUID());
  }
  return deviceIdPromise;
}

export async function getCurrentDevice(): Promise<CurrentDevice> {
  const id = await getDeviceId();
  const platform = platformLabel();
  const name = deviceModelName();
  return {
    id,
    name,
    platform,
    displayName: `${name} · ${platform}`,
  };
}

function normalizeDevice(value: unknown): TrustedDevice | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !candidate.id) return null;
  if (typeof candidate.verifiedAt !== 'string' || !candidate.verifiedAt) return null;
  return {
    id: candidate.id,
    name:
      typeof candidate.name === 'string' && candidate.name
        ? candidate.name
        : 'Устройство',
    platform: typeof candidate.platform === 'string' ? candidate.platform : '',
    verifiedAt: candidate.verifiedAt,
  };
}

export async function listTrustedDevices(): Promise<TrustedDevice[]> {
  try {
    const raw = await AsyncStorage.getItem(TRUSTED_DEVICES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeDevice)
      .filter((device): device is TrustedDevice => device !== null);
  } catch {
    return [];
  }
}

async function persistTrustedDevices(devices: TrustedDevice[]): Promise<void> {
  try {
    await AsyncStorage.setItem(TRUSTED_DEVICES_KEY, JSON.stringify(devices));
  } catch {
    // Trust is best-effort local state; keep the in-memory UI working.
  }
}

/**
 * Marks the current device (or the supplied device) as trusted and returns
 * the updated list. Re-verifying an already trusted device refreshes its
 * verifiedAt timestamp.
 */
export async function addTrustedDevice(
  device?: Omit<TrustedDevice, 'verifiedAt'>
): Promise<TrustedDevice[]> {
  return enqueueMutation(async () => {
    const target = device ?? (await getCurrentDevice());
    const current = await listTrustedDevices();
    const entry: TrustedDevice = {
      id: target.id,
      name: target.name,
      platform: target.platform,
      verifiedAt: new Date().toISOString(),
    };
    const next = [entry, ...current.filter((item) => item.id !== target.id)];
    await persistTrustedDevices(next);
    return next;
  });
}

/** Removes a device from the trusted list. Saved safety numbers are untouched. */
export async function removeTrustedDevice(id: string): Promise<TrustedDevice[]> {
  return enqueueMutation(async () => {
    const current = await listTrustedDevices();
    const next = current.filter((item) => item.id !== id);
    await persistTrustedDevices(next);
    return next;
  });
}

/** Whether the given device (or the current one) is locally trusted. */
export async function isTrusted(deviceId?: string): Promise<boolean> {
  const id = deviceId ?? (await getDeviceId());
  const devices = await listTrustedDevices();
  return devices.some((item) => item.id === id);
}

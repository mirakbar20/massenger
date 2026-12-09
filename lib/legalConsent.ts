import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { LEGAL_DOCS_VERSION, MINIMUM_AGE } from '@/constants/Legal';

const PENDING_CONSENT_KEY = 'pending-legal-consent-v1';

export interface LegalConsentRecord {
  termsVersion: string;
  privacyVersion: string;
  minimumAge: number;
  ageConfirmedAt: string;
  acceptedAt: string;
}

export function createLegalConsent(): LegalConsentRecord {
  const now = new Date().toISOString();
  return {
    termsVersion: LEGAL_DOCS_VERSION,
    privacyVersion: LEGAL_DOCS_VERSION,
    minimumAge: MINIMUM_AGE,
    ageConfirmedAt: now,
    acceptedAt: now,
  };
}

/** Used for OAuth flows: consent is captured before the browser leaves the app. */
export async function storePendingLegalConsent(record: LegalConsentRecord): Promise<void> {
  await AsyncStorage.setItem(PENDING_CONSENT_KEY, JSON.stringify(record));
}

export async function clearPendingLegalConsent(): Promise<void> {
  await AsyncStorage.removeItem(PENDING_CONSENT_KEY).catch(() => undefined);
}

/**
 * Attaches pending consent to the authenticated user once a session exists.
 * Email sign-up writes the same record into user metadata directly.
 */
export async function flushPendingLegalConsent(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_CONSENT_KEY);
    if (!raw) return;
    const consent = JSON.parse(raw) as LegalConsentRecord;
    const ageMs = Date.now() - new Date(consent.acceptedAt).getTime();
    // A cancelled or abandoned OAuth attempt must not attach consent to a
    // different account that signs in later.
    if (!Number.isFinite(ageMs) || ageMs > 15 * 60 * 1000) {
      await AsyncStorage.removeItem(PENDING_CONSENT_KEY);
      return;
    }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { error } = await supabase.auth.updateUser({
      data: { legal_consent: consent },
    });
    if (!error) {
      await AsyncStorage.removeItem(PENDING_CONSENT_KEY);
    }
  } catch (error) {
    if (__DEV__) console.warn('[Legal] Failed to persist consent:', error);
  }
}

// Integration credentials are kept in SecureStore, not AsyncStorage. The Zustand
// persist layer only stores non-sensitive config.
import * as SecureStore from 'expo-secure-store';

const SECRETS_KEY = 'integration-secrets-v1';
const SENSITIVE_KEY = /token|secret|password|api[-_]?key|private/i;

export type IntegrationSecrets = Record<string, Record<string, string>>;

export function isSensitiveConfigKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

export function pickSensitiveConfig(config: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(config).filter(([key, value]) => isSensitiveConfigKey(key) && Boolean(value)),
  );
}

export async function readIntegrationSecrets(): Promise<IntegrationSecrets> {
  try {
    const raw = await SecureStore.getItemAsync(SECRETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    if (__DEV__) console.warn('[Integrations] SecureStore read failed:', error);
    return {};
  }
}

export async function saveIntegrationSecrets(
  id: string,
  config: Record<string, string>,
): Promise<void> {
  try {
    const all = await readIntegrationSecrets();
    const sensitive = pickSensitiveConfig(config);
    if (Object.keys(sensitive).length === 0) return;
    all[id] = { ...(all[id] || {}), ...sensitive };
    await SecureStore.setItemAsync(SECRETS_KEY, JSON.stringify(all));
  } catch (error) {
    if (__DEV__) console.warn('[Integrations] SecureStore write failed:', error);
  }
}

export async function removeIntegrationSecrets(id: string): Promise<void> {
  try {
    const all = await readIntegrationSecrets();
    if (!all[id]) return;
    delete all[id];
    await SecureStore.setItemAsync(SECRETS_KEY, JSON.stringify(all));
  } catch (error) {
    if (__DEV__) console.warn('[Integrations] SecureStore delete failed:', error);
  }
}

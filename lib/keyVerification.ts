import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'safety_number_';

export async function getStoredSafetyNumber(chatId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(`${PREFIX}${chatId}`);
  } catch {
    return null;
  }
}

export async function storeSafetyNumber(chatId: string, value: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`${PREFIX}${chatId}`, value);
  } catch {
    // Verification is best-effort local state.
  }
}

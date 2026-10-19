// ============================================================
// Language Selection Screen
// ============================================================

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Platform,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSettingsStore } from '@/store/useSettingsStore';

const LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'zh', name: 'Chinese', nativeName: '中文' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
];

export default function LanguageScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useAppTheme();

  const handleSelectLanguage = async (code: string) => {
    await i18n.changeLanguage(code);
    await AsyncStorage.setItem('user-language', code);
    // The "translate" action in messages should target the same language the
    // user picked for the interface.
    useSettingsStore.getState().setSetting('nativeLanguage', code);
    if (router.canGoBack()) {
      router.back();
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title: t('profile.language'),
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerBackTitle: t('profile.settings'),
        }}
      />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Animated.View entering={FadeIn} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {LANGUAGES.map((lang, index) => {
            const isSelected = i18n.language === lang.code;
            const isLast = index === LANGUAGES.length - 1;

            return (
              <Pressable
                key={lang.code}
                style={[
                  styles.languageRow,
                  !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                ]}
                onPress={() => handleSelectLanguage(lang.code)}
                android_ripple={{ color: 'rgba(0,0,0,0.1)' }}
              >
                <View style={styles.textContainer}>
                  <Text style={[styles.nativeName, { color: colors.text }]}>{lang.nativeName}</Text>
                  <Text style={[styles.englishName, { color: colors.text + '80' }]}>{t(`languages.${lang.code}`)}</Text>
                </View>
                {isSelected && (
                  <Ionicons name="checkmark" size={24} color={colors.primary} />
                )}
              </Pressable>
            );
          })}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: Layout.spacing.md,
  },
  card: {
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  languageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
  },
  textContainer: {
    flexDirection: 'column',
    gap: 2,
  },
  nativeName: {
    fontSize: 17,
    fontWeight: '500',
  },
  englishName: {
    fontSize: 13,
  },
});

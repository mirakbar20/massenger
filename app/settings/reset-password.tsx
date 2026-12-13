import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton, AppTextInput } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';

type RecoveryState = 'checking' | 'ready' | 'error';

export default function ResetPasswordScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ code?: string }>();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [recoveryState, setRecoveryState] = useState<RecoveryState>('checking');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const establishRecoverySession = async (url: string | null) => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          if (active) setRecoveryState('ready');
          return;
        }
        if (!url && !params.code) {
          throw new Error('Откройте ссылку из письма для восстановления пароля.');
        }

        const hash = url?.includes('#') ? new URLSearchParams(url.split('#')[1]) : null;
        const query = new URLSearchParams(url?.split('?')[1]?.split('#')[0] || '');
        const code = params.code || query.get('code');
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else {
          const accessToken = hash?.get('access_token') || query.get('access_token');
          const refreshToken = hash?.get('refresh_token') || query.get('refresh_token');
          if (!accessToken || !refreshToken) {
            throw new Error('Ссылка не содержит данных для восстановления. Запросите новую.');
          }
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
        }
        if (active) setRecoveryState('ready');
      } catch (error) {
        if (!active) return;
        setRecoveryError(error instanceof Error ? error.message : 'Ссылка недействительна или устарела.');
        setRecoveryState('error');
      }
    };

    void Linking.getInitialURL()
      .then(establishRecoverySession)
      .catch(() => {
        if (!active) return;
        setRecoveryError('Не удалось прочитать ссылку восстановления. Запросите новую.');
        setRecoveryState('error');
      });
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void establishRecoverySession(url);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [params.code]);

  const handleReset = async () => {
    if (recoveryState !== 'ready') {
      platformAlert('Ссылка недействительна', recoveryError || 'Запросите новую ссылку для восстановления пароля.');
      return;
    }
    if (password.length < 6) {
      platformAlert('Новый пароль', 'Пароль должен содержать минимум 6 символов.');
      return;
    }
    if (password !== confirmation) {
      platformAlert('Новый пароль', 'Пароли не совпадают.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      platformAlert('Пароль изменён', 'Теперь можно войти с новым паролем.');
      router.replace('/(tabs)/chats');
    } catch (err: any) {
      if (__DEV__) console.error('[Password reset] Error:', err);
      platformAlert('Ошибка', err?.message || 'Ссылка недействительна или устарела. Запросите новую.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.replace('/(auth)/login')} hitSlop={12} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Назад ко входу">
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>

          <View style={styles.header}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name="key-outline" size={30} color={colors.primary} />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>Новый пароль</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Придумайте новый пароль для аккаунта.</Text>
          </View>

          {recoveryState === 'checking' ? (
            <View style={styles.stateBox}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>Проверяем ссылку восстановления…</Text>
            </View>
          ) : null}

          {recoveryState === 'error' ? (
            <View style={[styles.errorBox, { borderColor: colors.error + '60', backgroundColor: colors.error + '12' }]}>
              <Text style={[styles.stateText, { color: colors.error }]}>{recoveryError}</Text>
              <Pressable
                onPress={() => router.replace('/(auth)/login')}
                accessibilityRole="button"
                accessibilityLabel="Запросить новую ссылку"
              >
                <Text style={[styles.linkText, { color: colors.primary }]}>Запросить новую ссылку</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.form}>
            <AppTextInput
              label="Новый пароль"
              icon="lock-closed-outline"
              placeholder="Минимум 6 символов"
              value={password}
              onChangeText={setPassword}
              isPassword
              autoCapitalize="none"
              autoComplete="new-password"
            />
            <AppTextInput
              label="Повторите пароль"
              icon="lock-closed-outline"
              placeholder="Введите пароль ещё раз"
              value={confirmation}
              onChangeText={setConfirmation}
              isPassword
              autoCapitalize="none"
              autoComplete="new-password"
            />
            <AppButton
              title="Сохранить пароль"
              onPress={handleReset}
              loading={loading}
              disabled={recoveryState !== 'ready' || !password || !confirmation}
              icon="checkmark-circle-outline"
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: Layout.spacing['2xl'],
    paddingTop: Layout.spacing.lg,
    paddingBottom: Layout.spacing['3xl'],
    maxWidth: 460,
    alignSelf: 'center',
    width: '100%',
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', marginBottom: Layout.spacing['2xl'] },
  header: { alignItems: 'center', marginBottom: Layout.spacing['3xl'] },
  iconCircle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: Layout.spacing.lg },
  title: { fontSize: Layout.fontSize['2xl'], fontWeight: Layout.fontWeight.bold },
  subtitle: { textAlign: 'center', fontSize: Layout.fontSize.md, marginTop: Layout.spacing.sm, lineHeight: 22 },
  stateBox: { alignItems: 'center', gap: Layout.spacing.sm, marginBottom: Layout.spacing.lg },
  stateText: { fontSize: Layout.fontSize.md, lineHeight: 21, textAlign: 'center' },
  errorBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    gap: Layout.spacing.sm,
    marginBottom: Layout.spacing.lg,
  },
  linkText: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold, textAlign: 'center' },
  form: { gap: Layout.spacing.md },
});

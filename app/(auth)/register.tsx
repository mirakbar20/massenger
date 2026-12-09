// ============================================================
// Register — Sign-up screen with name/email/username/password
// ============================================================

import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
View,
Text,
StyleSheet,
ScrollView,
KeyboardAvoidingView,
Platform,
Pressable,
Alert,
ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Colors } from '@/constants/Colors';
import {
  AppButton,
  AppTextInput,
  SocialButton,
  OrDivider,
} from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { LEGAL_DOCS_READY, MINIMUM_AGE } from '@/constants/Legal';
import {
  clearPendingLegalConsent,
  createLegalConsent,
  flushPendingLegalConsent,
  storePendingLegalConsent,
} from '@/lib/legalConsent';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { platformAlert } from '@/lib/platformAlert';

export default function RegisterScreen() {
  const { colors } = useAppTheme();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [legalAccepted, setLegalAccepted] = useState(false);

  // Username validation state
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Username format validation
  const isUsernameFormatValid = (value: string) => {
    return /^[a-zA-Z0-9_]{3,30}$/.test(value);
  };

  // Check username availability with debounce
  const checkUsername = useCallback((value: string) => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!value || value.length < 3) {
      setUsernameStatus('idle');
      return;
    }

    if (!isUsernameFormatValid(value)) {
      setUsernameStatus('invalid');
      return;
    }

    setUsernameStatus('checking');
    debounceTimer.current = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', value.toLowerCase())
          .maybeSingle();

        if (error) {
          if (__DEV__) console.error('Username check error:', error);
          setUsernameStatus('idle');
          return;
        }

        setUsernameStatus(data ? 'taken' : 'available');
      } catch {
        setUsernameStatus('idle');
      }
    }, 500);
  }, []);

  const handleUsernameChange = (value: string) => {
    // Strip @ if user types it
    const clean = value.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    setUsername(clean);
    checkUsername(clean);
  };

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const passwordsMatch = password === confirmPassword;
  const isValid =
    name.trim().length > 0 &&
    username.length >= 3 &&
    usernameStatus === 'available' &&
    email.trim().length > 0 &&
    password.length >= 6 &&
    passwordsMatch &&
    legalAccepted;

  const handleRegister = async () => {
    if (!isValid) return;
    if (!LEGAL_DOCS_READY && !__DEV__) {
      platformAlert(
        'Регистрация временно недоступна',
        'Юридические документы и реквизиты оператора ещё не готовы к публичному запуску.',
      );
      return;
    }

    setLoading(true);
    try {
      const consent = createLegalConsent();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            name: name.trim(),
            username: username.toLowerCase(),
            legal_consent: consent,
          },
        },
      });

      if (error) {
        platformAlert('Ошибка регистрации', error.message);
      } else if (data.session) {
        // Update profile with username & full name
        if (data.user) {
          await supabase.from('profiles').update({ username: username.toLowerCase(), full_name: name.trim() }).eq('id', data.user.id);
        }
        platformAlert('Успех', 'Регистрация прошла успешно!');
      } else if (data.user && !data.session) {
        // Update profile with username even if email confirmation needed
        await supabase.from('profiles').update({ username: username.toLowerCase(), full_name: name.trim() }).eq('id', data.user.id);
        platformAlert(
          'Подтвердите email',
          'Аккаунт создан! Проверьте вашу почту для подтверждения email.',
          [{ text: 'OK', onPress: () => router.replace('/(auth)/login') }]
        );
      } else {
        platformAlert('Ошибка', 'Неизвестная ошибка при регистрации.');
      }
    } catch (err: any) {
      platformAlert('Ошибка', err?.message || 'Произошла непредвиденная ошибка.');
    } finally {
      setLoading(false);
    }
  };

  const handleSocialRegister = async (provider: 'google' | 'apple') => {
    if (!legalAccepted) {
      platformAlert('Подтвердите условия', 'Отметьте возраст и согласие с документами.');
      return;
    }
    if (!LEGAL_DOCS_READY && !__DEV__) {
      platformAlert(
        'Регистрация временно недоступна',
        'Юридические документы и реквизиты оператора ещё не готовы к публичному запуску.',
      );
      return;
    }

    setSocialLoading(provider);
    try {
      await storePendingLegalConsent(createLegalConsent());
      const redirectUrl = Linking.createURL('/');
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: redirectUrl, skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (!data?.url) throw new Error('Не удалось получить ссылку авторизации.');

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl);
      if (result.type !== 'success') {
        await clearPendingLegalConsent();
        return;
      }

      const callbackUrl = new URL(result.url);
      const hashParams = callbackUrl.hash
        ? Object.fromEntries(new URLSearchParams(callbackUrl.hash.slice(1)))
        : {};
      if (hashParams.access_token) {
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: hashParams.access_token,
          refresh_token: hashParams.refresh_token || '',
        });
        if (sessionError) throw sessionError;
      } else if (callbackUrl.searchParams.get('code')) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(callbackUrl.searchParams.get('code')!);
        if (exchangeError) throw exchangeError;
      }
      await flushPendingLegalConsent();
    } catch (err: any) {
      await clearPendingLegalConsent();
      if (__DEV__) console.error(`[${provider} registration] Error:`, err);
      platformAlert('Ошибка', err?.message || `Не удалось зарегистрироваться через ${provider}.`);
    } finally {
      setSocialLoading(null);
    }
  };

  const getUsernameHint = () => {
    switch (usernameStatus) {
      case 'checking':
        return { text: 'Проверяем...', color: colors.textSecondary };
      case 'available':
        return { text: '✓ Юзернейм свободен', color: '#22C55E' };
      case 'taken':
        return { text: '✗ Юзернейм занят', color: '#EF4444' };
      case 'invalid':
        return { text: 'Только a-z, 0-9 и _, от 3 до 30 символов', color: '#EF4444' };
      default:
        return null;
    }
  };

  const usernameHint = getUsernameHint();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Back button */}
          <Pressable
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(auth)/onboarding');
              }
            }}
            style={({ pressed }) => [
              styles.backButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
            hitSlop={12}
          >
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>

          {/* Header */}
          <View style={styles.header}>
            <View
              style={[
                styles.logoCircle,
                { backgroundColor: Colors.palette.accent + '18' },
              ]}
            >
              <Ionicons
                name="person-add"
                size={30}
                color={Colors.palette.accent}
              />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>
              Создайте аккаунт
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Присоединяйтесь к Messenger и начните общение
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
            <AppTextInput
              label="Имя"
              icon="person-outline"
              placeholder="Ваше имя"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              autoComplete="name"
            />

            {/* Username field */}
            <View>
              <AppTextInput
                label="Юзернейм"
                icon="at-outline"
                placeholder="username"
                value={username}
                onChangeText={handleUsernameChange}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {usernameHint && (
                <View style={styles.usernameHintRow}>
                  {usernameStatus === 'checking' && (
                    <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
                  )}
                  <Text style={[styles.usernameHint, { color: usernameHint.color }]}>
                    {usernameHint.text}
                  </Text>
                </View>
              )}
            </View>

            <AppTextInput
              label="Email"
              icon="mail-outline"
              placeholder="name@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />

            <AppTextInput
              label="Пароль"
              icon="lock-closed-outline"
              placeholder="Минимум 6 символов"
              value={password}
              onChangeText={setPassword}
              isPassword
              autoCapitalize="none"
              error={
                password.length > 0 && password.length < 6
                  ? 'Пароль должен быть не менее 6 символов'
                  : undefined
              }
            />

            <AppTextInput
              label="Подтвердите пароль"
              icon="lock-closed-outline"
              placeholder="Повторите пароль"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              isPassword
              autoCapitalize="none"
              error={
                confirmPassword.length > 0 && !passwordsMatch
                  ? 'Пароли не совпадают'
                  : undefined
              }
            />

            {/* Age + legal consent */}
            <Pressable
              style={styles.legalCheckRow}
              onPress={() => setLegalAccepted((value) => !value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: legalAccepted }}
            >
              <Ionicons
                name={legalAccepted ? 'checkbox' : 'square-outline'}
                size={22}
                color={legalAccepted ? colors.primary : colors.textTertiary}
              />
              <Text style={[styles.legalText, { color: colors.textSecondary }]}>
                Мне исполнилось {MINIMUM_AGE} лет, и я принимаю юридические документы
              </Text>
            </Pressable>
            <View style={styles.legalLinksRow}>
              <Pressable onPress={() => router.push('/legal/terms' as any)} hitSlop={6}>
                <Text style={[styles.legalLink, { color: colors.primary }]}>Условия использования</Text>
              </Pressable>
              <Text style={{ color: colors.textTertiary }}>·</Text>
              <Pressable onPress={() => router.push('/legal/privacy' as any)} hitSlop={6}>
                <Text style={[styles.legalLink, { color: colors.primary }]}>Политика конфиденциальности</Text>
              </Pressable>
            </View>

            {/* Register button */}
            <AppButton
              title="Зарегистрироваться"
              onPress={handleRegister}
              loading={loading}
              disabled={!isValid}
              icon="checkmark-circle-outline"
            />
          </View>

          {/* Divider */}
          <OrDivider />

          {/* Social buttons */}
          <View style={styles.socialSection}>
            <SocialButton
              provider="google"
              onPress={() => handleSocialRegister('google')}
              loading={socialLoading === 'google'}
            />
            <SocialButton
              provider="apple"
              onPress={() => handleSocialRegister('apple')}
              loading={socialLoading === 'apple'}
            />
          </View>

          {/* Login link */}
          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Уже есть аккаунт?{' '}
            </Text>
            <Pressable onPress={() => router.push('/(auth)/login')}>
              <Text style={[styles.footerLink, { color: colors.primary }]}>
                Войти
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Layout.spacing['2xl'],
    paddingTop: Platform.OS === 'android' ? Layout.spacing['4xl'] : Layout.spacing.lg,
    paddingBottom: Layout.spacing['3xl'],
    maxWidth: 460,
    alignSelf: 'center' as const,
    width: '100%',
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'flex-start',
    justifyContent: 'center',
    marginBottom: Layout.spacing.md,
  },
  header: {
    alignItems: 'center',
    marginBottom: Layout.spacing['2xl'],
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.xl,
  },
  title: {
    fontSize: Layout.fontSize['2xl'],
    fontWeight: '700',
    marginBottom: Layout.spacing.sm,
  },
  subtitle: {
    fontSize: Layout.fontSize.md,
    textAlign: 'center',
  },
  form: {
    gap: Layout.spacing.lg,
    marginBottom: Layout.spacing['2xl'],
  },
  usernameHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    marginLeft: 4,
  },
  usernameHint: {
    fontSize: 12,
    fontWeight: '500',
  },
  legalCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.sm,
  },
  legalText: {
    flex: 1,
    fontSize: Layout.fontSize.xs,
    lineHeight: 18,
  },
  legalLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: Layout.spacing.md,
    paddingBottom: Layout.spacing.sm,
  },
  legalLink: {
    fontSize: Layout.fontSize.xs,
    fontWeight: Layout.fontWeight.semibold,
  },
  socialSection: {
    gap: Layout.spacing.md,
    marginVertical: Layout.spacing.lg,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Layout.spacing.xl,
  },
  footerText: {
    fontSize: Layout.fontSize.md,
  },
  footerLink: {
    fontSize: Layout.fontSize.md,
    fontWeight: '700',
  },
});

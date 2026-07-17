import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Alert,
} from 'react-native';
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
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';

export default function LoginScreen() {
  const { colors } = useAppTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Ошибка', 'Пожалуйста, введите email и пароль');
      return;
    }
    
    setLoading(true);
    try {
      if (__DEV__) console.log('[Login] Attempting signIn with email:', email);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (__DEV__) console.log('[Login] Response data:', JSON.stringify(data, null, 2));
      if (__DEV__) console.log('[Login] Response error:', error);

      if (error) {
        Alert.alert('Ошибка входа', error.message);
      }
      // If successful, _layout.tsx will handle the redirect via onAuthStateChange
    } catch (err: any) {
      if (__DEV__) console.error('[Login] Exception:', err);
      Alert.alert(
        'Ошибка',
        err?.message || 'Произошла непредвиденная ошибка. Проверьте подключение к интернету.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    try {
      const redirectUrl = Linking.createURL('/');
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true,
        },
      });

      if (error) throw error;
      if (!data?.url) throw new Error('No OAuth URL returned');

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl);

      if (result.type === 'success') {
        const url = result.url;
        const params = new URL(url);
        const accessToken = params.hash
          ? Object.fromEntries(new URLSearchParams(params.hash.substring(1)))
          : null;

        if (accessToken?.access_token) {
          await supabase.auth.setSession({
            access_token: accessToken.access_token,
            refresh_token: accessToken.refresh_token || '',
          });
        }
      } else if (result.type === 'cancel') {
        // User cancelled — do nothing
      }
    } catch (err: any) {
      if (__DEV__) console.error('[Google Login] Error:', err);
      Alert.alert('Ошибка', err?.message || 'Не удалось войти через Google');
    } finally {
      setGoogleLoading(false);
    }
  };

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
                { backgroundColor: Colors.palette.primary + '18' },
              ]}
            >
              <Ionicons
                name="chatbubbles"
                size={32}
                color={Colors.palette.primary}
              />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>
              С возвращением!
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Войдите в свой аккаунт, чтобы продолжить
            </Text>
          </View>

          {/* Form */}
          <View style={styles.form}>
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
              placeholder="Введите пароль"
              value={password}
              onChangeText={setPassword}
              isPassword
              autoCapitalize="none"
              autoComplete="password"
            />

            {/* Forgot password */}
            <Pressable
              onPress={() => {
                // TODO: Password recovery
              }}
              style={styles.forgotButton}
            >
              <Text style={[styles.forgotText, { color: colors.primary }]}>
                Забыли пароль?
              </Text>
            </Pressable>

            {/* Login button */}
            <AppButton
              title="Войти"
              onPress={handleLogin}
              loading={loading}
              disabled={!email || !password}
              icon="log-in-outline"
            />


          </View>

          {/* Divider */}
          <OrDivider />

          {/* Social buttons */}
          <View style={styles.socialSection}>
            <SocialButton
              provider="google"
              onPress={handleGoogleLogin}
              loading={googleLoading}
            />
          </View>

          {/* Register link */}
          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Нет аккаунта?{' '}
            </Text>
            <Pressable onPress={() => router.push('/(auth)/register')}>
              <Text style={[styles.footerLink, { color: colors.primary }]}>
                Зарегистрируйтесь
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
    paddingHorizontal: 24,
    paddingTop: Platform.OS === 'android' ? 24 : Layout.spacing.lg,
    paddingBottom: Layout.spacing['3xl'],
    ...Platform.select({
      web: {
        maxWidth: 460,
        alignSelf: 'center' as const,
        width: '100%',
      },
    }),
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
    marginBottom: Layout.spacing['3xl'],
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
  forgotButton: {
    alignSelf: 'flex-end',
    marginTop: -Layout.spacing.sm,
  },
  forgotText: {
    fontSize: Layout.fontSize.sm,
    fontWeight: '600',
  },
  socialSection: {
    gap: Layout.spacing.md,
    marginVertical: Layout.spacing.lg,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Layout.spacing['2xl'],
  },
  footerText: {
    fontSize: Layout.fontSize.md,
  },
  footerLink: {
    fontSize: Layout.fontSize.md,
    fontWeight: '700',
  },
});

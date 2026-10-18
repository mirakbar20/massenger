import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton, AppTextInput } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';

export default function MfaVerificationScreen() {
  const { colors } = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    const prepareChallenge = async () => {
      try {
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;
        const factor = data?.totp?.find(item => item.status === 'verified');
        if (!factor) throw new Error('Для аккаунта не найден подтверждённый 2FA-фактор.');
        const challenge = await supabase.auth.mfa.challenge({ factorId: factor.id });
        if (challenge.error) throw challenge.error;
        setFactorId(factor.id);
        setChallengeId(challenge.data.id);
      } catch (error: any) {
        if (__DEV__) console.warn('[MFA] Failed to prepare challenge:', error);
        platformAlert('Ошибка 2FA', error?.message || 'Не удалось подготовить проверку.');
        await supabase.auth.signOut({ scope: 'local' });
        router.replace('/(auth)/login');
      } finally {
        setLoading(false);
      }
    };
    prepareChallenge();
  }, []);

  const verify = async () => {
    if (!factorId || !challengeId || !/^\d{6}$/.test(code)) {
      platformAlert('Код 2FA', 'Введите 6-значный код из приложения-аутентификатора.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.verify({ factorId, challengeId, code });
      if (error) throw error;
      router.replace('/(tabs)/chats');
    } catch (error: any) {
      platformAlert('Неверный код', error?.message || 'Код неверный или устарел.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    await supabase.auth.signOut({ scope: 'local' });
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View> : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={[styles.iconCircle, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name="shield-checkmark-outline" size={34} color={colors.primary} />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>Подтвердите вход</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Введите одноразовый код из приложения-аутентификатора, чтобы продолжить.</Text>
            <View style={styles.form}>
              <AppTextInput label="Код подтверждения" icon="keypad-outline" placeholder="123456" value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} autoFocus />
              <AppButton title="Подтвердить вход" onPress={verify} loading={busy} disabled={code.length !== 6} icon="checkmark-circle-outline" />
              <Pressable onPress={cancel} style={styles.cancelButton}><Text style={[styles.cancelText, { color: colors.textSecondary }]}>Выйти из аккаунта</Text></Pressable>
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, justifyContent: 'center', padding: Layout.spacing['2xl'], maxWidth: 460, width: '100%', alignSelf: 'center' },
  iconCircle: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: Layout.spacing.lg },
  title: { textAlign: 'center', fontSize: Layout.fontSize['2xl'], fontWeight: Layout.fontWeight.bold },
  subtitle: { textAlign: 'center', fontSize: Layout.fontSize.md, lineHeight: 22, marginTop: Layout.spacing.sm },
  form: { gap: Layout.spacing.md, marginTop: Layout.spacing['3xl'] },
  cancelButton: { alignItems: 'center', padding: Layout.spacing.md },
  cancelText: { fontSize: Layout.fontSize.md },
});

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton, AppTextInput } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';

type Enrollment = { factorId: string; qrCode: string; secret: string };

export default function TwoFactorScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [verifiedFactor, setVerifiedFactor] = useState<{ id: string; name?: string } | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');

  const loadFactors = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const factor = data?.totp?.find(item => item.status === 'verified');
      setVerifiedFactor(factor ? { id: factor.id, name: factor.friendly_name } : null);
    } catch (error: any) {
      if (__DEV__) console.warn('[2FA] Failed to load factors:', error);
      platformAlert('Ошибка', error?.message || 'Не удалось загрузить настройки 2FA.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadFactors(); }, [loadFactors]);

  const startEnrollment = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Messenger Authenticator',
      });
      if (error) throw error;
      setEnrollment({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось включить 2FA. Проверьте, что TOTP включён в Supabase Auth.');
    } finally {
      setBusy(false);
    }
  };

  const verifyEnrollment = async () => {
    if (!enrollment || !/^\d{6}$/.test(code.trim())) {
      platformAlert('Код подтверждения', 'Введите 6-значный код из приложения-аутентификатора.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code: code.trim() });
      if (error) throw error;
      setEnrollment(null);
      setCode('');
      await loadFactors();
      platformAlert('2FA включена', 'Дополнительная защита аккаунта активирована.');
    } catch (error: any) {
      platformAlert('Неверный код', error?.message || 'Проверьте код и попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  const disableTwoFactor = () => {
    if (!verifiedFactor) return;
    platformAlert('Отключить 2FA?', 'Аккаунт останется защищён паролем, но дополнительный код больше не будет запрашиваться.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Отключить', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
          if (error) throw error;
          setVerifiedFactor(null);
          platformAlert('2FA отключена', 'Дополнительная защита аккаунта отключена.');
        } catch (error: any) {
          platformAlert('Ошибка', error?.message || 'Не удалось отключить 2FA.');
        } finally {
          setBusy(false);
        }
      } },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Двухфакторная защита</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View> : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.heroIcon, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name={verifiedFactor ? 'shield-checkmark' : 'shield-outline'} size={32} color={colors.primary} />
            </View>
            <Text style={[styles.heroTitle, { color: colors.text }]}>{verifiedFactor ? '2FA включена' : 'Защитите аккаунт'}</Text>
            <Text style={[styles.heroText, { color: colors.textSecondary }]}>Используйте приложение-аутентификатор, чтобы защитить вход даже при утечке пароля.</Text>
          </View>

          {verifiedFactor ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.statusRow}>
                <Ionicons name="checkmark-circle" size={22} color="#00B894" />
              <Text style={[styles.statusText, { color: colors.text }]}>Приложение-аутентификатор подключено</Text>
              </View>
              <Text style={[styles.muted, { color: colors.textSecondary }]}>{verifiedFactor.name || 'TOTP-аутентификатор'}</Text>
              <Pressable onPress={disableTwoFactor} disabled={busy} style={[styles.dangerButton, { borderColor: '#E17055' }]}>
                <Text style={[styles.dangerText, { color: '#E17055' }]}>Отключить 2FA</Text>
              </Pressable>
            </View>
          ) : enrollment ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>1. Отсканируйте QR-код</Text>
              <View style={styles.qrWrap}>
                <Image source={{ uri: `data:image/svg+xml;utf8,${encodeURIComponent(enrollment.qrCode)}` }} style={styles.qr} />
              </View>
              <Text style={[styles.secretLabel, { color: colors.textSecondary }]}>Если сканирование недоступно, введите этот ключ вручную:</Text>
              <Text selectable style={[styles.secret, { color: colors.primary, backgroundColor: colors.surfaceSecondary }]}>{enrollment.secret}</Text>
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: Layout.spacing.lg }]}>2. Введите код из приложения</Text>
              <AppTextInput label="Код подтверждения" icon="keypad-outline" placeholder="123456" value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} />
              <AppButton title="Подтвердить и включить" onPress={verifyEnrollment} loading={busy} disabled={code.length !== 6} icon="checkmark-circle-outline" />
              <Pressable onPress={() => setEnrollment(null)} style={styles.cancelLink}><Text style={[styles.cancelText, { color: colors.textSecondary }]}>Отмена</Text></Pressable>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Как это работает</Text>
              <Text style={[styles.muted, { color: colors.textSecondary }]}>После включения при входе понадобится одноразовый код из Google Authenticator, 1Password или другого совместимого приложения.</Text>
              <AppButton title="Настроить 2FA" onPress={startEnrollment} loading={busy} icon="shield-checkmark-outline" />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Layout.spacing.lg, paddingBottom: Layout.spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: Layout.spacing.xs, minWidth: 76 },
  backText: { fontSize: Layout.fontSize.md },
  title: { fontSize: Layout.fontSize.lg, fontWeight: Layout.fontWeight.semibold },
  headerSpacer: { minWidth: 76 },
  content: { padding: Layout.spacing.lg, gap: Layout.spacing.lg, maxWidth: 560, width: '100%', alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', padding: Layout.spacing['2xl'], borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.card },
  heroIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: Layout.spacing.md },
  heroTitle: { fontSize: Layout.fontSize.xl, fontWeight: Layout.fontWeight.bold },
  heroText: { textAlign: 'center', lineHeight: 21, marginTop: Layout.spacing.sm },
  card: { padding: Layout.spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.card },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: Layout.spacing.sm },
  statusText: { flex: 1, fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold },
  muted: { fontSize: Layout.fontSize.sm, lineHeight: 20, marginTop: Layout.spacing.sm },
  dangerButton: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.button, padding: Layout.spacing.md, alignItems: 'center', marginTop: Layout.spacing.lg },
  dangerText: { fontWeight: Layout.fontWeight.semibold },
  sectionTitle: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold, marginBottom: Layout.spacing.md },
  qrWrap: { alignItems: 'center', padding: Layout.spacing.md, backgroundColor: '#FFF', borderRadius: Layout.radius.md },
  qr: { width: 220, height: 220 },
  secretLabel: { fontSize: Layout.fontSize.sm, lineHeight: 20, marginTop: Layout.spacing.lg },
  secret: { fontFamily: 'SpaceMono', fontSize: 13, padding: Layout.spacing.md, borderRadius: Layout.radius.sm, marginTop: Layout.spacing.sm },
  cancelLink: { alignItems: 'center', padding: Layout.spacing.md },
  cancelText: { fontSize: Layout.fontSize.md },
});

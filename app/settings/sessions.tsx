import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';

export default function SessionsScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState<string>('');
  const [lastSignIn, setLastSignIn] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email || '');
      setLastSignIn(data.session?.user.last_sign_in_at || null);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const revokeOthers = () => {
    platformAlert('Завершить другие сессии?', 'На других устройствах потребуется войти заново.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Завершить', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.auth.signOut({ scope: 'others' });
          if (error) throw error;
          platformAlert('Готово', 'Все остальные сессии завершены.');
        } catch (error: any) {
          platformAlert('Ошибка', error?.message || 'Не удалось завершить другие сессии.');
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
        <Text style={[styles.title, { color: colors.text }]}>Активные сессии</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View> : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.sectionTitle, { color: colors.primary }]}>ЭТО УСТРОЙСТВО</Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.deviceIcon, { backgroundColor: colors.primary + '20' }]}><Ionicons name={Platform.OS === 'web' ? 'globe-outline' : 'phone-portrait-outline'} size={24} color={colors.primary} /></View>
            <View style={styles.info}>
              <Text style={[styles.deviceName, { color: colors.text }]}>{Platform.OS === 'web' ? 'Web-браузер' : 'Мобильное устройство'}</Text>
              <Text style={[styles.deviceMeta, { color: colors.textSecondary }]}>{email}</Text>
              <Text style={[styles.deviceMeta, { color: colors.textTertiary }]}>{lastSignIn ? `Последний вход: ${new Date(lastSignIn).toLocaleString()}` : 'Текущая сессия'}</Text>
            </View>
            <View style={[styles.currentBadge, { backgroundColor: '#00B89420' }]}><Text style={[styles.currentText, { color: '#00B894' }]}>Текущая</Text></View>
          </View>

          <View style={[styles.notice, { backgroundColor: colors.surfaceSecondary }]}>
            <Ionicons name="information-circle-outline" size={20} color={colors.textSecondary} />
            <Text style={[styles.noticeText, { color: colors.textSecondary }]}>Список устройств управляется Supabase Auth. Здесь можно мгновенно завершить все остальные входы, не затрагивая это устройство.</Text>
          </View>
          <Pressable style={[styles.revokeButton, { borderColor: '#E17055' }]} onPress={revokeOthers} disabled={busy}>
            {busy ? <ActivityIndicator color="#E17055" /> : <><Ionicons name="log-out-outline" size={20} color="#E17055" /><Text style={[styles.revokeText, { color: '#E17055' }]}>Завершить все остальные сессии</Text></>}
          </Pressable>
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
  sectionTitle: { fontSize: Layout.fontSize.sm, fontWeight: Layout.fontWeight.semibold, letterSpacing: 0.5 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.card, padding: Layout.spacing.lg, flexDirection: 'row', alignItems: 'center' },
  deviceIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginRight: Layout.spacing.md },
  info: { flex: 1 },
  deviceName: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold },
  deviceMeta: { fontSize: Layout.fontSize.sm, marginTop: Layout.spacing.xs },
  currentBadge: { paddingHorizontal: Layout.spacing.sm, paddingVertical: Layout.spacing.xs, borderRadius: Layout.radius.chip },
  currentText: { fontSize: 11, fontWeight: Layout.fontWeight.semibold },
  notice: { flexDirection: 'row', gap: Layout.spacing.sm, padding: Layout.spacing.md, borderRadius: Layout.radius.md },
  noticeText: { flex: 1, fontSize: Layout.fontSize.sm, lineHeight: 20 },
  revokeButton: { minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.button, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: Layout.spacing.sm },
  revokeText: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold },
});

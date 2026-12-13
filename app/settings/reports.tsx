import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

interface ReportRow {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  reported_user_id: string | null;
  message_id: string | null;
}

const REASON_LABELS: Record<string, string> = {
  spam: 'Спам или реклама',
  harassment: 'Травля или угрозы',
  illegal: 'Незаконный контент',
  copyright: 'Авторские права',
  other: 'Другое',
};

const STATUS_LABELS: Record<string, string> = {
  open: 'На рассмотрении',
  reviewing: 'Проверяется',
  resolved: 'Обработана',
  dismissed: 'Отклонена',
};

export default function MyReportsScreen() {
  const { colors } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!user) return;
      setLoading(true);
      try {
        const { data, error: fetchError } = await supabase
          .from('user_reports')
          .select('id, reason, details, status, created_at, reported_user_id, message_id')
          .eq('reporter_id', user.id)
          .order('created_at', { ascending: false })
          .limit(50);
        if (fetchError) throw fetchError;
        if (!cancelled) setRows((data || []) as ReportRow[]);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Не удалось загрузить жалобы.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Мои жалобы</Text>
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
        ) : error ? (
          <Text style={{ color: '#EF4444', textAlign: 'center', marginTop: 20 }}>{error}</Text>
        ) : rows.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="shield-checkmark-outline" size={42} color={colors.textTertiary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Вы ещё не отправляли жалобы.
            </Text>
          </View>
        ) : (
          rows.map((row) => (
            <View key={row.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.cardHeader}>
                <Text style={[styles.reason, { color: colors.text }]}>
                  {REASON_LABELS[row.reason] || row.reason}
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor:
                        row.status === 'resolved'
                          ? colors.success + '20'
                          : row.status === 'dismissed'
                            ? colors.textTertiary + '20'
                            : colors.primary + '20',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color:
                          row.status === 'resolved'
                            ? colors.success
                            : row.status === 'dismissed'
                              ? colors.textTertiary
                              : colors.primary,
                      },
                    ]}
                  >
                    {STATUS_LABELS[row.status] || row.status}
                  </Text>
                </View>
              </View>
              {row.details ? (
                <Text style={[styles.details, { color: colors.textSecondary }]} numberOfLines={3}>
                  {row.details}
                </Text>
              ) : null}
              <Text style={[styles.meta, { color: colors.textTertiary }]}>
                {new Date(row.created_at).toLocaleString('ru-RU')}
                {row.message_id ? ' · сообщение' : row.reported_user_id ? ' · пользователь' : ''}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: Layout.fontWeight.semibold },
  content: { padding: Layout.spacing.lg, paddingBottom: Layout.spacing.xl * 2 },
  empty: { alignItems: 'center', gap: 10, marginTop: 40 },
  emptyText: { fontSize: 13 },
  card: {
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
    gap: 6,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reason: { flex: 1, fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  statusPill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  statusText: { fontSize: 10, fontWeight: Layout.fontWeight.semibold },
  details: { fontSize: 12, lineHeight: 17 },
  meta: { fontSize: 10 },
});

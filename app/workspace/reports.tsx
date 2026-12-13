import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';
import { useAuthStore } from '@/store/useAuthStore';
import { useOrgStore } from '@/store/useOrgStore';

type WorkspaceRole = 'owner' | 'admin' | 'member' | 'guest';
type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

interface ProfileRef {
  id: string;
  username: string | null;
  full_name: string | null;
}

interface ReportRow {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  chat_id: string | null;
  message_id: string | null;
  reporter: ProfileRef | null;
  reported: ProfileRef | null;
}

const REASON_LABELS: Record<string, string> = {
  spam: 'Спам или реклама',
  harassment: 'Травля или угрозы',
  illegal: 'Незаконный контент',
  copyright: 'Авторские права',
  other: 'Другое',
};

const STATUS_LABELS: Record<ReportStatus, string> = {
  open: 'Открыта',
  reviewing: 'Проверяется',
  resolved: 'Обработана',
  dismissed: 'Отклонена',
};

const STATUS_ORDER: ReportStatus[] = ['open', 'reviewing', 'resolved', 'dismissed'];

function normalizeProfile(value: any): ProfileRef | null {
  const item = Array.isArray(value) ? value[0] : value;
  if (!item?.id) return null;
  return {
    id: item.id,
    username: item.username ?? null,
    full_name: item.full_name ?? null,
  };
}

function profileName(profile: ProfileRef | null): string {
  if (!profile) return 'Пользователь';
  return profile.full_name?.trim() || profile.username?.trim() || 'Пользователь';
}

function formatReportDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU');
}

export default function WorkspaceReportsScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const user = useAuthStore((state) => state.user);
  const workspaces = useOrgStore((state) => state.workspaces);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const workspaceId = typeof params.id === 'string' ? params.id : activeWorkspaceId || '';
  const workspaceFromStore = workspaces.find((workspace) => workspace.id === workspaceId);

  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const isAdmin = role === 'owner' || role === 'admin';

  useEffect(() => {
    let cancelled = false;
    const resolveRole = async () => {
      if (!workspaceId) {
        setRole(null);
        setRoleLoading(false);
        return;
      }
      if (!user) {
        setRole(null);
        setRoleLoading(false);
        return;
      }

      setRoleLoading(true);
      try {
        const { data, error } = await supabase
          .from('workspace_members')
          .select('role')
          .eq('workspace_id', workspaceId)
          .eq('user_id', user.id)
          .maybeSingle();
        if (cancelled) return;
        if (data?.role) {
          setRole(data.role as WorkspaceRole);
        } else if (error) {
          if (__DEV__) console.warn('[WorkspaceReports] Role lookup failed:', error);
          setRole(workspaceFromStore?.role ?? null);
        } else {
          setRole(null);
        }
      } catch (error) {
        if (cancelled) return;
        if (__DEV__) console.warn('[WorkspaceReports] Role lookup failed:', error);
        setRole(workspaceFromStore?.role ?? null);
      } finally {
        if (!cancelled) setRoleLoading(false);
      }
    };
    void resolveRole();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, user?.id, workspaceFromStore?.role]);

  const loadReports = useCallback(async () => {
    if (!workspaceId) return;
    setReportsLoading(true);
    setReportsError(null);
    try {
      const { data, error } = await supabase
        .from('user_reports')
        .select(
          'id, reason, details, status, created_at, reviewed_at, reviewed_by, chat_id, message_id, ' +
            'reporter:profiles!user_reports_reporter_id_fkey(id, username, full_name), ' +
            'reported:profiles!user_reports_reported_user_id_fkey(id, username, full_name)',
        )
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;

      setReports(
        ((data || []) as any[]).map((row) => ({
          id: row.id,
          reason: row.reason,
          details: row.details ?? null,
          status: row.status,
          created_at: row.created_at,
          reviewed_at: row.reviewed_at ?? null,
          reviewed_by: row.reviewed_by ?? null,
          chat_id: row.chat_id ?? null,
          message_id: row.message_id ?? null,
          reporter: normalizeProfile(row.reporter),
          reported: normalizeProfile(row.reported),
        })),
      );
    } catch (error: any) {
      setReports([]);
      setReportsError(error?.message || 'Не удалось загрузить жалобы.');
    } finally {
      setReportsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (!isAdmin) {
      setReports([]);
      setReportsError(null);
      setReportsLoading(false);
      return;
    }
    void loadReports();
  }, [isAdmin, loadReports]);

  const updateStatus = async (row: ReportRow, status: ReportStatus) => {
    if (updatingId || row.status === status) return;
    setUpdatingId(row.id);
    try {
      const { error } = await supabase.rpc('update_report_status', {
        p_report_id: row.id,
        p_status: status,
      });
      if (error) throw error;
      setReports((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
                ...item,
                status,
                reviewed_at: status === 'open' ? null : new Date().toISOString(),
              }
            : item,
        ),
      );
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось изменить статус жалобы.');
    } finally {
      setUpdatingId(null);
    }
  };

  const renderBody = () => {
    if (roleLoading) {
      return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
    }
    if (!workspaceId) {
      return (
        <View style={styles.stateBox}>
          <Ionicons name="business-outline" size={44} color={colors.textTertiary} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Workspace не выбран</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            Откройте настройки рабочего пространства и попробуйте снова.
          </Text>
        </View>
      );
    }
    if (!user || !isAdmin) {
      return (
        <View style={styles.stateBox}>
          <Ionicons name="lock-closed-outline" size={44} color={colors.textTertiary} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Недостаточно прав</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            Очередь жалоб доступна только владельцу и админам рабочего пространства.
          </Text>
        </View>
      );
    }
    if (reportsLoading) {
      return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
    }
    if (reportsError) {
      return (
        <View style={styles.stateBox}>
          <Ionicons name="alert-circle-outline" size={44} color="#EF4444" />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Ошибка загрузки</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>{reportsError}</Text>
          <Pressable
            style={[styles.retryBtn, { borderColor: colors.border }]}
            onPress={() => void loadReports()}
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>Повторить</Text>
          </Pressable>
        </View>
      );
    }
    if (reports.length === 0) {
      return (
        <View style={styles.stateBox}>
          <Ionicons name="shield-checkmark-outline" size={44} color={colors.textTertiary} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Жалоб пока нет</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            Новые жалобы участников появятся здесь.
          </Text>
        </View>
      );
    }

    return reports.map((row) => {
      const busy = updatingId === row.id;
      return (
        <View
          key={row.id}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={styles.cardHeader}>
            <Ionicons name="flag-outline" size={16} color={colors.textSecondary} />
            <Text style={[styles.reason, { color: colors.text }]} numberOfLines={1}>
              {REASON_LABELS[row.reason] || row.reason}
            </Text>
            <Text style={[styles.date, { color: colors.textTertiary }]}>
              {formatReportDate(row.created_at)}
            </Text>
          </View>

          <Text style={[styles.people, { color: colors.textSecondary }]} numberOfLines={1}>
            {profileName(row.reporter)} → {profileName(row.reported)}
          </Text>

          {row.details ? (
            <Text style={[styles.details, { color: colors.textSecondary }]} numberOfLines={3}>
              {row.details}
            </Text>
          ) : null}

          <Text style={[styles.meta, { color: colors.textTertiary }]}>
            {row.message_id ? 'Сообщение' : row.chat_id ? 'Чат' : 'Пользователь'}
            {row.reviewed_at ? ` · рассмотрено ${formatReportDate(row.reviewed_at)}` : ''}
          </Text>

          <View style={styles.statusRow}>
            {STATUS_ORDER.map((status) => {
              const active = row.status === status;
              return (
                <Pressable
                  key={status}
                  disabled={busy}
                  onPress={() => void updateStatus(row, status)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled: busy }}
                  style={[
                    styles.statusChip,
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primary + '18' : 'transparent',
                      opacity: busy && !active ? 0.45 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusChipText,
                      { color: active ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    {STATUS_LABELS[status]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
      >
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.headerBtn}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Жалобы</Text>
        <Pressable
          onPress={() => void loadReports()}
          hitSlop={12}
          style={[styles.headerBtn, { opacity: isAdmin && !reportsLoading ? 1 : 0 }]}
          disabled={!isAdmin || reportsLoading}
          accessibilityLabel="Обновить список жалоб"
        >
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>{renderBody()}</ScrollView>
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
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: Layout.fontWeight.semibold,
  },
  content: { padding: Layout.spacing.lg, paddingBottom: Layout.spacing.xl * 2 },
  stateBox: { alignItems: 'center', gap: 8, marginTop: 40, paddingHorizontal: Layout.spacing.lg },
  stateTitle: { fontSize: 16, fontWeight: Layout.fontWeight.semibold },
  stateText: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  retryBtn: {
    marginTop: Layout.spacing.sm,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 20,
    paddingVertical: 9,
  },
  retryText: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  card: {
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
    gap: 6,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reason: { flex: 1, fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  date: { fontSize: 10 },
  people: { fontSize: 12 },
  details: { fontSize: 12, lineHeight: 17 },
  meta: { fontSize: 10 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  statusChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statusChipText: { fontSize: 10, fontWeight: Layout.fontWeight.semibold },
});

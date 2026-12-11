import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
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
import { useOrgStore } from '@/store/useOrgStore';
import { useBillingStore, type WorkspaceBilling } from '@/store/useBillingStore';

// Legacy boards only use Kanban/Review/Project. Anything explicitly marked as
// finished (done-like) is subtracted from the active task count.
const DONE_TASK_STATUSES = ['done', 'completed', 'closed', 'resolved'];

interface AnalyticsSnapshot {
  members: number;
  projects: number;
  tasks: number;
  tasksCompleted: number;
  openReports: number;
  createdAt: string | null;
}

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

function formatLongDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

function MetricCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: IoniconName;
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.metricCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={[styles.metricIcon, { backgroundColor: colors.surfaceSecondary }]}>
        <Ionicons name={icon} size={18} color={tone || colors.primary} />
      </View>
      <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>{label}</Text>
      {hint ? <Text style={[styles.metricHint, { color: colors.textTertiary }]}>{hint}</Text> : null}
    </View>
  );
}

export default function WorkspaceAnalyticsScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const workspaces = useOrgStore((state) => state.workspaces);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const fetchWorkspaces = useOrgStore((state) => state.fetchWorkspaces);
  const fetchBilling = useBillingStore((state) => state.fetchBilling);

  const workspaceId =
    typeof params.id === 'string' && params.id ? params.id : activeWorkspaceId || '';
  const workspace = workspaces.find((item) => item.id === workspaceId);
  const isAdmin = workspace?.role === 'owner' || workspace?.role === 'admin';

  const [resolvingRole, setResolvingRole] = useState(Boolean(workspaceId) && !workspace);
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot | null>(null);
  const [plan, setPlan] = useState<WorkspaceBilling | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId || workspace) {
      setResolvingRole(false);
      return;
    }
    let cancelled = false;
    setResolvingRole(true);
    void fetchWorkspaces().finally(() => {
      if (!cancelled) setResolvingRole(false);
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, workspace, fetchWorkspaces]);

  useEffect(() => {
    setSnapshot(null);
    setPlan(null);
    setError(null);
    setBillingError(null);
  }, [workspaceId]);

  const load = useCallback(async () => {
    if (!workspaceId || !isAdmin) return;
    setIsLoading(true);
    setError(null);
    setBillingError(null);
    try {
      const [
        membersResult,
        projectsResult,
        tasksResult,
        completedTasksResult,
        reportsResult,
        workspaceResult,
        billingResult,
      ] = await Promise.all([
        supabase
          .from('workspace_members')
          .select('user_id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId),
        supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId),
        supabase
          .from('tasks')
          .select('id, projects!inner(workspace_id)', { count: 'exact', head: true })
          .eq('projects.workspace_id', workspaceId),
        supabase
          .from('tasks')
          .select('id, projects!inner(workspace_id)', { count: 'exact', head: true })
          .eq('projects.workspace_id', workspaceId)
          .in('status', DONE_TASK_STATUSES),
        supabase
          .from('user_reports')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId)
          .eq('status', 'open'),
        supabase.from('workspaces').select('created_at').eq('id', workspaceId).maybeSingle(),
        fetchBilling(workspaceId),
      ]);

      const failure =
        membersResult.error ||
        projectsResult.error ||
        tasksResult.error ||
        completedTasksResult.error ||
        reportsResult.error ||
        workspaceResult.error;
      if (failure) throw failure;

      setSnapshot({
        members: membersResult.count ?? 0,
        projects: projectsResult.count ?? 0,
        tasks: tasksResult.count ?? 0,
        tasksCompleted: completedTasksResult.count ?? 0,
        openReports: reportsResult.count ?? 0,
        createdAt: workspaceResult.data?.created_at ?? null,
      });
      setPlan(billingResult);
      if (!billingResult) {
        setBillingError(
          useBillingStore.getState().error || 'Не удалось загрузить данные тарифа.',
        );
      }
    } catch (loadError: any) {
      setError(loadError?.message || 'Не удалось загрузить аналитику.');
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId, isAdmin, fetchBilling]);

  useEffect(() => {
    if (!isAdmin) {
      setSnapshot(null);
      setPlan(null);
      setError(null);
      setBillingError(null);
      setIsLoading(false);
      return;
    }
    void load();
  }, [isAdmin, load]);

  const tasksActive = snapshot ? Math.max(0, snapshot.tasks - snapshot.tasksCompleted) : 0;
  const aiUsed = plan?.usage?.ai_actions ?? 0;
  const aiLimit = plan?.limits?.ai_actions ?? 0;
  const aiPercent = aiLimit > 0 ? Math.min(100, (aiUsed / aiLimit) * 100) : 0;
  const refreshEnabled = Boolean(workspaceId) && isAdmin && !resolvingRole;

  const renderState = (
    icon: IoniconName,
    title: string,
    text: string,
    tone?: string,
    retry?: () => void,
  ) => (
    <View style={styles.stateBox}>
      <Ionicons name={icon} size={44} color={tone || colors.textTertiary} />
      <Text style={[styles.stateTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.stateText, { color: colors.textSecondary }]}>{text}</Text>
      {retry ? (
        <Pressable
          style={[styles.retryBtn, { borderColor: colors.border }]}
          onPress={retry}
          accessibilityRole="button"
        >
          <Text style={[styles.retryText, { color: colors.primary }]}>Повторить</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const renderBody = () => {
    if (!workspaceId) {
      return renderState(
        'business-outline',
        'Workspace не выбран',
        'Откройте настройки рабочего пространства и перейдите в аналитику оттуда.',
      );
    }
    if (resolvingRole) {
      return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
    }
    if (!workspace) {
      return renderState(
        'lock-closed-outline',
        'Workspace недоступен',
        'Вы не являетесь участником этого рабочего пространства.',
      );
    }
    if (!isAdmin) {
      return renderState(
        'lock-closed-outline',
        'Недостаточно прав',
        'Аналитика доступна только владельцу и админам рабочего пространства.',
      );
    }
    if (isLoading && !snapshot) {
      return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
    }
    if (error && !snapshot) {
      return renderState(
        'alert-circle-outline',
        'Ошибка загрузки',
        error,
        colors.error,
        () => void load(),
      );
    }
    if (!snapshot) {
      return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
    }

    return (
      <>
        <View style={styles.titleBlock}>
          <Text style={[styles.workspaceName, { color: colors.text }]} numberOfLines={1}>
            {workspace.name}
          </Text>
          <Text style={[styles.caption, { color: colors.textSecondary }]}>
            Сводка по workspace. Обновляется по запросу.
          </Text>
        </View>

        {error ? (
          <View style={[styles.errorBanner, { borderColor: colors.error }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
            <Text style={[styles.errorBannerText, { color: colors.error }]}>
              Не удалось обновить данные: {error}
            </Text>
          </View>
        ) : null}

        <Text style={[styles.sectionTitle, { color: colors.text }]}>Обзор</Text>
        <View style={styles.grid}>
          <MetricCard icon="people-outline" label="Участники" value={String(snapshot.members)} />
          <MetricCard icon="folder-open-outline" label="Проекты" value={String(snapshot.projects)} />
          <MetricCard
            icon="checkbox-outline"
            label="Задачи"
            value={String(snapshot.tasks)}
            hint={`Активные: ${tasksActive} · Завершено: ${snapshot.tasksCompleted}`}
          />
          <MetricCard
            icon="flag-outline"
            label="Открытые жалобы"
            value={String(snapshot.openReports)}
            tone={snapshot.openReports > 0 ? colors.error : colors.primary}
          />
        </View>

        {snapshot.projects === 0 && snapshot.tasks === 0 ? (
          <Text style={[styles.emptyHint, { color: colors.textTertiary }]}>
            В workspace пока нет проектов и задач — метрики заполнятся автоматически, когда они появятся.
          </Text>
        ) : null}

        <Text style={[styles.sectionTitle, { color: colors.text }]}>Тариф и использование</Text>
        <View style={[styles.planCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.planHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.planLabel, { color: colors.textSecondary }]}>Текущий план</Text>
              <Text style={[styles.planName, { color: colors.text }]} numberOfLines={1}>
                {plan?.planName || '—'}
              </Text>
              <Text style={[styles.planPrice, { color: colors.textSecondary }]}>
                {plan
                  ? plan.priceMonthly
                    ? `$${plan.priceMonthly} / участник / мес`
                    : 'Бесплатно'
                  : 'Данные тарифа недоступны'}
              </Text>
            </View>
            {plan ? (
              <View style={[styles.statusPill, { backgroundColor: colors.primary + '18' }]}>
                <Text style={[styles.statusText, { color: colors.primary }]}>{plan.status}</Text>
              </View>
            ) : null}
          </View>

          {plan ? (
            <View style={styles.usageBlock}>
              <View style={styles.usageHeader}>
                <Text style={[styles.usageLabel, { color: colors.text }]}>AI-действия</Text>
                <Text style={[styles.usageValue, { color: colors.textSecondary }]}>
                  {aiUsed} / {aiLimit > 0 ? aiLimit : '—'}
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSecondary }]}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: colors.primary, width: `${aiPercent}%` },
                  ]}
                />
              </View>
            </View>
          ) : (
            <Text style={[styles.billingError, { color: colors.error }]}>
              {billingError || 'Не удалось загрузить данные тарифа.'}
            </Text>
          )}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.text }]}>О workspace</Text>
        <View style={[styles.metaCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.metaIcon, { backgroundColor: colors.surfaceSecondary }]}>
            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.metaLabel, { color: colors.textSecondary }]}>Создан</Text>
            <Text style={[styles.metaValue, { color: colors.text }]}>
              {formatLongDate(snapshot.createdAt)}
            </Text>
          </View>
        </View>

        <Text style={[styles.footnote, { color: colors.textTertiary }]}>
          Учитываются только данные, доступные вашей роли. Счётчики возвращает сервер Supabase с учётом RLS.
        </Text>
      </>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.headerBtn}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Аналитика</Text>
        <Pressable
          onPress={() => void load()}
          hitSlop={12}
          style={[styles.headerBtn, { opacity: refreshEnabled && !isLoading ? 1 : 0 }]}
          disabled={!refreshEnabled || isLoading}
          accessibilityRole="button"
          accessibilityLabel="Обновить аналитику"
        >
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          refreshEnabled ? (
            <RefreshControl
              refreshing={isLoading}
              onRefresh={() => void load()}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor={colors.surface}
            />
          ) : undefined
        }
      >
        {renderBody()}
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
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: Layout.fontWeight.semibold },
  content: { padding: Layout.spacing.lg, paddingBottom: Layout.spacing.xl * 2, gap: Layout.spacing.md },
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
  titleBlock: { gap: 2 },
  workspaceName: { fontSize: 20, fontWeight: Layout.fontWeight.bold },
  caption: { fontSize: 12 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    padding: 10,
  },
  errorBannerText: { flex: 1, fontSize: 12, lineHeight: 17 },
  sectionTitle: { fontSize: 16, fontWeight: Layout.fontWeight.bold, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.md,
    gap: 2,
  },
  metricIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  metricValue: { fontSize: 26, fontWeight: Layout.fontWeight.bold },
  metricLabel: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  metricHint: { fontSize: 10, lineHeight: 14, marginTop: 2 },
  emptyHint: { fontSize: 11, lineHeight: 16 },
  planCard: {
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.lg,
    gap: Layout.spacing.md,
  },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planLabel: { fontSize: 12 },
  planName: { fontSize: 24, fontWeight: Layout.fontWeight.bold, marginTop: 2 },
  planPrice: { fontSize: 13, marginTop: 4 },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 11, fontWeight: Layout.fontWeight.semibold },
  usageBlock: { gap: 6 },
  usageHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  usageLabel: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  usageValue: { fontSize: 12 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  billingError: { fontSize: 12, lineHeight: 17 },
  metaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.md,
  },
  metaIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaLabel: { fontSize: 11 },
  metaValue: { fontSize: 14, fontWeight: Layout.fontWeight.semibold, marginTop: 1 },
  footnote: { fontSize: 11, lineHeight: 16, marginTop: Layout.spacing.sm },
});

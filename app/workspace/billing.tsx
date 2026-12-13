import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';
import { useOrgStore } from '@/store/useOrgStore';
import { useBillingStore } from '@/store/useBillingStore';

interface PlanRow {
  id: string;
  name: string;
  price_monthly: number;
  limits: Record<string, number>;
  features: string[];
}

export default function WorkspaceBillingScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string; checkout?: string }>();
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const workspaces = useOrgStore((state) => state.workspaces);
  const fetchWorkspaces = useOrgStore((state) => state.fetchWorkspaces);
  const workspaceId = typeof params.id === 'string' ? params.id : activeWorkspaceId || '';
  const activeWorkspace = workspaces.find((workspace) => workspace.id === workspaceId);
  const canManageBilling =
    Boolean(activeWorkspace) &&
    (activeWorkspace?.role === 'owner' || activeWorkspace?.role === 'admin');
  const { billing, isLoading, error, fetchBilling, startCheckout, openBillingPortal } = useBillingStore();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [checkoutPlanId, setCheckoutPlanId] = useState<string | null>(null);
  const [storageUsage, setStorageUsage] = useState<{ used: number; limit: number } | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const awaitingCheckoutReturn = useRef(false);
  const awaitingPortalReturn = useRef(false);
  const checkoutNoticeShown = useRef(false);

  useEffect(() => {
    void fetchWorkspaces();
  }, [fetchWorkspaces]);

  useEffect(() => {
    if (!workspaceId) return;
    void fetchBilling(workspaceId);
  }, [workspaceId, fetchBilling]);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void supabase
      .rpc('get_workspace_storage_usage', { p_workspace_id: workspaceId })
      .then(({ data }) => {
        if (cancelled) return;
        const row = Array.isArray(data) ? data[0] : data;
        if (!row) return;
        setStorageUsage({
          used: Number(row.used_bytes) || 0,
          limit: Number(row.limit_bytes) || 0,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (awaitingCheckoutReturn.current) {
        awaitingCheckoutReturn.current = false;
        if (workspaceId) void fetchBilling(workspaceId);
        return;
      }
      if (awaitingPortalReturn.current) {
        awaitingPortalReturn.current = false;
        if (workspaceId) void fetchBilling(workspaceId);
      }
    });
    return () => subscription.remove();
  }, [workspaceId, fetchBilling]);

  useEffect(() => {
    if (params.checkout !== 'success' || checkoutNoticeShown.current) return;
    checkoutNoticeShown.current = true;

    void (async () => {
      const refreshed = workspaceId ? await fetchBilling(workspaceId) : null;
      const confirmed = refreshed?.status === 'active' || refreshed?.status === 'trialing';
      platformAlert(
        'Оплата',
        confirmed
          ? `Подписка подтверждена: ${refreshed?.planName || 'платный план'}.`
          : 'Вернулись со страницы оплаты. Ждём подтверждение платёжного провайдера — обновите экран через несколько секунд.',
      );
    })();
  }, [params.checkout, workspaceId, fetchBilling]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('plans')
      .select('id, name, price_monthly, limits, features')
      .order('sort_order', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        setPlans((data || []) as PlanRow[]);
        setPlansLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const requestPlan = async (plan: PlanRow) => {
    if (!canManageBilling) {
      platformAlert('Недостаточно прав', 'Менять тариф может только владелец или админ workspace.');
      return;
    }
    if (!workspaceId) {
      platformAlert('Тариф', 'Не выбран активный workspace.');
      return;
    }
    if (plan.id === 'free') {
      platformAlert(
        plan.name,
        'Переход на Free выполняется через отмену платной подписки в разделе «Управлять подпиской».',
      );
      return;
    }
    if (checkoutPlanId) return;

    setCheckoutPlanId(plan.id);
    try {
      const result = await startCheckout(workspaceId, plan.id);
      if (result.url) {
        awaitingCheckoutReturn.current = true;
        try {
          await Linking.openURL(result.url);
        } catch {
          awaitingCheckoutReturn.current = false;
          platformAlert('Оплата', 'Не удалось открыть страницу оплаты.');
        }
        return;
      }
      if (result.notConfigured) {
        platformAlert(
          'Оплата недоступна',
          'Платёжный провайдер не настроен на сервере. Оплата появится после настройки Stripe; списаний сейчас не происходит.',
        );
        return;
      }
      platformAlert(
        'Оплата недоступна',
        result.error || 'Не удалось начать оформление подписки. Попробуйте позже.',
      );
    } finally {
      setCheckoutPlanId(null);
    }
  };

  const openPortal = async () => {
    if (!canManageBilling) {
      platformAlert('Недостаточно прав', 'Управлять подпиской может только владелец или админ workspace.');
      return;
    }
    if (!workspaceId) {
      platformAlert('Тариф', 'Не выбран активный workspace.');
      return;
    }
    if (portalLoading) return;

    setPortalLoading(true);
    try {
      const result = await openBillingPortal(workspaceId);
      if (result.url) {
        awaitingPortalReturn.current = true;
        try {
          await Linking.openURL(result.url);
        } catch {
          awaitingPortalReturn.current = false;
          platformAlert('Подписка', 'Не удалось открыть управление подпиской.');
        }
        return;
      }
      if (result.notConfigured) {
        platformAlert(
          'Управление подпиской недоступно',
          'Платёжный провайдер не настроен на сервере. Управление подпиской станет доступно после настройки Stripe.',
        );
        return;
      }
      if (result.error === 'No billing customer for this workspace') {
        platformAlert(
          'Управление подпиской недоступно',
          'Для этого workspace ещё нет платёжного клиента. Сначала оформите платную подписку.',
        );
        return;
      }
      platformAlert(
        'Управление подпиской недоступно',
        result.error || 'Не удалось открыть управление подпиской. Попробуйте позже.',
      );
    } finally {
      setPortalLoading(false);
    }
  };

  const aiUsed = billing?.usage?.ai_actions || 0;
  const aiLimit = billing?.limits?.ai_actions || 0;
  const storageUsed = storageUsage?.used || 0;
  const storageLimit = storageUsage?.limit ?? -1;
  const storagePercent = storageLimit > 0
    ? Math.min(100, (storageUsed / storageLimit) * 100)
    : 0;
  const formatStorage = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 МБ';
    if (bytes >= 1024 ** 3) return `${(bytes / (1024 ** 3)).toFixed(2)} ГБ`;
    return `${Math.max(1, Math.round(bytes / (1024 ** 2)))} МБ`;
  };
  const canOpenPortal =
    canManageBilling &&
    Boolean(billing) &&
    ((billing?.planId || 'free') !== 'free' || (billing?.status || 'active') !== 'active');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Тариф и лимиты</Text>
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {isLoading || plansLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
        ) : error ? (
          <Text style={[styles.error, { color: '#EF4444' }]}>{error}</Text>
        ) : (
          <>
            <View style={[styles.currentCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.currentHeader}>
                <View>
                  <Text style={[styles.currentLabel, { color: colors.textSecondary }]}>Текущий план</Text>
                  <Text style={[styles.currentName, { color: colors.text }]}>{billing?.planName || 'Free'}</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: colors.primary + '18' }]}>
                  <Text style={[styles.statusText, { color: colors.primary }]}>{billing?.status || 'active'}</Text>
                </View>
              </View>
              <Text style={[styles.currentPrice, { color: colors.textSecondary }]}>
                {billing?.priceMonthly ? `$${billing.priceMonthly} / workspace / мес` : 'Бесплатно'}
              </Text>
              {billing?.currentPeriodEnd && (
                <Text style={[styles.period, { color: colors.textTertiary }]}>
                  Оплачен до {new Date(billing.currentPeriodEnd).toLocaleDateString('ru-RU')}
                </Text>
              )}

              <View style={styles.usageBlock}>
                <View style={styles.usageHeader}>
                  <Text style={[styles.usageLabel, { color: colors.text }]}>AI-действия</Text>
                  <Text style={[styles.usageValue, { color: colors.textSecondary }]}>
                    {aiUsed} / {aiLimit}
                  </Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSecondary }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.primary,
                        width: `${Math.min(100, aiLimit ? (aiUsed / aiLimit) * 100 : 0)}%`,
                      },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.usageBlock}>
                <View style={styles.usageHeader}>
                  <Text style={[styles.usageLabel, { color: colors.text }]}>Хранилище</Text>
                  <Text style={[styles.usageValue, { color: colors.textSecondary }]}>
                    {formatStorage(storageUsed)}
                    {storageLimit > 0 ? ` / ${formatStorage(storageLimit)}` : ' / ∞'}
                  </Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSecondary }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: storageLimit > 0 && storagePercent >= 90 ? '#EF4444' : colors.primary,
                        width: `${storagePercent}%`,
                      },
                    ]}
                  />
                </View>
              </View>

              {canOpenPortal && (
                <Pressable
                  onPress={() => {
                    void openPortal();
                  }}
                  disabled={portalLoading}
                  style={[
                    styles.manageBtn,
                    { borderColor: colors.primary, opacity: portalLoading ? 0.6 : 1 },
                  ]}
                >
                  {portalLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={[styles.manageText, { color: colors.primary }]}>Управлять подпиской</Text>
                  )}
                </Pressable>
              )}
            </View>

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Планы</Text>
            {plans.map((plan) => {
              const isCurrent = plan.id === billing?.planId;
              return (
                <View
                  key={plan.id}
                  style={[
                    styles.planCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: isCurrent ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View style={styles.planHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.planName, { color: colors.text }]}>{plan.name}</Text>
                      <Text style={[styles.planPrice, { color: colors.textSecondary }]}>
                        {plan.price_monthly ? `$${plan.price_monthly} / workspace / мес` : 'Бесплатно'}
                      </Text>
                    </View>
                    {isCurrent ? (
                      <View style={[styles.currentPill, { backgroundColor: colors.primary }]}>
                        <Text style={styles.currentPillText}>Текущий</Text>
                      </View>
                    ) : !canManageBilling ? (
                      <Text style={{ color: colors.textTertiary, fontSize: 11 }}>Только админ</Text>
                    ) : (
                      <Pressable
                        style={[
                          styles.requestBtn,
                          {
                            borderColor: colors.primary,
                            opacity: checkoutPlanId && checkoutPlanId !== plan.id ? 0.5 : 1,
                          },
                        ]}
                        onPress={() => {
                          void requestPlan(plan);
                        }}
                        disabled={checkoutPlanId !== null}
                      >
                        {checkoutPlanId === plan.id ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <Text style={[styles.requestText, { color: colors.primary }]}>Запросить</Text>
                        )}
                      </Pressable>
                    )}
                  </View>
                  <View style={{ gap: 6, marginTop: 10 }}>
                    {(plan.features || []).map((feature) => (
                      <View key={feature} style={styles.featureRow}>
                        <Ionicons name="checkmark" size={15} color={colors.success} />
                        <Text style={[styles.featureText, { color: colors.text }]}>{feature}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              );
            })}

            <Text style={[styles.footnote, { color: colors.textTertiary }]}>
              Лимиты применяются к workspace. Оплата проходит через Stripe после настройки серверных ключей. Подписка
              обновляется после подтверждения провайдером (webhook), поэтому сразу после оплаты может понадобиться
              несколько секунд.
            </Text>
          </>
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
  error: { fontSize: 14, textAlign: 'center', marginTop: 20 },
  currentCard: {
    borderWidth: 1,
    borderRadius: Layout.radius.lg,
    padding: Layout.spacing.lg,
  },
  currentHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  currentLabel: { fontSize: 12 },
  currentName: { fontSize: 24, fontWeight: Layout.fontWeight.bold, marginTop: 2 },
  currentPrice: { fontSize: 13, marginTop: 6 },
  period: { fontSize: 11, marginTop: 4 },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 11, fontWeight: Layout.fontWeight.semibold },
  usageBlock: { marginTop: Layout.spacing.lg },
  usageHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  usageLabel: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  usageValue: { fontSize: 12 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  manageBtn: {
    marginTop: Layout.spacing.lg,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manageText: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  sectionTitle: { fontSize: 16, fontWeight: Layout.fontWeight.bold, marginTop: Layout.spacing.xl, marginBottom: Layout.spacing.sm },
  planCard: { borderWidth: 1, borderRadius: Layout.radius.lg, padding: Layout.spacing.lg, marginBottom: Layout.spacing.md },
  planHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planName: { fontSize: 17, fontWeight: Layout.fontWeight.bold },
  planPrice: { fontSize: 12, marginTop: 2 },
  currentPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  currentPillText: { color: '#fff', fontSize: 11, fontWeight: Layout.fontWeight.semibold },
  requestBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  requestText: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  featureText: { fontSize: 13 },
  footnote: { fontSize: 11, lineHeight: 16, marginTop: Layout.spacing.md },
});

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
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
  const params = useLocalSearchParams<{ id?: string }>();
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const workspaceId = typeof params.id === 'string' ? params.id : activeWorkspaceId || '';
  const { billing, isLoading, error, fetchBilling } = useBillingStore();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);

  useEffect(() => {
    if (!workspaceId) return;
    void fetchBilling(workspaceId);
  }, [workspaceId, fetchBilling]);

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

  const requestPlan = (plan: PlanRow) => {
    platformAlert(
      plan.name,
      'Приём платежей подключается через Stripe/локального провайдера. Пока выберите план через поддержку — после подключения оплата появится здесь.',
    );
  };

  const aiUsed = billing?.usage?.ai_actions || 0;
  const aiLimit = billing?.limits?.ai_actions || 0;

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
                {billing?.priceMonthly ? `$${billing.priceMonthly} / участник / мес` : 'Бесплатно'}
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
                        {plan.price_monthly ? `$${plan.price_monthly} / участник / мес` : 'Бесплатно'}
                      </Text>
                    </View>
                    {isCurrent ? (
                      <View style={[styles.currentPill, { backgroundColor: colors.primary }]}>
                        <Text style={styles.currentPillText}>Текущий</Text>
                      </View>
                    ) : (
                      <Pressable
                        style={[styles.requestBtn, { borderColor: colors.primary }]}
                        onPress={() => requestPlan(plan)}
                      >
                        <Text style={[styles.requestText, { color: colors.primary }]}>Запросить</Text>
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
              Лимиты применяются к workspace. Оплата и счета появятся после подключения платёжного провайдера; сейчас это
              подготовленный биллинг-фундамент.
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

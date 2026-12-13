import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { LEGAL_DOCS_READY, LEGAL_LAST_UPDATED, LEGAL_OPERATOR } from '@/constants/Legal';

const items = [
  {
    icon: 'document-text-outline' as const,
    title: 'Условия использования',
    subtitle: 'Правила сервиса и допустимого использования',
    route: '/legal/terms',
  },
  {
    icon: 'shield-checkmark-outline' as const,
    title: 'Политика конфиденциальности',
    subtitle: 'Какие данные обрабатываются и какие у вас права',
    route: '/legal/privacy',
  },
  {
    icon: 'document-lock-outline' as const,
    title: 'Авторские права и жалобы',
    subtitle: 'Жалобы правообладателей, встречные уведомления и повторные нарушения',
    route: '/legal/copyright',
  },
];

export default function LegalHubScreen() {
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Правовая информация</Text>
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {!LEGAL_DOCS_READY && (
          <View style={styles.draftBanner}>
            <Ionicons name="warning-outline" size={18} color="#92400E" />
            <Text style={styles.draftText}>
              Документы ещё не готовы к публичному запуску: заполните реквизиты оператора и проведите юридическую проверку.
            </Text>
          </View>
        )}

        <Text style={[styles.operator, { color: colors.textSecondary }]}>
          Оператор: {LEGAL_OPERATOR.legalName} · {LEGAL_OPERATOR.country}
        </Text>
        <Text style={[styles.operator, { color: colors.textTertiary }]}>
          Редакция от {LEGAL_LAST_UPDATED}
        </Text>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {items.map((item, index) => (
            <Pressable
              key={item.route}
              style={({ pressed }) => [
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                pressed && { opacity: 0.75 },
              ]}
              onPress={() => router.push(item.route as any)}
              accessibilityRole="button"
            >
              <View style={[styles.icon, { backgroundColor: colors.primary + '18' }]}>
                <Ionicons name={item.icon} size={20} color={colors.primary} />
              </View>
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>{item.title}</Text>
                <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{item.subtitle}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </Pressable>
          ))}
        </View>

        <Text style={[styles.contact, { color: colors.textSecondary }]}>
          Вопросы по данным: {LEGAL_OPERATOR.dpoEmail}
        </Text>
        <Text style={[styles.contact, { color: colors.textSecondary }]}>
          Общие вопросы: {LEGAL_OPERATOR.contactEmail}
        </Text>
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
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: Layout.fontWeight.semibold },
  spacer: { width: 36 },
  content: { padding: Layout.spacing.lg, paddingBottom: Layout.spacing.xl * 2 },
  draftBanner: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.md,
  },
  draftText: { flex: 1, color: '#92400E', fontSize: 12, lineHeight: 17 },
  operator: { fontSize: 12, marginBottom: 4 },
  card: {
    marginTop: Layout.spacing.lg,
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.md,
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, fontWeight: Layout.fontWeight.semibold },
  rowSubtitle: { fontSize: 12, marginTop: 2 },
  contact: { fontSize: 12, marginTop: Layout.spacing.md },
});

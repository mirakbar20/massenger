import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { LEGAL_DOCS_READY, LEGAL_LAST_UPDATED } from '@/constants/Legal';

export interface LegalSection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
}

interface Props {
  title: string;
  intro?: string;
  sections: LegalSection[];
}

export function LegalDocument({ title, intro, sections }: Props) {
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {!LEGAL_DOCS_READY && (
          <View style={styles.draftBanner}>
            <Ionicons name="warning-outline" size={18} color="#92400E" />
            <Text style={styles.draftText}>
              Черновик. Реквизиты оператора и текст должны быть проверены юристом до запуска.
            </Text>
          </View>
        )}

        <Text style={[styles.updated, { color: colors.textSecondary }]}>
          Редакция от {LEGAL_LAST_UPDATED}
        </Text>

        {intro ? (
          <Text style={[styles.paragraph, { color: colors.text }]}>{intro}</Text>
        ) : null}

        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>{section.title}</Text>
            {section.paragraphs?.map((paragraph, index) => (
              <Text key={`p-${index}`} style={[styles.paragraph, { color: colors.text }]}>
                {paragraph}
              </Text>
            ))}
            {section.bullets?.map((bullet, index) => (
              <View key={`b-${index}`} style={styles.bulletRow}>
                <Text style={[styles.bullet, { color: colors.primary }]}>•</Text>
                <Text style={[styles.bulletText, { color: colors.text }]}>{bullet}</Text>
              </View>
            ))}
          </View>
        ))}

        <Text style={[styles.footer, { color: colors.textTertiary }]}>
          Если у вас есть вопросы или запросы по персональным данным, используйте контакты,
          указанные в документе. Не отправляйте пароли и коды подтверждения в службу поддержки.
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
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: Layout.fontWeight.semibold,
  },
  headerSpacer: { width: 36 },
  content: {
    padding: Layout.spacing.lg,
    paddingBottom: Layout.spacing.xl * 2,
  },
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
  updated: { fontSize: 12, marginBottom: Layout.spacing.md },
  section: { marginBottom: Layout.spacing.lg },
  sectionTitle: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.bold,
    marginBottom: Layout.spacing.sm,
  },
  paragraph: { fontSize: 14, lineHeight: 21, marginBottom: Layout.spacing.sm },
  bulletRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  bullet: { fontSize: 14, lineHeight: 21 },
  bulletText: { flex: 1, fontSize: 14, lineHeight: 21 },
  footer: { fontSize: 12, lineHeight: 18, marginTop: Layout.spacing.md },
});

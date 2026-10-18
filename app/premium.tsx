import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';

export default function PremiumScreen() {
  const { colors } = useAppTheme();
  const router = useRouter();

  const features = [
    { icon: 'infinite', title: 'Отсутствие лимитов', desc: 'Загружайте файлы до 4 ГБ' },
    { icon: 'star', title: 'Уникальные стикеры', desc: 'Доступ к эксклюзивным пакам' },
    { icon: 'mic', title: 'Расшифровка аудио', desc: 'Читайте голосовые через AI' },
    { icon: 'color-palette', title: 'Кастомные темы', desc: 'Выделяйтесь с Neon и Ocean' },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#1A1A1A' }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
          <Ionicons name="close" size={28} color="#FFF" />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroSection}>
          <Ionicons name="diamond" size={80} color="#FFD700" style={styles.diamondIcon} />
          <Text style={styles.title}>Messenger <Text style={{ color: '#FFD700' }}>Premium</Text></Text>
          <Text style={styles.subtitle}>
            Выйдите на новый уровень общения с эксклюзивными функциями.
          </Text>
        </View>

        <View style={styles.featuresSection}>
          {features.map((f, i) => (
            <View key={i} style={styles.featureRow}>
              <View style={[styles.iconContainer, { backgroundColor: 'rgba(255, 215, 0, 0.1)' }]}>
                <Ionicons name={f.icon as any} size={24} color="#FFD700" />
              </View>
              <View style={styles.featureTextContainer}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureDesc}>{f.desc}</Text>
              </View>
            </View>
          ))}
        </View>

        <AppButton 
          title="Оформить за $4.99 / мес" 
          onPress={() => {
            // Честный статус: платёжный провайдер не подключён, покупки нет.
            platformAlert(
              'Оплата пока не подключена',
              'Подписка Premium не оформлена: интеграция с платёжным сервисом ещё не настроена. Мы не списываем деньги.'
            );
          }} 
          style={styles.subscribeButton}
        />
        <Text style={styles.termsText}>
          Оплата не производится: покупка подписки ещё не подключена.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
  },
  backButton: {
    width: 40,
  },
  content: {
    padding: Layout.spacing.xl,
    paddingTop: 0,
  },
  heroSection: {
    alignItems: 'center',
    marginVertical: Layout.spacing['2xl'],
  },
  diamondIcon: {
    marginBottom: Layout.spacing.md,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: Layout.spacing.sm,
  },
  subtitle: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.7)',
    textAlign: 'center',
    paddingHorizontal: Layout.spacing.lg,
  },
  featuresSection: {
    marginVertical: Layout.spacing.xl,
    gap: Layout.spacing.xl,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTextContainer: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFF',
    marginBottom: 4,
  },
  featureDesc: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.6)',
  },
  subscribeButton: {
    backgroundColor: '#FFD700',
    marginTop: Layout.spacing.xl,
  },
  termsText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.4)',
    textAlign: 'center',
    marginTop: Layout.spacing.md,
  },
});

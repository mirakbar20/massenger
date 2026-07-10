// ============================================================
// Not Found — 404 Screen
// ============================================================

import { Link, Stack } from 'expo-router';
import { StyleSheet, View, Text } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

export default function NotFoundScreen() {
  const { colors } = useAppTheme();

  return (
    <>
      <Stack.Screen options={{ title: 'Не найдено' }} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>
          Страница не найдена
        </Text>
        <Link href="/" style={[styles.link, { color: colors.primary }]}>
          Вернуться на главную
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.xl,
  },
  title: {
    fontSize: Layout.fontSize.xl,
    fontWeight: '700',
  },
  link: {
    marginTop: Layout.spacing.lg,
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
  },
});

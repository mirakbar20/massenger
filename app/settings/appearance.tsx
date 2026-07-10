import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Stack } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Layout } from '@/constants/Layout';
import { Ionicons } from '@expo/vector-icons';

export default function AppearanceSettings() {
  const { colors } = useAppTheme();
  const { theme, setSetting } = useSettingsStore();

  const ThemeOption = ({ label, value }: { label: string, value: 'light' | 'dark' | 'auto' | 'neon' | 'ocean' }) => (
    <Pressable
      style={[styles.row, { borderBottomColor: colors.border }]}
      onPress={() => setSetting('theme', value)}
    >
      <Text style={[styles.title, { color: colors.text }]}>{label}</Text>
      {theme === value && <Ionicons name="checkmark" size={20} color={colors.primary} />}
    </Pressable>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Оформление',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.headerText, { color: colors.primary }]}>ТЕМА ОФОРМЛЕНИЯ</Text>
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          <ThemeOption label="Системная" value="auto" />
          <ThemeOption label="Светлая" value="light" />
          <ThemeOption label="Темная" value="dark" />
          <ThemeOption label="Неоновая" value="neon" />
          <ThemeOption label="Океан" value="ocean" />
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerText: {
    fontSize: 12,
    fontWeight: 'bold',
    marginLeft: Layout.spacing.lg,
    marginTop: Layout.spacing.xl,
    marginBottom: Layout.spacing.sm,
  },
  section: {
    paddingLeft: Layout.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Layout.spacing.md,
    paddingRight: Layout.spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: Layout.fontSize.md, fontWeight: '500' },
});

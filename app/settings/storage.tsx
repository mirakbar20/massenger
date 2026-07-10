import React from 'react';
import { View, Text, StyleSheet, Switch, ScrollView, Pressable } from 'react-native';
import { Stack } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Layout } from '@/constants/Layout';
import { Ionicons } from '@expo/vector-icons';

export default function StorageSettings() {
  const { colors } = useAppTheme();
  const { 
    autoDownloadWiFi,
    autoDownloadCellular,
    dataSaver,
    setSetting 
  } = useSettingsStore();

  const renderSwitchRow = (title: string, desc: string, value: boolean, key: any) => (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <View style={styles.textContainer}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>{desc}</Text>
      </View>
      <Switch value={value} onValueChange={(v) => setSetting(key, v)} trackColor={{ true: colors.primary }} />
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Данные и память',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.headerText, { color: colors.primary }]}>АВТОЗАГРУЗКА МЕДИА</Text>
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          {renderSwitchRow('Через мобильную сеть', 'Фото, видео и файлы', autoDownloadCellular, 'autoDownloadCellular')}
          {renderSwitchRow('Через Wi-Fi', 'Фото, видео и файлы', autoDownloadWiFi, 'autoDownloadWiFi')}
        </View>

        <Text style={[styles.headerText, { color: colors.primary }]}>ЭКОНОМИЯ ТРАФИКА</Text>
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          {renderSwitchRow('Экономия при звонках', 'Снижает использование данных', dataSaver, 'dataSaver')}
        </View>

        <View style={[styles.section, { backgroundColor: colors.surface, marginTop: Layout.spacing.xl }]}>
          <Pressable style={styles.actionRow}>
            <Ionicons name="trash-outline" size={20} color="#FF3B30" />
            <Text style={[styles.title, { color: '#FF3B30', marginLeft: 12 }]}>Очистить кэш (1.2 ГБ)</Text>
          </Pressable>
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
  textContainer: { flex: 1, paddingRight: Layout.spacing.md },
  title: { fontSize: Layout.fontSize.md, fontWeight: '500' },
  desc: { fontSize: Layout.fontSize.sm, marginTop: 4 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Layout.spacing.lg,
  },
});

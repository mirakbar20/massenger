import React from 'react';
import { View, Text, StyleSheet, Switch, ScrollView, Pressable, Alert } from 'react-native';
import { Stack } from 'expo-router';
import { Image } from 'expo-image';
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

  const handleClearCache = async () => {
    try {
      await Image.clearMemoryCache();
      await Image.clearDiskCache();
      Alert.alert('Готово', 'Кэш изображений очищен.');
    } catch {
      Alert.alert('Ошибка', 'Не удалось очистить кэш.');
    }
  };

  const renderSwitchRow = (title: string, desc: string, value: boolean, key: any, comingSoon?: boolean) => (
    <View style={[styles.row, { borderBottomColor: colors.border, opacity: comingSoon ? 0.55 : 1 }]}>
      <View style={styles.textContainer}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {comingSoon && (
            <Text style={[styles.soonBadge, { color: colors.primary, borderColor: colors.primary }]}>Скоро</Text>
          )}
        </View>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>{desc}</Text>
      </View>
      <Switch value={value && !comingSoon} disabled={comingSoon} onValueChange={(v) => setSetting(key, v)} trackColor={{ true: colors.primary }} />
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
          {renderSwitchRow('Через мобильную сеть', 'Фото, видео и файлы', autoDownloadCellular, 'autoDownloadCellular', true)}
          {renderSwitchRow('Через Wi-Fi', 'Фото, видео и файлы', autoDownloadWiFi, 'autoDownloadWiFi', true)}
        </View>

        <Text style={[styles.headerText, { color: colors.primary }]}>ЭКОНОМИЯ ТРАФИКА</Text>
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          {renderSwitchRow('Экономия при звонках', 'Снижает использование данных', dataSaver, 'dataSaver', true)}
        </View>

        <View style={[styles.section, { backgroundColor: colors.surface, marginTop: Layout.spacing.xl }]}>
          <Pressable style={styles.actionRow} onPress={handleClearCache}>
            <Ionicons name="trash-outline" size={20} color="#FF3B30" />
            <Text style={[styles.title, { color: '#FF3B30', marginLeft: 12 }]}>Очистить кэш изображений</Text>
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
  soonBadge: {
    fontSize: 10,
    fontWeight: '700',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Layout.spacing.lg,
  },
});

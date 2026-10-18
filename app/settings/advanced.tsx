import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useWorkflowStore } from '@/store/useWorkflowStore';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { platformAlert } from '@/lib/platformAlert';

export default function AdvancedSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const settings = useSettingsStore();

  const handleResetOnboarding = () => {
    platformAlert(
      'Сброс данных',
      'Вы уверены, что хотите сбросить все локальные данные и настройки приложения?',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Сбросить',
          style: 'destructive',
          onPress: async () => {
            // Clear all local storage
            try {
              await AsyncStorage.clear();
              platformAlert('Сброшено', 'Все настройки приложения сброшены. Перезапустите приложение.');
            } catch (err) {
              platformAlert('Ошибка', 'Не удалось очистить данные');
            }
          }
        }
      ]
    );
  };

  const handleExportData = async () => {
    const dataToExport = {
      settings: {
        theme: settings.theme,
      },
      exportTimestamp: new Date().toISOString(),
      platform: 'Nexus Client v1.0.0'
    };

    await Clipboard.setStringAsync(JSON.stringify(dataToExport, null, 2));
    platformAlert('Экспорт завершен', 'Конфигурация экспортирована в буфер обмена в формате JSON.');
  };

  const ToggleRow = ({
    title,
    desc,
    value,
    onValueChange,
  }: {
    title: string;
    desc: string;
    value: boolean;
    onValueChange: (val: boolean) => void;
  }) => (
    <View style={[styles.row, { borderBottomColor: isDark ? '#30363D' : '#E1E4E8' }]}>
      <View style={{ flex: 1, marginRight: 16 }}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
        <Text style={{ color: isDark ? '#8B949E' : '#586069', fontSize: 12, marginTop: 2 }}>{desc}</Text>
      </View>
      <Pressable onPress={() => onValueChange(!value)}>
        <Ionicons
          name={value ? "toggle" : "toggle-outline"}
          size={32}
          color={value ? colors.primary : (isDark ? '#8B949E' : '#586069')}
        />
      </Pressable>
    </View>
  );

  const surfaceBg = isDark ? '#1C2128' : '#FFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Продвинутые настройки',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: 16 }}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>СИСТЕМНЫЕ ДЕЙСТВИЯ</Text>
        <View style={[styles.section, { backgroundColor: surfaceBg, borderColor }]}>
          <Pressable
            style={({ pressed }) => [
              styles.actionRow,
              { borderBottomColor: borderColor, backgroundColor: pressed ? (isDark ? '#21262D' : '#F6F8FA') : 'transparent' }
            ]}
            onPress={handleExportData}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ionicons name="download-outline" size={20} color={colors.text} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '500' }}>Экспортировать локальные данные</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={isDark ? '#8B949E' : '#586069'} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.actionRow,
              { backgroundColor: pressed ? (isDark ? '#21262D' : '#F6F8FA') : 'transparent' }
            ]}
            onPress={handleResetOnboarding}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ionicons name="refresh-outline" size={20} color="#EF4444" />
              <Text style={{ color: '#EF4444', fontSize: 15, fontWeight: '500' }}>Сбросить состояние Onboarding</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={isDark ? '#8B949E' : '#586069'} />
          </Pressable>
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 8,
    marginLeft: 4,
  },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});

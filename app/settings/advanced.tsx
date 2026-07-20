import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useWorkflowStore } from '@/store/useWorkflowStore';
import { useIntegrationStore } from '@/store/useIntegrationStore';

export default function AdvancedSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const settings = useSettingsStore();

  // NOTE: this wipes ALL local storage (settings, drafts, cached chats, the
  // auth session) and signs the user out — it is NOT just an onboarding reset,
  // so the label and warning must say so plainly. Encryption keys live in
  // SecureStore and are untouched; server-side messages are not deleted.
  const handleResetApp = () => {
    Alert.alert(
      'Сбросить приложение?',
      'Будут удалены все локальные данные на этом устройстве: настройки, черновики, кэш чатов и текущая сессия. Вы выйдете из аккаунта. Сообщения на сервере не пострадают.\n\nЭто действие необратимо.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Сбросить и выйти',
          style: 'destructive',
          onPress: async () => {
            try {
              await supabase.auth.signOut();
            } catch {
              // ignore — we clear local state regardless
            }
            try {
              await AsyncStorage.clear();
            } catch (err) {
              Alert.alert('Ошибка', 'Не удалось очистить данные');
              return;
            }
            router.replace('/(auth)/onboarding');
          },
        },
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
    Alert.alert('Экспорт завершен', 'Конфигурация экспортирована в буфер обмена в формате JSON.');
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
            onPress={handleResetApp}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, marginRight: 12 }}>
              <Ionicons name="trash-outline" size={20} color="#EF4444" />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#EF4444', fontSize: 15, fontWeight: '500' }}>Сбросить приложение</Text>
                <Text style={{ color: isDark ? '#8B949E' : '#586069', fontSize: 12, marginTop: 2 }}>Удалить все локальные данные и выйти из аккаунта</Text>
              </View>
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
    borderWidth: 1,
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

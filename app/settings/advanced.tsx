import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import i18n from '@/lib/i18n';
import { clearPin } from '@/lib/pinStorage';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useWorkflowStore } from '@/store/useWorkflowStore';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { platformAlert } from '@/lib/platformAlert';

export default function AdvancedSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const settings = useSettingsStore();

  const handleResetSettings = () => {
    platformAlert(
      'Сбросить настройки приложения?',
      'Тема, уведомления и другие локальные настройки вернутся к значениям по умолчанию. Аккаунт, сообщения, вложения и черновики останутся на месте.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Сбросить',
          style: 'destructive',
          onPress: async () => {
            try {
              const initialState = useSettingsStore.getInitialState();
              useSettingsStore.setState(initialState, true);
              await useSettingsStore.persist.clearStorage();
              useThemeStore.getState().setTheme('system');

              // Reset the interface language too: the persisted locale and the
              // i18n singleton otherwise keep the old language until relaunch.
              const deviceLanguage =
                Localization.getLocales()[0]?.languageCode === 'ru' ? 'ru' : 'en';
              await AsyncStorage.removeItem('user-language');
              await i18n.changeLanguage(deviceLanguage);
              useSettingsStore.setState({ nativeLanguage: deviceLanguage });

              // A PIN hash lives in SecureStore separately from the flags.
              await clearPin();

              // The push sender reads the server copy of notification prefs, so
              // resetting only AsyncStorage would leave delivery disabled there.
              const { syncNotificationPreferences } = await import('@/lib/notificationPreferences');
              const synced = await syncNotificationPreferences({
                pushNotifications: true,
                messageSounds: true,
                vibration: true,
                messagePreview: true,
              });
              platformAlert(
                synced ? 'Готово' : 'Готово (частично)',
                synced
                  ? 'Настройки сброшены. Вы остаётесь в аккаунте.'
                  : 'Локальные настройки сброшены, но серверные настройки уведомлений не обновились. Проверьте соединение.'
              );
            } catch (err) {
              platformAlert('Ошибка', 'Не удалось сбросить настройки.');
            }
          }
        }
      ]
    );
  };

  const handleExportData = async () => {
    const exportableSettings = Object.fromEntries(
      Object.entries(settings).filter(([, value]) => typeof value !== 'function')
    );
    const dataToExport = {
      settings: exportableSettings,
      exportTimestamp: new Date().toISOString(),
      platform: 'Messenger',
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
            onPress={handleResetSettings}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ionicons name="refresh-outline" size={20} color="#EF4444" />
              <Text style={{ color: '#EF4444', fontSize: 15, fontWeight: '500' }}>Сбросить настройки приложения</Text>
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

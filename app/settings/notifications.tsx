import React from 'react';
import { View, Text, StyleSheet, Switch, ScrollView } from 'react-native';
import { Stack } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Layout } from '@/constants/Layout';

export default function NotificationsSettings() {
  const { colors } = useAppTheme();
  const { 
    pushNotifications, 
    messageSounds, 
    vibration, 
    messagePreview, 
    setSetting 
  } = useSettingsStore();

  const renderSettingRow = (title: string, desc: string, value: boolean, key: any, comingSoon?: boolean) => (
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
      <Switch
        value={value && !comingSoon}
        disabled={comingSoon}
        onValueChange={(val) => setSetting(key, val)}
        trackColor={{ false: colors.border, true: colors.primary }}
      />
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Уведомления',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          {renderSettingRow('Push-уведомления', 'Получать уведомления о новых сообщениях', pushNotifications, 'pushNotifications')}
          {renderSettingRow('Звук сообщений', 'Воспроизводить звук при получении', messageSounds, 'messageSounds')}
          {renderSettingRow('Вибрация', 'Вибрировать при новых сообщениях', vibration, 'vibration')}
          {renderSettingRow('Превью сообщений', 'Показывать текст в уведомлениях', messagePreview, 'messagePreview', true)}
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  section: {
    marginTop: Layout.spacing.xl,
    paddingHorizontal: Layout.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  textContainer: { flex: 1, paddingRight: Layout.spacing.md },
  title: { fontSize: Layout.fontSize.md, fontWeight: '500', marginBottom: 4 },
  desc: { fontSize: Layout.fontSize.sm },
  soonBadge: {
    fontSize: 10,
    fontWeight: '700',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginBottom: 4,
    overflow: 'hidden',
  },
});

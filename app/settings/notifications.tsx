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

  const renderSettingRow = (title: string, desc: string, value: boolean, key: any) => (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <View style={styles.textContainer}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>{desc}</Text>
      </View>
      <Switch
        value={value}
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
          {renderSettingRow('Превью сообщений', 'Показывать текст в уведомлениях', messagePreview, 'messagePreview')}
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
});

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
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';

export default function BatteryAnimationSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const settings = useSettingsStore();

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
          title: 'Энергосбережение и анимации',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: 16 }}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>ПРОИЗВОДИТЕЛЬНОСТЬ И ЗАРЯД</Text>
        <View style={[styles.section, { backgroundColor: surfaceBg, borderColor }]}>
          <ToggleRow
            title="Отключить анимации (Reduce animations)"
            desc="Убирает лишние переходы интерфейса, повышая плавность на старых устройствах."
            value={settings.reduceAnimations}
            onValueChange={(val) => settings.setSetting('reduceAnimations', val)}
          />
          <ToggleRow
            title="Режим экономии заряда (Low power mode)"
            desc="Ограничивает фоновые синхронизации и сетевую активность для сбережения батареи."
            value={settings.lowPowerMode}
            onValueChange={(val) => settings.setSetting('lowPowerMode', val)}
          />
          <ToggleRow
            title="Анимированные фоны чатов"
            desc="Включить плавные градиентные переливы на заднем плане диалогов."
            value={settings.animatedBackgrounds}
            onValueChange={(val) => settings.setSetting('animatedBackgrounds', val)}
          />
          <ToggleRow
            title="Компактный режим списков"
            desc="Отображать больше чатов и задач на одном экране за счет уменьшения отступов."
            value={settings.compactMode}
            onValueChange={(val) => settings.setSetting('compactMode', val)}
          />
          <ToggleRow
            title="Автовоспроизведение медиа"
            desc="Автоматически загружать и запускать воспроизведение GIF-анимаций и видеофайлов."
            value={settings.mediaAutoplay}
            onValueChange={(val) => settings.setSetting('mediaAutoplay', val)}
          />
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
});

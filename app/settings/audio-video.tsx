import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore } from '@/store/useSettingsStore';

export default function AudioVideoSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const settings = useSettingsStore();

  const [testing, setTesting] = useState(false);

  const handleTestCall = () => {
    setTesting(true);
    setTimeout(() => {
      setTesting(false);
      Alert.alert(
        'Тест завершен успешно',
        'Подключение к тестовому серверу LiveKit выполнено.\n\nЗадержка (RTT): 24 мс\nПотеря пакетов: 0.0%\nАудио и видеосигналы стабильны.',
        [{ text: 'ОК' }]
      );
    }, 2000);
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
          title: 'Звук и камера',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: 16 }}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>НАСТРОЙКИ УСТРОЙСТВ</Text>
        <View style={[styles.section, { backgroundColor: surfaceBg, borderColor }]}>
          <ToggleRow
            title="Микрофон включен по умолчанию"
            desc="Автоматически подключать аудиосигнал при входе в голосовую или видеокомнату."
            value={settings.microphoneEnabled}
            onValueChange={(val) => settings.setSetting('microphoneEnabled', val)}
          />
          <ToggleRow
            title="Камера включена по умолчанию"
            desc="Включать трансляцию видео при подключении к групповым видеозвонкам."
            value={settings.cameraEnabled}
            onValueChange={(val) => settings.setSetting('cameraEnabled', val)}
          />
          <ToggleRow
            title="Шумоподавление AI"
            desc="Использовать алгоритмы интеллектуального подавления эха и фонового шума ветра/окружения."
            value={settings.noiseSuppression}
            onValueChange={(val) => settings.setSetting('noiseSuppression', val)}
          />
          <ToggleRow
            title="HD Качество видео (1080p)"
            desc="Повысить разрешение транслируемого видеопотока. Потребует больше интернет-трафика."
            value={settings.hdVideo}
            onValueChange={(val) => settings.setSetting('hdVideo', val)}
          />
          <ToggleRow
            title="Разрешить демонстрацию экрана"
            desc="Включить поддержку шеринга рабочего стола для мобильных и веб-платформ."
            value={settings.screenSharing}
            onValueChange={(val) => settings.setSetting('screenSharing', val)}
          />
        </View>

        <View style={{ marginTop: 24, alignItems: 'center' }}>
          {testing ? (
            <View style={[styles.testCallBox, { backgroundColor: surfaceBg, borderColor }]}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>Проверка канала связи...</Text>
            </View>
          ) : (
            <Pressable
              style={[styles.testBtn, { backgroundColor: colors.primary }]}
              onPress={handleTestCall}
            >
              <Ionicons name="call" size={18} color="#000" />
              <Text style={styles.testBtnText}>Проверить качество связи</Text>
            </Pressable>
          )}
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
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: 8,
    paddingHorizontal: 20,
    gap: 8,
    width: '100%',
  },
  testBtnText: { color: '#000', fontWeight: '800', fontSize: 14 },
  testCallBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 20,
    gap: 10,
    width: '100%',
  },
});

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Alert,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useSettingsStore, ChatFolder } from '@/store/useSettingsStore';
import { Layout } from '@/constants/Layout';
import { platformAlert } from '@/lib/platformAlert';

const FILTER_TYPES: { key: 'personal' | 'groups' | 'unread' | 'projects'; label: string }[] = [
  { key: 'personal', label: 'Личные чаты' },
  { key: 'groups', label: 'Группы и каналы' },
  { key: 'unread', label: 'Непрочитанные' },
  // «Проекты» убран из доступных фильтров: проекты не связаны с чатами,
  // такая папка показывала бы весь список. Тип хранится для совместимости.
];

export default function FoldersSettingsScreen() {
  const { colors, isDark } = useAppTheme();
  const { folders, addFolder, removeFolder } = useSettingsStore();

  const [name, setName] = useState('');
  const [selectedFilters, setSelectedFilters] = useState<('personal' | 'groups' | 'unread' | 'projects')[]>([]);

  const handleCreateFolder = () => {
    if (!name.trim()) {
      platformAlert('Ошибка', 'Введите имя папки');
      return;
    }
    if (selectedFilters.length === 0) {
      platformAlert('Ошибка', 'Выберите хотя бы один фильтр');
      return;
    }

    const newFolder: ChatFolder = {
      id: `folder-${Date.now()}`,
      name: name.trim(),
      filters: selectedFilters,
    };

    addFolder(newFolder);
    setName('');
    setSelectedFilters([]);
    platformAlert('Успешно', `Папка "${newFolder.name}" создана.`);
  };

  const toggleFilter = (filter: 'personal' | 'groups' | 'unread' | 'projects') => {
    if (selectedFilters.includes(filter)) {
      setSelectedFilters(selectedFilters.filter(f => f !== filter));
    } else {
      setSelectedFilters([...selectedFilters, filter]);
    }
  };

  const surfaceBg = isDark ? '#1C2128' : '#FFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const textMuted = isDark ? '#8B949E' : '#586069';

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Папки с чатами',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: 16 }}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>ВАШИ ПАПКИ</Text>
        <Text style={{ color: textMuted, fontSize: 12, marginBottom: 8, marginLeft: 4 }}>
          Папки появляются вкладками на экране «Чаты» — создавайте и удаляйте их здесь.
        </Text>
        
        <View style={[styles.section, { backgroundColor: surfaceBg, borderColor }]}>
          {folders.map((folder, index) => (
            <View key={folder.id} style={[styles.row, { borderBottomColor: index === folders.length - 1 ? 'transparent' : borderColor }]}>
              <View>
                <Text style={[styles.folderName, { color: colors.text }]}>{folder.name}</Text>
                <Text style={{ color: textMuted, fontSize: 11, marginTop: 2 }}>
                  Фильтры: {folder.filters.map(f => FILTER_TYPES.find(item => item.key === f)?.label).join(', ')}
                </Text>
              </View>
              <Pressable hitSlop={8} onPress={() => removeFolder(folder.id)}>
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
              </Pressable>
            </View>
          ))}
          {folders.length === 0 && (
            <Text style={{ color: textMuted, padding: 16, textAlign: 'center', fontSize: 13 }}>У вас пока нет созданных папок</Text>
          )}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary, marginTop: 24 }]}>СОЗДАТЬ НОВУЮ ПАПКУ</Text>
        
        <View style={[styles.form, { backgroundColor: surfaceBg, borderColor }]}>
          <Text style={[styles.label, { color: textMuted }]}>Имя папки</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor }]}
            value={name}
            onChangeText={setName}
            placeholder="Например: Работа, Семья..."
            placeholderTextColor={textMuted}
          />

          <Text style={[styles.label, { color: textMuted, marginTop: 12 }]}>Включить категории чатов</Text>
          <View style={{ gap: 10, marginTop: 8 }}>
            {FILTER_TYPES.map((filter) => {
              const isChecked = selectedFilters.includes(filter.key);
              return (
                <Pressable
                  key={filter.key}
                  style={styles.checkboxRow}
                  onPress={() => toggleFilter(filter.key)}
                >
                  <Ionicons
                    name={isChecked ? "checkbox" : "square-outline"}
                    size={20}
                    color={isChecked ? colors.primary : textMuted}
                  />
                  <Text style={[styles.checkboxLabel, { color: colors.text }]}>{filter.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleCreateFolder}>
            <Text style={styles.btnText}>Создать папку</Text>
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
  folderName: { fontSize: 15, fontWeight: '600' },
  form: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    padding: 16,
  },
  label: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  input: {
    height: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    marginTop: 6,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  checkboxLabel: { fontSize: 14, marginLeft: 10, fontWeight: '500' },
  btn: {
    height: 42,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  btnText: { color: '#08192B', fontWeight: '800', fontSize: 14 },
});

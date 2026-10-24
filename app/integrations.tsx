import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Alert,
  useWindowDimensions,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useIntegrationStore, Integration } from '@/store/useIntegrationStore';
import { router } from 'expo-router';
import { platformAlert } from '@/lib/platformAlert';

type IoniconName = keyof typeof Ionicons.glyphMap;

const RECOMMENDED_STACK = [
  {
    title: 'Интерактивные карточки задач',
    desc: 'Синхронизация Jira API, Linear API и вебхуков.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'Превью документов',
    desc: 'Figma Embed SDK + Google Drive API внутри панелей.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'Голос, Видео и Экран',
    desc: 'LiveKit SDK / WebRTC для звонков с ультра-низкой задержкой.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'AI Summary и работа с кодом',
    desc: 'LangChain + Supabase pgvector + LLM анализ веток.',
    actionText: 'Создать workflow',
    type: 'workflow',
  },
  {
    title: 'Нодовый редактор автоматизаций',
    desc: 'React Flow + Trigger.dev визуальный конструктор процессов.',
    actionText: 'Создать workflow',
    type: 'workflow',
  },
  {
    title: 'Виджеты справа',
    desc: 'Reanimated настраиваемые колонки рабочего пространства.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
];

export default function IntegrationsScreen() {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 800;

  // Store bindings
  const {
    integrations,
    roadmapItems,
    connectIntegration,
    disconnectIntegration,
    updateConfig,
    addToRoadmap,
  } = useIntegrationStore();

  // Local state
  const [search, setSearch] = useState('');
  const [selectedIntegration, setSelectedIntegration] = useState<Integration | null>(null);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [tempConfig, setTempConfig] = useState<Record<string, string>>({});

  const filteredIntegrations = useMemo(() => {
    return integrations.filter((item) =>
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase())
    );
  }, [integrations, search]);

  const connectedCount = useMemo(() => {
    return integrations.filter((item) => item.status === 'Connected').length;
  }, [integrations]);

  const handleConnectClick = (item: Integration) => {
    if (item.id === 'github') {
      router.push('/github');
      return;
    }
    setSelectedIntegration(item);
    setTempConfig(item.config || {});
    setShowConfigModal(true);
  };

  const handleDisconnectClick = (item: Integration) => {
    disconnectIntegration(item.id);
    platformAlert('Отключено', `Интеграция с ${item.name} была удалена.`);
  };

  const handleConfigureClick = (item: Integration) => {
    if (item.id === 'github') {
      router.push('/github');
      return;
    }
    setSelectedIntegration(item);
    setTempConfig(item.config || {});
    setShowConfigModal(true);
  };

  const handleSaveConfig = () => {
    if (selectedIntegration) {
      const missingValue = Object.entries(tempConfig).some(([key, value]) => key !== 'provider' && !value.trim());
      if (missingValue) {
        platformAlert('Нужны данные', 'Заполните все поля конфигурации или отмените подключение.');
        return;
      }
      updateConfig(selectedIntegration.id, tempConfig);
      connectIntegration(selectedIntegration.id, tempConfig);
      setShowConfigModal(false);
      setSelectedIntegration(null);
      platformAlert('Сохранено', 'Параметры сохранены локально. Внешняя синхронизация заработает после настройки server-side коннектора.');
    }
  };

  const handleRoadmapClick = (title: string, type: string) => {
    if (type === 'roadmap') {
      addToRoadmap(title);
      platformAlert('Добавлено в Roadmap', `Фича "${title}" добавлена в дорожную карту проекта.`);
    } else {
      router.push('/workflow');
    }
  };

  const cardBackground = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const subtitleColor = isDark ? '#8B949E' : '#586069';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        
        {/* Header Summary */}
        <View style={[styles.headerSection, { borderBottomColor: borderColor }]}>
          <View style={styles.headerTopRow}>
            <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
              <Ionicons name="chevron-back" size={24} color={colors.primary} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>Интеграции</Text>
              <Text style={{ color: subtitleColor, fontSize: 13, marginTop: 2 }}>
                Подключайте инструменты разработки, платежи и AI.
              </Text>
            </View>
          </View>
          <View style={[styles.statsBadge, { backgroundColor: isDark ? '#1C2128' : '#F1F8FF', borderColor: colors.primary }]}>
            <Ionicons name="apps-outline" size={15} color={colors.primary} />
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
              {connectedCount} / {integrations.length} Подключено
            </Text>
          </View>
        </View>

        {/* Recommended Stack Section */}
        <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 18 }]}>Рекомендованный стек</Text>
        <View style={styles.stackGrid}>
          {RECOMMENDED_STACK.map((item) => {
            const isAdded = roadmapItems.includes(item.title);
            return (
              <View key={item.title} style={[styles.stackCard, { backgroundColor: cardBackground, borderColor }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.stackCardTitle, { color: colors.text }]}>{item.title}</Text>
                  <Text style={{ color: subtitleColor, fontSize: 11, marginTop: 4, lineHeight: 15 }}>{item.desc}</Text>
                </View>
                <Pressable
                  style={[
                    styles.stackCardBtn,
                    { borderColor: isAdded ? '#10B981' : colors.primary, backgroundColor: isAdded ? 'rgba(16, 185, 129, 0.1)' : 'transparent' }
                  ]}
                  onPress={() => handleRoadmapClick(item.title, item.type)}
                >
                  <Text style={{ color: isAdded ? '#10B981' : colors.primary, fontSize: 12, fontWeight: '700' }}>
                    {isAdded ? 'Добавлено' : item.actionText}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>

        {/* Search bar */}
        <View style={[styles.searchRow, { backgroundColor: cardBackground, borderColor }]}>
          <Ionicons name="search" size={18} color={subtitleColor} />
          <TextInput
            placeholder="Поиск интеграций (Jira, GitHub, Slack...)"
            placeholderTextColor={subtitleColor}
            style={[styles.searchInput, { color: colors.text }]}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={subtitleColor} />
            </Pressable>
          ) : null}
        </View>

        <View style={[styles.integrationsGrid, isDesktop && styles.integrationsGridWeb]}>
          {filteredIntegrations.map((item) => {
            const isConnected = item.status === 'Connected';
            const iconName = item.icon as IoniconName;
            return (
              <View key={item.id} style={[styles.intCard, { backgroundColor: cardBackground, borderColor }]}>
                <View style={styles.intCardHeader}>
                  <View style={[styles.iconBox, { backgroundColor: isDark ? '#21262D' : '#F6F8FA' }]}>
                    <Ionicons name={iconName} size={26} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={[styles.intTitle, { color: colors.text }]}>{item.name}</Text>
                      <View style={[
                        styles.statusPill,
                        { backgroundColor: isConnected ? 'rgba(16, 185, 129, 0.15)' : 'rgba(150,150,150,0.15)' }
                      ]}>
                        <Text style={[styles.statusText, { color: isConnected ? '#10B981' : subtitleColor }]}>
                          {isConnected ? 'Активно' : 'Доступно'}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ color: subtitleColor, fontSize: 12, marginTop: 4, lineHeight: 16 }}>{item.description}</Text>
                  </View>
                </View>

                <View style={[styles.capabilitiesBox, { backgroundColor: isDark ? '#1C2128' : '#FAF9F6', borderColor }]}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: subtitleColor, marginBottom: 4, textTransform: 'uppercase' }}>Возможности</Text>
                  {item.capabilities.map((cap) => (
                    <View key={cap} style={styles.capItem}>
                      <Ionicons name="checkmark-circle-outline" size={12} color="#10B981" />
                      <Text style={{ color: colors.text, fontSize: 11, marginLeft: 4 }}>{cap}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.intCardActions}>
                  {isConnected && (
                    <Pressable
                      style={[styles.actionBtn, { borderColor, borderWidth: 1 }]}
                      onPress={() => handleConfigureClick(item)}
                    >
                      <Ionicons name="settings-outline" size={14} color={colors.text} />
                      <Text style={{ color: colors.text, fontSize: 13, marginLeft: 6, fontWeight: '600' }}>Настроить</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={[
                      styles.connectBtn,
                      { backgroundColor: isConnected ? '#EF4444' : colors.primary }
                    ]}
                    onPress={() => isConnected ? handleDisconnectClick(item) : handleConnectClick(item)}
                  >
                    <Ionicons name={isConnected ? "close-outline" : "link-outline"} size={14} color={isConnected ? "#FFF" : "#000"} />
                    <Text style={{ color: isConnected ? '#FFF' : '#000', fontSize: 13, marginLeft: 6, fontWeight: '700' }}>
                      {isConnected ? 'Отключить' : 'Подключить'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

        {filteredIntegrations.length === 0 && (
          <View style={{ alignItems: 'center', marginTop: 40 }}>
            <Ionicons name="alert-circle-outline" size={48} color={subtitleColor} />
            <Text style={{ color: subtitleColor, marginTop: 10, fontSize: 14 }}>Ничего не найдено</Text>
          </View>
        )}
      </ScrollView>

      {/* Configuration Edit Modal */}
      <Modal visible={showConfigModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          {/* Поля конфигов под клавиатурой — приподнимаем весь бокс. */}
          <KeyboardAvoidingView
            behavior="padding"
            style={{ width: '100%', alignItems: 'center' }}
          >
          <View style={[styles.modalBox, { backgroundColor: cardBackground, borderColor, width: '92%', maxWidth: 340 }]}>
            <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 16 }]}>
              Настройка: {selectedIntegration?.name}
            </Text>

            {Object.keys(tempConfig).map((key) => (
              <View key={key} style={{ marginBottom: 12 }}>
                <Text style={{ color: subtitleColor, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4 }}>
                  {key.toUpperCase()}
                </Text>
                <TextInput
                  style={[styles.modalInput, { color: colors.text, borderColor }]}
                  value={tempConfig[key]}
                  onChangeText={(val) => setTempConfig((prev) => ({ ...prev, [key]: val }))}
                  placeholder={`Введите ${key}...`}
                  placeholderTextColor={subtitleColor}
                  secureTextEntry={key.toLowerCase().includes('token') || key.toLowerCase().includes('secret') || key.toLowerCase().includes('key')}
                />
              </View>
            ))}

            <View style={styles.modalBtns}>
              <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowConfigModal(false)}>
                <Text style={{ color: colors.text }}>Отмена</Text>
              </Pressable>
              <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleSaveConfig}>
                <Text style={{ color: '#000', fontWeight: '700' }}>Сохранить</Text>
              </Pressable>
            </View>
          </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContainer: { padding: 16, paddingBottom: 60 },
  headerSection: {
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: { fontSize: 22, fontWeight: '800' },
  statsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
    alignSelf: 'flex-start',
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 10 },
  stackGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  stackCard: {
    flex: 1,
    minWidth: 160,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    justifyContent: 'space-between',
    minHeight: 105,
  },
  stackCardTitle: { fontSize: 12, fontWeight: '700' },
  stackCardBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingVertical: 5,
    alignItems: 'center',
    marginTop: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 16,
  },
  searchInput: { flex: 1, marginHorizontal: 8, fontSize: 14, paddingVertical: 0 },
  integrationsGrid: { gap: 10 },
  integrationsGridWeb: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  intCard: {
    width: '100%',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  intCardHeader: { flexDirection: 'row', gap: 10 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intTitle: { fontSize: 15, fontWeight: '700' },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusText: { fontSize: 10, fontWeight: '700' },
  capabilitiesBox: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    gap: 3,
  },
  capItem: { flexDirection: 'row', alignItems: 'center' },
  intCardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 32,
  },
  connectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 32,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBox: {
    width: '92%',
    maxWidth: 360,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
  },
  modalTitle: { fontSize: 15, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  cancelBtn: {
    height: 36,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButton: {
    height: 36,
    borderRadius: 6,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalInput: {
    height: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 10,
    fontSize: 13,
    paddingVertical: 0,
  },
});

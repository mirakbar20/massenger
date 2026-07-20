import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeScreen } from '@/components/ui';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useIntegrationStore, Integration } from '@/store/useIntegrationStore';
import { router } from 'expo-router';

type IoniconName = keyof typeof Ionicons.glyphMap;

const RECOMMENDED_STACK = [
  {
    title: 'Интерактивные карточки задач',
    desc: 'Jira API + Linear API + Webhooks integration. Auto-sync states.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'Превью документов',
    desc: 'Figma Embed SDK + Google Drive API. Live inspect files inside panels.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'Голос, Видео и Экран',
    desc: 'LiveKit SDK / WebRTC implementation for ultra-low latency streams.',
    actionText: 'Добавить в roadmap',
    type: 'roadmap',
  },
  {
    title: 'AI Summary и работа с кодом',
    desc: 'LangChain + Supabase pgvector + LLM API threads processing.',
    actionText: 'Создать workflow',
    type: 'workflow',
  },
  {
    title: 'Нодовый редактор автоматизаций',
    desc: 'React Flow + Trigger.dev visually defined workflows builder.',
    actionText: 'Создать workflow',
    type: 'workflow',
  },
  {
    title: 'Drag-n-drop виджеты справа',
    desc: 'React Grid Layout / Reanimated customizable columns.',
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
  const [showOAuthModal, setShowOAuthModal] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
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
    // GitHub — открываем реальный экран
    if (item.id === 'github') {
      router.push('/(tabs)/github');
      return;
    }
    setSelectedIntegration(item);
    setShowOAuthModal(true);
    setOauthLoading(true);
    setTimeout(() => { setOauthLoading(false); }, 1500);
  };

  const handleAuthorize = () => {
    if (selectedIntegration) {
      connectIntegration(selectedIntegration.id);
      setShowOAuthModal(false);
      setSelectedIntegration(null);
      Alert.alert('Успешно', `${selectedIntegration.name} подключен!`);
    }
  };

  const handleDisconnectClick = (item: Integration) => {
    disconnectIntegration(item.id);
    Alert.alert('Отключено', `Интеграция с ${item.name} была удалена.`);
  };

  const handleConfigureClick = (item: Integration) => {
    if (item.id === 'github') {
      router.push('/(tabs)/github');
      return;
    }
    setSelectedIntegration(item);
    setTempConfig(item.config || {});
    setShowConfigModal(true);
  };

  const handleSaveConfig = () => {
    if (selectedIntegration) {
      updateConfig(selectedIntegration.id, tempConfig);
      setShowConfigModal(false);
      setSelectedIntegration(null);
      Alert.alert('Сохранено', 'Настройки интеграции успешно обновлены.');
    }
  };

  const handleRoadmapClick = (title: string, type: string) => {
    if (type === 'roadmap') {
      addToRoadmap(title);
      Alert.alert('Добавлено в Roadmap', `Фича "${title}" добавлена в дорожную карту проекта.`);
    } else {
      Alert.alert('Workflow Builder', `Перейдите на вкладку "Рабочий процесс" для настройки автоматизации.`);
    }
  };

  const cardBackground = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const subtitleColor = isDark ? '#8B949E' : '#586069';

  return (
    <SafeScreen edges={['top']} style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        
        {/* Header Summary */}
        <View style={[styles.headerSection, { borderBottomColor: borderColor }]}>
          <View>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Интеграции</Text>
            <Text style={{ color: subtitleColor, fontSize: 14, marginTop: 4 }}>
              Подключайте инструменты разработки, платежные сервисы и AI-помощников.
            </Text>
          </View>
          <View style={[styles.statsBadge, { backgroundColor: isDark ? '#1C2128' : '#F1F8FF', borderColor: colors.primary }]}>
            <Ionicons name="apps-outline" size={16} color={colors.primary} />
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>
              {connectedCount} / {integrations.length} Подключено
            </Text>
          </View>
        </View>

        {/* Recommended Stack Section */}
        <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 20 }]}>Рекомендованный стек</Text>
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
                    { borderColor: isAdded ? '#10B981' : colors.primary, backgroundColor: isAdded ? '#E6FDF4' : 'transparent' }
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

        {/* Search bar & Grid */}
        <View style={[styles.searchRow, { backgroundColor: cardBackground, borderColor }]}>
          <Ionicons name="search" size={20} color={subtitleColor} />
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
                    <Ionicons name={iconName} size={28} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={[styles.intTitle, { color: colors.text }]}>{item.name}</Text>
                      <View style={[
                        styles.statusPill,
                        { backgroundColor: isConnected ? '#DEF7EC' : '#F3F4F6' }
                      ]}>
                        <Text style={[styles.statusText, { color: isConnected ? '#03543F' : '#374151' }]}>
                          {item.status}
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

      {/* OAuth Mock Modal */}
      <Modal visible={showOAuthModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: cardBackground, borderColor }]}>
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
              <Ionicons name={selectedIntegration?.icon as IoniconName} size={48} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.text, marginTop: 12 }]}>Подключение к {selectedIntegration?.name}</Text>
            </View>

            {oauthLoading ? (
              <View style={{ paddingVertical: 20 }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ color: colors.text, textAlign: 'center', marginTop: 10 }}>Запрос авторизации OAuth...</Text>
              </View>
            ) : (
              <View>
                <Text style={{ color: colors.text, fontSize: 13, lineHeight: 18, marginBottom: 20, textAlign: 'center' }}>
                  Для работы интеграции требуется разрешить приложению Nexus доступ к вашему аккаунту {selectedIntegration?.name}.
                </Text>

                <View style={styles.modalBtns}>
                  <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowOAuthModal(false)}>
                    <Text style={{ color: colors.text }}>Отмена</Text>
                  </Pressable>
                  <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleAuthorize}>
                    <Text style={{ color: '#000', fontWeight: '700' }}>Разрешить доступ</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Configuration Edit Modal */}
      <Modal visible={showConfigModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: cardBackground, borderColor, width: 340 }]}>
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
        </View>
      </Modal>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContainer: { padding: 16, paddingBottom: 60 },
  headerSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
    borderBottomWidth: 1,
    flexWrap: 'wrap',
    gap: 12,
  },
  headerTitle: { fontSize: 24, fontWeight: '800' },
  statsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12 },
  stackGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  stackCard: {
    flex: 1,
    minWidth: 230,
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    justifyContent: 'space-between',
    minHeight: 110,
  },
  stackCardTitle: { fontSize: 13, fontWeight: '700' },
  stackCardBtn: {
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    alignItems: 'center',
    marginTop: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 20,
  },
  searchInput: { flex: 1, marginHorizontal: 8, fontSize: 14 },
  integrationsGrid: { gap: 12 },
  integrationsGridWeb: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  intCard: {
    flex: 1,
    minWidth: 320,
    borderRadius: 8,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  intCardHeader: { flexDirection: 'row', gap: 12 },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intTitle: { fontSize: 15, fontWeight: '700' },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusText: { fontSize: 10, fontWeight: '700' },
  capabilitiesBox: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  capItem: { flexDirection: 'row', alignItems: 'center' },
  intCardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 34,
  },
  connectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 34,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBox: {
    width: 320,
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  cancelBtn: {
    height: 38,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButton: {
    height: 38,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalInput: {
    height: 40,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
  },
});

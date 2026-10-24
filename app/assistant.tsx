import React, { useRef, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  useWindowDimensions,
  Platform,
  ActivityIndicator,
  Alert,
  Modal,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import Markdown from 'react-native-markdown-display';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { supabase } from '@/lib/supabase';
import { useAIAssistantStore } from '@/store/useAIAssistantStore';
import { Avatar } from '@/components/ui';
import { useSupabaseProjects } from '@/hooks/useSupabaseProjects';
import { platformAlert } from '@/lib/platformAlert';

const COMMAND_TEMPLATES: Record<string, string> = {
  summary: 'Суммируй проект',
  tasks: 'Создай задачи из сообщений',
  risks: 'Оцени риски проекта',
  plan: 'План интеграций',
  blockers: 'Найди блокеры',
};

// ----------- Custom Task Name Modal (replaces Alert.prompt on Android) -----------
interface TaskModalProps {
  visible: boolean;
  onConfirm: (text: string) => void;
  onCancel: () => void;
  colors: any;
  isDark: boolean;
}

function TaskNameModal({ visible, onConfirm, onCancel, colors, isDark }: TaskModalProps) {
  const [value, setValue] = useState('');

  const handleConfirm = () => {
    if (value.trim()) {
      onConfirm(value.trim());
      setValue('');
    }
  };

  const handleCancel = () => {
    setValue('');
    onCancel();
  };

  const bg = isDark ? '#1C2128' : '#FFFFFF';
  const border = isDark ? '#30363D' : '#E1E4E8';
  const textColor = isDark ? '#E6EDF3' : '#24292F';
  const muted = isDark ? '#8B949E' : '#586069';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleCancel}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.modalBox, { backgroundColor: bg, borderColor: border }]}>
          <Text style={[styles.modalTitle, { color: textColor }]}>Новая задача</Text>
          <Text style={[styles.modalSubtitle, { color: muted }]}>Введите название задачи:</Text>
          <TextInput
            style={[styles.modalInput, { color: textColor, borderColor: border, backgroundColor: isDark ? '#0D1117' : '#F6F8FA' }]}
            value={value}
            onChangeText={setValue}
            placeholder="Название задачи..."
            placeholderTextColor={muted}
            autoFocus
            onSubmitEditing={handleConfirm}
            returnKeyType="done"
          />
          <View style={styles.modalButtons}>
            <Pressable style={[styles.modalBtn, { borderColor: border }]} onPress={handleCancel}>
              <Text style={{ color: muted, fontWeight: '600' }}>Отмена</Text>
            </Pressable>
            <Pressable style={[styles.modalBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={handleConfirm}>
              <Text style={{ color: '#000', fontWeight: '700' }}>Создать</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function AssistantScreen() {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const { prompt } = useLocalSearchParams<{ prompt?: string }>();
  const isDesktop = Platform.OS === 'web' && width >= 800;

  // Workspace integration
  const { rooms, activeRoomId, feedItems } = useWorkspaceStore();
  const { createTask } = useSupabaseProjects();
  // Persisted AI chat store
  const { messages, addMessage, clearMessages } = useAIAssistantStore();

  const activeRoom = useMemo(() => {
    return rooms.find((r) => r.id === activeRoomId) || rooms[0] || null;
  }, [rooms, activeRoomId]);

  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [taskModalVisible, setTaskModalVisible] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (typeof prompt === 'string' && prompt.trim()) {
      setInputText(prompt.trim());
    }
  }, [prompt]);

  useEffect(() => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 100);
  }, [messages, isTyping]);

  // ----------- Gemini API Integration -----------
  const callGeminiAPI = async (promptText: string): Promise<string> => {
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: { prompt: promptText },
    });
    if (error) throw error;
    if (!data?.text) throw new Error('AI не вернул ответ. Проверьте server-side GOOGLE_API_KEY.');
    return data.text;
  };

  // ----------- Build context from workspace data -----------
  const buildProjectContext = (): string => {
    if (!activeRoom) return '';
    const roomTasks = feedItems[activeRoom.id] || [];
    const taskCount = roomTasks.length;
    return `Текущий проект: "${activeRoom.title}" (${activeRoom.subtitle}). Участников: ${activeRoom.members.length}. Записей в ленте: ${taskCount}.`;
  };

  // ----------- Command handlers -----------
  const handleCommandPress = async (key: string) => {
    const userText = COMMAND_TEMPLATES[key];
    addMessage('user', userText);
    setIsTyping(true);

    const roomTitle = activeRoom ? activeRoom.title : 'текущий проект';
    const context = buildProjectContext();

    const prompts: Record<string, string> = {
      summary: `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Дай краткую сводку по этому проекту. Напиши текущий статус, рекомендации и план действий. Отвечай на русском языке. Форматируй ответ в markdown.`,
      tasks: `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Проанализируй проект "${roomTitle}" и предложи 2 конкретные технические задачи для канбан-доски. Отвечай на русском. В конце ответа добавь блок:\n[TASKS_START]\nИмя задачи 1\nИмя задачи 2\n[TASKS_END]`,
      risks: `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Оцени риски безопасности и разработки для проекта "${roomTitle}". Отвечай на русском. Форматируй в markdown.`,
      plan: `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Составь план интеграции систем (GitHub, Figma, Jira, Stripe) для проекта "${roomTitle}". Отвечай на русском. Форматируй в markdown.`,
      blockers: `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Проведи анализ возможных блокеров в разработке проекта "${roomTitle}". Отвечай на русском. Форматируй в markdown.`,
    };

    try {
      const reply = await callGeminiAPI(prompts[key] || prompts.summary);
      addMessage('assistant', reply);

      // Parse and create real tasks from Gemini response
      if (key === 'tasks' && activeRoom) {
        const match = reply.match(/\[TASKS_START\]([\s\S]*?)\[TASKS_END\]/);
        if (match && match[1]) {
          const lines = match[1].split('\n').map(l => l.trim()).filter(l => l.length > 0);
          const results = await Promise.all(
            lines.slice(0, 10).map((taskName) =>
              createTask(activeRoom.id, taskName, '#60A5FA', 'Kanban')
            )
          );
          const createdCount = results.filter(Boolean).length;
          if (createdCount > 0) {
            addMessage('assistant', `✅ В канбан добавлено задач: ${createdCount}.`);
          }
          if (createdCount < lines.length) {
            addMessage('assistant', '⚠️ Часть задач не сохранилась. Проверьте подключение и права проекта.');
          }
        }
      }
    } catch (e: any) {
      const errorMsg = e?.message || 'Неизвестная ошибка';
      addMessage('assistant', `⚠️ Не удалось получить ответ от AI.\n\n**Причина:** ${errorMsg}\n\nПроверьте, что Edge Function ai-chat развёрнута и GOOGLE_API_KEY задан в secrets Supabase.`);
    } finally {
      setIsTyping(false);
    }
  };

  const handleSendText = async () => {
    const text = inputText.trim();
    if (!text) return;

    addMessage('user', text);
    setInputText('');
    setIsTyping(true);
    try {
      const context = buildProjectContext();
      const systemPrompt = `Ты AI ассистент по имени Tess в мессенджере Nexus. Всегда представляйся как Tess, если тебя спросят кто ты. ${context} Отвечай на русском языке кратко, дружелюбно и по делу. Форматируй ответы в markdown.`;
      const reply = await callGeminiAPI(`${systemPrompt}\n\nВопрос пользователя: ${text}`);
      addMessage('assistant', reply);
    } catch (e: any) {
      const errorMsg = e?.message || 'Неизвестная ошибка';
      addMessage('assistant', `⚠️ Произошла ошибка при обращении к Gemini API.\n\n**Причина:** ${errorMsg}`);
    } finally {
      setIsTyping(false);
    }
  };

  // ----------- Actions -----------
  const handleQuickCreateTask = async () => {
    if (!activeRoom) {
      platformAlert('Предупреждение', 'Создайте сначала хотя бы один проект.');
      return;
    }
    if (Platform.OS === 'web') {
      const taskName = window.prompt('Введите название задачи:');
      if (taskName && taskName.trim()) {
        const saved = await createTask(activeRoom.id, taskName.trim(), '#60A5FA', 'Kanban');
        addMessage(
          'assistant',
          saved
            ? `✅ Задача "${taskName.trim()}" создана в проекте ${activeRoom.title}.`
            : '⚠️ Не удалось сохранить задачу. Проверьте подключение и права проекта.'
        );
      }
    } else {
      setTaskModalVisible(true);
    }
  };

  const handleTaskModalConfirm = async (taskName: string) => {
    setTaskModalVisible(false);
    if (activeRoom) {
      const saved = await createTask(activeRoom.id, taskName, '#60A5FA', 'Kanban');
      addMessage(
        'assistant',
        saved
          ? `✅ Задача "${taskName}" создана в проекте ${activeRoom.title}.`
          : '⚠️ Не удалось сохранить задачу. Проверьте подключение и права проекта.'
      );
    }
  };

  // ----------- Style tokens -----------
  const cardBackground = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const subBackground = isDark ? '#0D1117' : '#F6F8FA';
  const bubbleUserBg = colors.primary;
  const bubbleBotBg = isDark ? '#21262D' : '#F0F2F5';
  const textMuted = isDark ? '#8B949E' : '#586069';

  // Markdown styles for bot messages
  const markdownStyles = {
    body: { color: colors.text, fontSize: 14, lineHeight: 20 },
    heading1: { color: colors.text, fontSize: 17, fontWeight: '700' as const, marginVertical: 6 },
    heading2: { color: colors.text, fontSize: 15, fontWeight: '700' as const, marginVertical: 4 },
    heading3: { color: colors.text, fontSize: 14, fontWeight: '700' as const, marginVertical: 4 },
    strong: { fontWeight: '700' as const, color: colors.text },
    em: { fontStyle: 'italic' as const, color: colors.text },
    code_inline: {
      backgroundColor: isDark ? '#0D1117' : '#F0F2F5',
      color: '#79C0FF',
      borderRadius: 4,
      paddingHorizontal: 4,
      fontSize: 12,
      fontFamily: 'monospace',
    },
    fence: {
      backgroundColor: isDark ? '#0D1117' : '#F0F2F5',
      borderRadius: 6,
      padding: 10,
      marginVertical: 6,
    },
    code_block: {
      backgroundColor: isDark ? '#0D1117' : '#F0F2F5',
      color: '#79C0FF',
      borderRadius: 6,
      padding: 10,
      fontSize: 12,
      fontFamily: 'monospace',
    },
    bullet_list: { marginVertical: 4 },
    ordered_list: { marginVertical: 4 },
    list_item: { marginVertical: 2 },
    blockquote: {
      borderLeftColor: colors.primary,
      borderLeftWidth: 3,
      paddingLeft: 10,
      opacity: 0.85,
    },
    hr: { backgroundColor: borderColor, height: 1, marginVertical: 8 },
    link: { color: colors.primary },
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Custom Task Name Modal for Android/iOS */}
      <TaskNameModal
        visible={taskModalVisible}
        onConfirm={handleTaskModalConfirm}
        onCancel={() => setTaskModalVisible(false)}
        colors={colors}
        isDark={isDark}
      />

      <View style={[styles.mainLayout, isDesktop && styles.mainLayoutWeb]}>
        
        {/* Chat Interface */}
        <View style={[styles.chatContainer, { borderRightColor: borderColor, borderRightWidth: isDesktop ? 1 : 0 }]}>
          
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: borderColor, backgroundColor: cardBackground }]}>
            <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
              <Ionicons name="chevron-back" size={24} color={colors.primary} />
            </Pressable>
            <View style={styles.headerInfo}>
              <View style={styles.assistantIconWrap}>
                <Ionicons name="sparkles" size={16} color={colors.primary} />
              </View>
              <View style={{ marginLeft: 8, flex: 1 }}>
                <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>Tess AI Ассистент</Text>
                <Text style={[styles.headerSubtitle, { color: textMuted }]} numberOfLines={1}>
                  {activeRoom ? `Проект: ${activeRoom.title}` : 'Готов к работе'}
                </Text>
              </View>
            </View>
            <Pressable
              style={styles.clearBtn}
              hitSlop={10}
              onPress={() => {
                clearMessages();
                platformAlert('Очищено', 'История диалога очищена.');
              }}
            >
              <Ionicons name="trash-outline" size={20} color={textMuted} />
            </Pressable>
          </View>

          {/* Клавиатура: поднимаем список+чипы+ввод — без обёртки ввод
              уходил под клавиатуру на iOS. */}
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.chatScroll}
            showsVerticalScrollIndicator={false}
          >
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <View key={msg.id} style={[styles.msgRow, isUser ? styles.msgRowUser : styles.msgRowBot]}>
                  {!isUser && (
                    <View style={styles.botAvatar}>
                      <Ionicons name="sparkles" size={15} color={colors.primary} />
                    </View>
                  )}
                  <View style={[
                    styles.msgBubble,
                    {
                      backgroundColor: isUser ? bubbleUserBg : bubbleBotBg,
                      borderBottomRightRadius: isUser ? 2 : 14,
                      borderBottomLeftRadius: isUser ? 14 : 2,
                    }
                  ]}>
                    {isUser ? (
                      <Text style={{ color: '#FFFFFF', fontSize: 14, lineHeight: 20 }}>
                        {msg.text}
                      </Text>
                    ) : (
                      <Markdown style={markdownStyles}>
                        {msg.text}
                      </Markdown>
                    )}
                    <Text style={{
                      color: isUser ? 'rgba(255,255,255,0.7)' : textMuted,
                      fontSize: 10,
                      alignSelf: 'flex-end',
                      marginTop: 4
                    }}>
                      {msg.timestamp}
                    </Text>
                  </View>
                </View>
              );
            })}

            {isTyping && (
              <View style={[styles.msgRow, styles.msgRowBot]}>
                <View style={styles.botAvatar}>
                  <Ionicons name="sparkles" size={15} color={colors.primary} />
                </View>
                <View style={[styles.msgBubble, { backgroundColor: bubbleBotBg, width: 60, paddingVertical: 12 }]}>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>
              </View>
            )}
          </ScrollView>

          {/* Quick Command Pills */}
          <View style={styles.chipsSection}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow} contentContainerStyle={styles.chipsScroll}>
              {Object.entries(COMMAND_TEMPLATES).map(([key, val]) => (
                <Pressable
                  key={key}
                  style={[styles.cmdChip, { backgroundColor: cardBackground, borderColor }]}
                  onPress={() => handleCommandPress(key)}
                >
                  <Ionicons
                    name={
                      key === 'summary' ? 'document-text-outline' :
                      key === 'tasks' ? 'checkbox-outline' :
                      key === 'risks' ? 'shield-checkmark-outline' :
                      key === 'plan' ? 'trending-up-outline' : 'warning-outline'
                    }
                    size={13}
                    color={colors.primary}
                  />
                  <Text style={[styles.cmdChipText, { color: colors.text }]}>{val}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {/* Text Input Row */}
          <View style={[styles.inputRow, { borderTopColor: borderColor, backgroundColor: cardBackground }]}>
            <TextInput
              style={[styles.textInput, { color: colors.text }]}
              placeholder="Задайте вопрос AI ассистенту..."
              placeholderTextColor={textMuted}
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={handleSendText}
            />
            <Pressable
              style={[styles.sendBtn, { backgroundColor: colors.primary }]}
              onPress={handleSendText}
            >
              <Ionicons name="send" size={16} color="#000" />
            </Pressable>
          </View>
          </KeyboardAvoidingView>
        </View>

        {/* Sidebar: Actions Panel (Desktop only) */}
        {isDesktop && (
          <View style={[styles.sidebar, { backgroundColor: subBackground }]}>
            <Text style={[styles.sidebarTitle, { color: colors.text }]}>Быстрые действия</Text>
            <Text style={{ color: textMuted, fontSize: 12, marginBottom: 16 }}>
              Управляйте рабочим пространством напрямую через ассистента.
            </Text>

            <View style={styles.actionList}>
              <Pressable style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]} onPress={handleQuickCreateTask}>
                <Ionicons name="checkbox-outline" size={18} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Создать задачу</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Добавить карточку в Kanban</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>

              <Pressable style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]} onPress={() => router.push('/workflow')}>
                <Ionicons name="git-network-outline" size={18} color="#A78BFA" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Настроить Workflow</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Создать триггер автоматизации</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>

              <Pressable style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]} onPress={() => router.push('/integrations')}>
                <Ionicons name="apps-outline" size={18} color="#60A5FA" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Открыть интеграции</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Подключить Jira, GitHub, Figma</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>

              <Pressable style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]} onPress={() => router.push('/tasks')}>
                <Ionicons name="albums-outline" size={18} color="#F59E0B" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Мои задачи</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Синхронизация Jira и Linear</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>

              <Pressable style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]} onPress={() => router.push('/files')}>
                <Ionicons name="document-text-outline" size={18} color="#10B981" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Файлы и Дизайн</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Figma макеты и Google Drive</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>

              <Pressable
                style={[styles.actionCard, { backgroundColor: cardBackground, borderColor }]}
                onPress={() => {
                  clearMessages();
                  platformAlert('Очищено', 'История чата AI ассистента очищена.');
                }}
              >
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionCardTitle, { color: colors.text }]}>Очистить историю</Text>
                  <Text style={{ color: textMuted, fontSize: 11 }}>Сбросить переписку с AI</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={textMuted} />
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mainLayout: { flex: 1, flexDirection: 'column' },
  mainLayoutWeb: { flexDirection: 'row' },
  chatContainer: { flex: 1, justifyContent: 'space-between' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    padding: 4,
    marginRight: 6,
  },
  headerInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  assistantIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  clearBtn: {
    padding: 6,
  },
  chatScroll: { padding: 16, paddingBottom: 20 },
  msgRow: { flexDirection: 'row', marginBottom: 12, alignItems: 'flex-end', gap: 8 },
  msgRowUser: { justifyContent: 'flex-end' },
  msgRowBot: { justifyContent: 'flex-start' },
  botAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#38BDF8',
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  msgBubble: {
    maxWidth: '82%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  chipsSection: { paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(150,150,150,0.1)' },
  chipsScroll: { paddingHorizontal: 16, gap: 8 },
  chipsRow: { flexGrow: 0, flexShrink: 0 },
  cmdChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  cmdChipText: { fontSize: 12, fontWeight: '600' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderTopWidth: 1,
  },
  textInput: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(150,150,150,0.2)',
    paddingHorizontal: 14,
    fontSize: 14,
    marginRight: 8,
    paddingVertical: 0,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebar: {
    width: 280,
    padding: 16,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(150,150,150,0.1)',
  },
  sidebarTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4 },
  actionList: { gap: 10 },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    padding: 10,
    gap: 10,
  },
  actionCardTitle: { fontSize: 13, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalBox: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 12,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalSubtitle: { fontSize: 13 },
  modalInput: {
    height: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    paddingVertical: 0,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
    height: 40,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

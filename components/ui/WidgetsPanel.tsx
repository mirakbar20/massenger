import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { router } from 'expo-router';

interface Props {
  chatId?: string;
  onClose?: () => void;
}

export function WidgetsPanel({ chatId, onClose }: Props) {
  const { colors } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  const chats = useChatStore((state) => state.chats);
  const [activeTab, setActiveTab] = useState<'files' | 'plan'>('plan');
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const currentChat = chats.find(c => c.id === chatId);
  const participants = currentChat?.participants || [];

  useEffect(() => {
    if (chatId) fetchTasks();
  }, [chatId]);

  const fetchTasks = async () => {
    if (!chatId) return;
    try {
      const { data, error } = await supabase
        .from('tasks')
        .select('*')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!error && data) setTasks(data);
    } catch (err) {
      if (__DEV__) console.warn('Failed to fetch tasks:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleVideoCall = () => { if (chatId) router.push({ pathname: '/call/[id]', params: { id: chatId } }); };
  const handleAudioCall = () => { if (chatId) router.push({ pathname: '/call/[id]', params: { id: chatId, isVideo: 'false' } }); };

  const kanbanColumns = [
    { title: 'К выполнению', key: 'todo', color: '#FF6B6B' },
    { title: 'В процессе', key: 'in_progress', color: '#FFD93D' },
    { title: 'Готово', key: 'done', color: '#6BCB77' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, borderLeftColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Командный центр</Text>
        {onClose && (
          <Pressable onPress={onClose}>
            <Ionicons name="close" size={24} color={colors.icon} />
          </Pressable>
        )}
      </View>

      {/* Tabs */}
      <View style={[styles.tabsContainer, { borderBottomColor: colors.border }]}>
        <Pressable
          style={[styles.tab, activeTab === 'files' && [styles.activeTab, { borderBottomColor: colors.primary }]]}
          onPress={() => setActiveTab('files')}
        >
          <Ionicons name="document-outline" size={16} color={activeTab === 'files' ? colors.primary : colors.icon} />
          <Text style={[styles.tabText, { color: colors.textSecondary }, activeTab === 'files' && { color: colors.text }]}>Файлы</Text>
        </Pressable>
        <Pressable
          style={[styles.tab, activeTab === 'plan' && [styles.activeTab, { borderBottomColor: colors.primary }]]}
          onPress={() => setActiveTab('plan')}
        >
          <Ionicons name="calendar-outline" size={16} color={activeTab === 'plan' ? colors.primary : colors.icon} />
          <Text style={[styles.tabText, { color: colors.textSecondary }, activeTab === 'plan' && { color: colors.text }]}>План</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeTab === 'plan' ? (
          <>
            {/* Kanban Section */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>План</Text>
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
              </View>
              <View style={styles.kanbanBoard}>
                {kanbanColumns.map((col) => {
                  const colTasks = tasks.filter(t => t.status === col.key);
                  return (
                    <View key={col.key} style={[styles.kanbanColumn, { backgroundColor: colors.surfaceSecondary }]}>
                      <View style={styles.kanbanColHeader}>
                        <View style={[styles.kanbanDot, { backgroundColor: col.color }]} />
                        <Text style={[styles.kanbanColTitle, { color: colors.textSecondary }]}>{col.title}</Text>
                      </View>
                      {colTasks.length > 0 ? colTasks.map((task) => (
                        <View key={task.id} style={[styles.kanbanCard, { backgroundColor: colors.border }]}>
                          <Text style={[styles.kanbanCardText, { color: colors.text }]} numberOfLines={2}>
                            {task.title || task.label}
                          </Text>
                        </View>
                      )) : (
                        <View style={[styles.kanbanCard, { backgroundColor: colors.border, opacity: 0.3 }]} />
                      )}
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Members Section */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Участники</Text>
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
              </View>
              <View style={styles.membersRow}>
                {participants.length > 0 ? participants.map((p) => (
                  <View key={p.id} style={styles.memberItem}>
                    <Avatar uri={p.avatar} name={p.name} size="sm" />
                    {p.isOnline && <View style={[styles.onlineDot, { backgroundColor: colors.online }]} />}
                  </View>
                )) : (
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>Нет участников</Text>
                )}
              </View>
            </View>

            {/* Connect Section */}
            {chatId && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Связь</Text>
                  <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
                </View>
                <View style={styles.connectRow}>
                  <View style={styles.connectBtnWrapper}>
                    <Pressable style={[styles.connectBtn, { backgroundColor: colors.surfaceSecondary }]} onPress={handleVideoCall}>
                      <Ionicons name="videocam" size={24} color={colors.primary} />
                    </Pressable>
                    <Text style={[styles.connectLabel, { color: colors.textSecondary }]}>Видео</Text>
                  </View>
                  <View style={styles.connectBtnWrapper}>
                    <Pressable style={[styles.connectBtn, { backgroundColor: colors.surfaceSecondary }]} onPress={handleAudioCall}>
                      <Ionicons name="call" size={24} color={colors.icon} />
                    </Pressable>
                    <Text style={[styles.connectLabel, { color: colors.textSecondary }]}>Аудио</Text>
                  </View>
                  <View style={styles.connectBtnWrapper}>
                    <Pressable style={[styles.connectBtn, { backgroundColor: colors.surfaceSecondary }]}>
                      <Ionicons name="desktop-outline" size={24} color={colors.icon} />
                    </Pressable>
                    <Text style={[styles.connectLabel, { color: colors.textSecondary }]}>Экран</Text>
                  </View>
                </View>
              </View>
            )}

            {/* AI Toolkit Section */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>ИИ Инструменты</Text>
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
              </View>
              <View style={[styles.aiToolkitList, { backgroundColor: colors.surfaceSecondary }]}>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]}>
                  <Ionicons name="language-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Перевести тренд</Text>
                </Pressable>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]}>
                  <Ionicons name="code-slash-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Улучшить код</Text>
                </Pressable>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]}>
                  <Ionicons name="book-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Поиск по базе</Text>
                </Pressable>
                <Pressable style={[styles.aiAction]}>
                  <Ionicons name="color-wand-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Создать ассет</Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : (
          /* Files Tab */
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Файлы</Text>
            </View>
            <View style={[styles.emptyState, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="document-text-outline" size={48} color={colors.textTertiary} />
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Файлы пока не загружены</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 320,
    height: '100%',
    borderLeftWidth: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Layout.spacing.lg,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  tabsContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: Layout.spacing.lg,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    marginRight: 24,
    gap: 8,
  },
  activeTab: {
    borderBottomWidth: 2,
  },
  tabText: {
    fontWeight: '600',
    fontSize: 14,
  },
  content: {
    padding: Layout.spacing.lg,
    gap: 24,
  },
  section: {},
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  kanbanBoard: {
    flexDirection: 'row',
    gap: 8,
  },
  kanbanColumn: {
    flex: 1,
    borderRadius: 8,
    padding: 8,
    gap: 6,
    minHeight: 100,
  },
  kanbanColHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  kanbanDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  kanbanColTitle: {
    fontSize: 11,
    fontWeight: '600',
  },
  kanbanCard: {
    padding: 8,
    borderRadius: 6,
    minHeight: 36,
    justifyContent: 'center',
  },
  kanbanCardText: {
    fontSize: 10,
    fontWeight: '500',
  },
  membersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  memberItem: {
    position: 'relative',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  connectRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  connectBtnWrapper: {
    alignItems: 'center',
    gap: 8,
  },
  connectBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  aiToolkitList: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  aiAction: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  aiActionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    borderRadius: 12,
  },
  emptyText: {
    fontSize: 14,
    marginTop: 12,
  },
});

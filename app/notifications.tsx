// ============================================================
// Notifications — actionable inbox (unread chats, due tasks, plan warning)
// ============================================================

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, GlobalSidebar } from '@/components/ui';
import { Layout } from '@/constants/Layout';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useResponsive } from '@/hooks/useResponsive';
import { supabase } from '@/lib/supabase';
import { useBillingStore } from '@/store/useBillingStore';
import { useChatStore } from '@/store/useChatStore';
import { useOrgStore } from '@/store/useOrgStore';
import type { Chat } from '@/types';

interface InboxTask {
  id: string;
  title: string;
  status: string;
  dueDate: string;
  chatId: string;
}

const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'май', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

// Legacy boards only ever use Kanban/Review/Project. Anything explicitly
// marked as finished is hidden; every other row counts as active.
const RESOLVED_STATUSES = new Set(['done', 'resolved', 'completed', 'closed']);

const TASK_STATUS_LABELS: Record<string, string> = {
  Kanban: 'Канбан',
  Review: 'Ревью',
  Project: 'Проект',
};

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function describeError(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';
  return message || fallback;
}

function formatMessageTime(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const today = toDateKey(new Date());
  if (toDateKey(date) === today) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}`;
}

function formatDueDate(dueDate: string): { label: string; overdue: boolean } {
  const today = toDateKey(new Date());
  if (dueDate === today) return { label: 'Сегодня', overdue: false };

  const [year, month, day] = dueDate.split('-').map(Number);
  const dateLabel = Number.isFinite(month) && Number.isFinite(day)
    ? `${day} ${MONTHS_SHORT[month - 1] || ''}`.trim()
    : dueDate;

  if (dueDate < today) {
    return { label: `Просрочено · ${dateLabel}`, overdue: true };
  }
  return { label: dateLabel, overdue: false };
}

function chatDisplayName(chat: Chat): string {
  return chat.displayName || chat.groupName || chat.participants?.[0]?.name || 'Чат';
}

function chatAvatar(chat: Chat): string | undefined {
  return chat.groupAvatar || chat.participants?.[0]?.avatar;
}

function messagePreview(message: Chat['lastMessage']): string {
  if (!message) return 'Нет сообщений';
  const text = message.text?.trim();
  if (text) return text;
  switch (message.type) {
    case 'image':
      return 'Фото';
    case 'video':
      return 'Видео';
    case 'voice':
      return 'Голосовое сообщение';
    case 'file':
      return 'Файл';
    case 'gif':
      return 'GIF';
    case 'sticker':
      return 'Стикер';
    case 'task':
      return 'Задача';
    default:
      return 'Без текста';
  }
}

export default function NotificationsScreen() {
  const { colors } = useAppTheme();
  const { showGlobalSidebar, contentMaxWidth } = useResponsive();

  const chats = useChatStore((state) => state.chats);
  const isChatsLoading = useChatStore((state) => state.isChatsLoading);
  const chatLoadError = useChatStore((state) => state.chatLoadError);
  const fetchChats = useChatStore((state) => state.fetchChats);
  const ensureChat = useChatStore((state) => state.ensureChat);

  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const billing = useBillingStore((state) => state.billing);
  const fetchBilling = useBillingStore((state) => state.fetchBilling);

  const [tasks, setTasks] = useState<InboxTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksLoadedOnce, setTasksLoadedOnce] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [billingWorkspaceId, setBillingWorkspaceId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const tasksRequestRef = useRef(0);
  const billingRequestRef = useRef(0);

  const loadTasks = useCallback(async () => {
    const requestId = ++tasksRequestRef.current;
    setTasksLoading(true);
    setTasksError(null);
    try {
      // due_date is a DATE column, so the ISO day is a safe inclusive bound.
      const today = toDateKey(new Date());
      const { data, error } = await supabase
        .from('tasks')
        .select('id, label, status, due_date, chat_id')
        .not('chat_id', 'is', null)
        .lte('due_date', today)
        .order('due_date', { ascending: true })
        .limit(100);

      if (error) throw error;
      if (requestId !== tasksRequestRef.current) return;

      const next: InboxTask[] = (data || [])
        .filter((row: any) => {
          if (!row?.chat_id || !row?.due_date) return false;
          return !RESOLVED_STATUSES.has(String(row.status || '').toLowerCase());
        })
        .map((row: any) => ({
          id: row.id,
          title: row.label || 'Задача',
          status: row.status || 'Kanban',
          dueDate: row.due_date,
          chatId: row.chat_id,
        }));

      setTasks(next);
      setTasksLoadedOnce(true);
    } catch (error) {
      if (requestId !== tasksRequestRef.current) return;
      setTasks([]);
      setTasksError(describeError(error, 'Не удалось загрузить задачи.'));
      setTasksLoadedOnce(true);
    } finally {
      if (requestId === tasksRequestRef.current) setTasksLoading(false);
    }
  }, []);

  // The billing store has no workspace id, so remember which workspace its
  // snapshot belongs to. Otherwise a switch could briefly show another
  // workspace's usage as this one's warning.
  const syncBilling = useCallback(async () => {
    const requestId = ++billingRequestRef.current;
    if (!activeWorkspaceId) {
      setBillingWorkspaceId(null);
      return;
    }
    const result = await fetchBilling(activeWorkspaceId);
    if (requestId !== billingRequestRef.current) return;
    setBillingWorkspaceId(result ? activeWorkspaceId : null);
  }, [activeWorkspaceId, fetchBilling]);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchChats(), loadTasks(), syncBilling()]);
    } finally {
      setRefreshing(false);
    }
  }, [fetchChats, loadTasks, syncBilling]);

  // Refresh whenever the inbox is opened, so unread counts and due dates are
  // never a stale snapshot from another screen.
  useFocusEffect(
    useCallback(() => {
      void fetchChats();
      void loadTasks();
      void syncBilling();
    }, [fetchChats, loadTasks, syncBilling]),
  );

  const openChat = useCallback(async (chatId: string) => {
    await ensureChat(chatId);
    router.push(`/chat/${chatId}`);
  }, [ensureChat]);

  const openBilling = useCallback(() => {
    // Billing lives outside the generated typed-route list, same as the
    // existing workspace screen's link.
    router.push((
      activeWorkspaceId
        ? `/workspace/billing?id=${encodeURIComponent(activeWorkspaceId)}`
        : '/workspace/billing'
    ) as any);
  }, [activeWorkspaceId]);

  const chatNames = useMemo(
    () => new Map(chats.map((chat) => [chat.id, chatDisplayName(chat)])),
    [chats],
  );

  const unreadChats = useMemo(() => {
    const stamp = (chat: Chat) => {
      const value = chat.lastMessage?.createdAt || chat.updatedAt || chat.createdAt;
      const time = new Date(value).getTime();
      return Number.isFinite(time) ? time : 0;
    };
    return chats
      .filter((chat) => chat.unreadCount > 0 && chat.isArchived !== true && chat.isSaved !== true)
      .sort((a, b) => stamp(b) - stamp(a));
  }, [chats]);

  const dueTasks = useMemo(
    () => tasks.map((task) => ({
      ...task,
      chatName: chatNames.get(task.chatId) || 'Чат',
    })),
    [chatNames, tasks],
  );

  const unreadTotal = unreadChats.reduce((sum, chat) => sum + (chat.unreadCount || 0), 0);

  const aiUsed = Number(billing?.usage?.ai_actions) || 0;
  const aiLimit = Number(billing?.limits?.ai_actions) || 0;
  const aiRatio = aiLimit > 0 ? aiUsed / aiLimit : 0;
  const usagePercent = Math.min(100, Math.round(aiRatio * 100));
  const showUsageWarning =
    Boolean(activeWorkspaceId) &&
    billingWorkspaceId === activeWorkspaceId &&
    aiLimit > 0 &&
    aiRatio >= 0.8;

  const errors = [chatLoadError, tasksError].filter((value): value is string => Boolean(value));
  const initialLoading =
    (isChatsLoading && chats.length === 0) ||
    (tasksLoading && !tasksLoadedOnce);
  const hasContent = unreadChats.length > 0 || dueTasks.length > 0 || showUsageWarning;
  const attentionCount = unreadTotal + dueTasks.length + (showUsageWarning ? 1 : 0);
  const subtitle = attentionCount > 0 ? `Требуют внимания: ${attentionCount}` : 'Всё под контролем';

  const retry = () => {
    void fetchChats();
    void loadTasks();
    void syncBilling();
  };

  const renderUnreadSection = () => {
    if (unreadChats.length === 0) return null;
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="chatbubbles-outline" size={16} color={colors.primary} />
          </View>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Непрочитанные чаты</Text>
          <View style={[styles.countPill, { backgroundColor: colors.primary + '18' }]}>
            <Text style={[styles.countText, { color: colors.primary }]}>{unreadChats.length}</Text>
          </View>
        </View>

        <View style={styles.cardList}>
          {unreadChats.map((chat) => {
            const name = chatDisplayName(chat);
            const time = formatMessageTime(
              chat.lastMessage?.createdAt || chat.updatedAt || chat.createdAt,
            );
            return (
              <Pressable
                key={chat.id}
                onPress={() => void openChat(chat.id)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.rowPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Открыть чат ${name}, непрочитанных: ${chat.unreadCount}`}
              >
                <Avatar name={name} uri={chatAvatar(chat)} size="md" />
                <View style={styles.rowBody}>
                  <View style={styles.rowTop}>
                    <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                      {name}
                    </Text>
                    {time ? (
                      <Text style={[styles.rowTime, { color: colors.textTertiary }]}>{time}</Text>
                    ) : null}
                  </View>
                  <View style={styles.rowBottom}>
                    <Text
                      style={[styles.rowPreview, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {messagePreview(chat.lastMessage)}
                    </Text>
                    <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.unreadBadgeText, { color: colors.onPrimary }]}>
                        {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                      </Text>
                    </View>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderTasksSection = () => {
    if (dueTasks.length === 0) return null;
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.warning + '24' }]}>
            <Ionicons name="checkbox-outline" size={16} color={colors.warning} />
          </View>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Задачи со сроком</Text>
          <View style={[styles.countPill, { backgroundColor: colors.warning + '24' }]}>
            <Text style={[styles.countText, { color: colors.textSecondary }]}>{dueTasks.length}</Text>
          </View>
        </View>

        <View style={styles.cardList}>
          {dueTasks.map((task) => {
            const due = formatDueDate(task.dueDate);
            const statusColor =
              task.status === 'Review'
                ? colors.warning
                : task.status === 'Project'
                  ? colors.info
                  : colors.primary;
            return (
              <Pressable
                key={task.id}
                onPress={() => void openChat(task.chatId)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.rowPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Открыть чат по задаче «${task.title}», срок ${due.label}`}
              >
                <View style={[styles.taskIcon, { backgroundColor: statusColor + '18' }]}>
                  <Ionicons name="checkbox-outline" size={20} color={statusColor} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
                    {task.title}
                  </Text>
                  <View style={styles.taskMetaRow}>
                    <Ionicons name="chatbubble-outline" size={12} color={colors.textTertiary} />
                    <Text
                      style={[styles.taskMetaText, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {task.chatName}
                    </Text>
                    <View style={[styles.dot, { backgroundColor: colors.border }]} />
                    <Text
                      style={[
                        styles.taskMetaText,
                        { color: due.overdue ? colors.error : colors.textSecondary },
                        due.overdue && styles.taskOverdueText,
                      ]}
                    >
                      {due.label}
                    </Text>
                  </View>
                </View>
                <View style={[styles.statusPill, { backgroundColor: statusColor + '18' }]}>
                  <Text style={[styles.statusText, { color: statusColor }]}>
                    {TASK_STATUS_LABELS[task.status] || task.status}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderUsageWarning = () => {
    if (!showUsageWarning) return null;
    const exhausted = aiRatio >= 1;
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="sparkles-outline" size={16} color={colors.primary} />
          </View>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Лимит AI</Text>
        </View>

        <Pressable
          onPress={openBilling}
          style={({ pressed }) => [
            styles.warningCard,
            { backgroundColor: colors.surface, borderColor: colors.warning + '66' },
            pressed && styles.rowPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Открыть тариф и лимиты. Использовано ${aiUsed} из ${aiLimit} AI-действий`}
        >
          <View style={[styles.warningIcon, { backgroundColor: colors.warning + '24' }]}>
            <Ionicons name="alert-circle-outline" size={21} color={colors.warning} />
          </View>
          <View style={styles.warningBody}>
            <Text style={[styles.warningTitle, { color: colors.text }]}>
              {exhausted ? 'Лимит AI исчерпан' : 'AI-лимит почти исчерпан'}
            </Text>
            <Text style={[styles.warningText, { color: colors.textSecondary }]}>
              {exhausted
                ? `Использовано ${aiUsed} из ${aiLimit} AI-действий. Новые действия могут быть отклонены.`
                : `Использовано ${aiUsed} из ${aiLimit} AI-действий (${usagePercent}%).`}
            </Text>
            <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSecondary }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: exhausted ? colors.error : colors.warning,
                    width: `${Math.max(usagePercent, 2)}%`,
                  },
                ]}
              />
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
        </Pressable>
      </View>
    );
  };

  const renderErrorState = () => (
    <View style={styles.stateContainer}>
      <View style={[styles.stateIcon, { backgroundColor: colors.error + '18' }]}>
        <Ionicons name="cloud-offline-outline" size={30} color={colors.error} />
      </View>
      <Text style={[styles.stateTitle, { color: colors.text }]}>
        Не удалось загрузить уведомления
      </Text>
      <Text style={[styles.stateText, { color: colors.textSecondary }]}>
        {errors.join('\n')}
      </Text>
      <Pressable
        onPress={retry}
        style={[styles.retryButton, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
        accessibilityLabel="Повторить загрузку"
      >
        <Ionicons name="refresh" size={17} color={colors.onPrimary} />
        <Text style={[styles.retryText, { color: colors.onPrimary }]}>Повторить</Text>
      </Pressable>
    </View>
  );

  const renderEmptyState = () => (
    <View style={styles.stateContainer}>
      <View style={[styles.stateIcon, { backgroundColor: colors.primary + '18' }]}>
        <Ionicons name="notifications-off-outline" size={30} color={colors.primary} />
      </View>
      <Text style={[styles.stateTitle, { color: colors.text }]}>Нет новых уведомлений</Text>
      <Text style={[styles.stateText, { color: colors.textSecondary }]}>
        Здесь появятся непрочитанные чаты, задачи со сроком и предупреждения о лимитах плана.
      </Text>
      <Pressable
        onPress={retry}
        style={[styles.retryButton, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth }]}
        accessibilityRole="button"
        accessibilityLabel="Обновить уведомления"
      >
        <Ionicons name="refresh" size={17} color={colors.primary} />
        <Text style={[styles.retryText, { color: colors.primary }]}>Обновить</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.contentRow}>
          {showGlobalSidebar && <GlobalSidebar />}

          <View style={styles.main}>
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={12}
                style={styles.backButton}
                accessibilityRole="button"
                accessibilityLabel="Назад"
              >
                <Ionicons name="chevron-back" size={26} color={colors.primary} />
              </Pressable>
              <View style={styles.titleBlock}>
                <Text style={[styles.headerTitle, { color: colors.text }]}>Уведомления</Text>
                <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
                  {subtitle}
                </Text>
              </View>
              <Pressable
                onPress={() => void refreshAll()}
                hitSlop={8}
                disabled={refreshing}
                style={styles.refreshButton}
                accessibilityRole="button"
                accessibilityLabel="Обновить уведомления"
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="refresh" size={21} color={colors.primary} />
                )}
              </Pressable>
            </View>

            <View style={[styles.content, { maxWidth: contentMaxWidth }]}>
              <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => void refreshAll()}
                    tintColor={colors.primary}
                    colors={[colors.primary]}
                    progressBackgroundColor={colors.surface}
                  />
                }
              >
                {initialLoading ? (
                  <View style={styles.stateContainer}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                      Собираем уведомления…
                    </Text>
                  </View>
                ) : errors.length > 0 && !hasContent ? (
                  renderErrorState()
                ) : (
                  <>
                    {errors.length > 0 ? (
                      <View
                        style={[
                          styles.errorBanner,
                          { backgroundColor: colors.error + '14', borderColor: colors.error + '55' },
                        ]}
                      >
                        <Ionicons name="alert-circle-outline" size={17} color={colors.error} />
                        <Text
                          style={[styles.errorBannerText, { color: colors.text }]}
                          numberOfLines={3}
                        >
                          {errors.join(' ')}
                        </Text>
                        <Pressable onPress={retry} hitSlop={8} accessibilityRole="button">
                          <Text style={[styles.errorBannerAction, { color: colors.primary }]}>
                            Повторить
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    {renderUsageWarning()}
                    {renderUnreadSection()}
                    {renderTasksSection()}
                    {!hasContent ? renderEmptyState() : null}
                  </>
                )}
              </ScrollView>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentRow: {
    flex: 1,
    flexDirection: 'row',
  },
  main: {
    flex: 1,
    minWidth: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    height: Platform.OS === 'ios' ? 52 : 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 36,
  },
  titleBlock: {
    flex: 1,
    gap: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: Layout.fontWeight.bold,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.medium,
  },
  refreshButton: {
    width: 36,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: Layout.spacing.md,
  },
  scrollContent: {
    paddingTop: Layout.spacing.lg,
    paddingBottom: Layout.spacing['3xl'],
    flexGrow: 1,
    gap: Layout.spacing.xl,
  },
  section: {
    gap: Layout.spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.xs,
  },
  sectionIcon: {
    width: 26,
    height: 26,
    borderRadius: Layout.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  countPill: {
    minWidth: 24,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.bold,
    fontVariant: ['tabular-nums'],
  },
  cardList: {
    gap: Layout.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowPressed: {
    opacity: 0.72,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  rowTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  rowTime: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  rowPreview: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.bold,
    fontVariant: ['tabular-nums'],
  },
  taskIcon: {
    width: Layout.avatar.md,
    height: Layout.avatar.md,
    borderRadius: Layout.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minWidth: 0,
  },
  taskMetaText: {
    fontSize: 12,
    flexShrink: 1,
  },
  taskOverdueText: {
    fontWeight: Layout.fontWeight.semibold,
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  statusPill: {
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: 4,
    borderRadius: Layout.radius.chip,
  },
  statusText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  warningIcon: {
    width: Layout.avatar.md,
    height: Layout.avatar.md,
    borderRadius: Layout.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningBody: {
    flex: 1,
    gap: 4,
  },
  warningTitle: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  warningText: {
    fontSize: 12,
    lineHeight: 17,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 3,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  errorBannerAction: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  stateContainer: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing['3xl'],
    paddingHorizontal: Layout.spacing.xl,
    gap: Layout.spacing.sm,
  },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: Layout.radius['2xl'],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.xs,
  },
  stateTitle: {
    fontSize: Layout.fontSize.md,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
  },
  stateText: {
    fontSize: Layout.fontSize.sm,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
    marginTop: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
  },
  retryText: {
    fontSize: Layout.fontSize.sm,
    fontWeight: Layout.fontWeight.semibold,
  },
});

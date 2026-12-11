import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Modal } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import { useChatStore } from '@/store/useChatStore';
import { useWorkspaceStore, type KanbanCard } from '@/store/useWorkspaceStore';
import { useCallStore } from '@/store/useCallStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { platformAlert } from '@/lib/platformAlert';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { fetchChatMediaPage, type ChatMediaItem } from '@/lib/chatMediaGallery';
import { openExternal } from '@/lib/openExternal';
import { formatFileSize } from '@/utils';
import { useGitHubAPI } from '@/hooks/useGitHubAPI';
import { useWorkFeeds, type WorkFeedRow } from '@/hooks/useWorkFeeds';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useOrgStore } from '@/store/useOrgStore';
import { useBillingStore } from '@/store/useBillingStore';

const EMPTY_TASKS: KanbanCard[] = [];

const formatFeedDate = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU');
};

const WIDGET_TOGGLES = [
  { key: 'plan', label: 'План и kanban' },
  { key: 'calendar', label: 'Календарь' },
  { key: 'members', label: 'Участники' },
  { key: 'connect', label: 'Связь' },
  { key: 'ai', label: 'ИИ Инструменты' },
] as const;

type HiddenWidgets = Record<string, boolean>;

interface Props {
  chatId?: string;
  onClose?: () => void;
}

export function WidgetsPanel({ chatId, onClose }: Props) {
  const { colors } = useAppTheme();
  const chats = useChatStore((state) => state.chats);
  const selectedTasks = useWorkspaceStore((state) => chatId ? state.tasks[chatId] : undefined);
  const workspaceTasks = selectedTasks ?? EMPTY_TASKS;
  const startCall = useCallStore((state) => state.startCall);
  const allowScreenShare = useSettingsStore((state) => state.screenSharing);
  const [activeTab, setActiveTab] = useState<'files' | 'plan' | 'feeds'>('plan');
  const [chatTasks, setChatTasks] = useState<KanbanCard[]>([]);
  const user = useAuthStore((state) => state.user);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const billing = useBillingStore((state) => state.billing);
  const fetchBilling = useBillingStore((state) => state.fetchBilling);
  const [hiddenWidgets, setHiddenWidgets] = useState<HiddenWidgets>({});
  const [showWidgetSettings, setShowWidgetSettings] = useState(false);
  const [chatFiles, setChatFiles] = useState<ChatMediaItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const github = useGitHubAPI();
  const githubIntegration = useIntegrationStore((state) => state.integrations.find((item) => item.id === 'github'));
  const githubReady = Boolean(githubIntegration?.config?.token && githubIntegration?.config?.repo);
  const workFeeds = useWorkFeeds();

  const currentChat = chats.find(c => c.id === chatId);
  const participants = currentChat?.participants || [];

  // Team Hub Plan: real tasks linked to this chat, including changes made on
  // the project board. RLS allows chat members to read task rows with chat_id.
  useEffect(() => {
    if (!chatId) {
      setChatTasks([]);
      return;
    }
    let cancelled = false;

    const load = async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('id, label, color, status, due_date, created_at')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: true });
      if (cancelled || error || !data) return;
      setChatTasks(
        data.map((row: any) => ({
          id: row.id,
          label: row.label || 'Задача',
          color: row.color || '#22D3EE',
          status: (row.status || 'Kanban') as KanbanCard['status'],
          dueDate: row.due_date || null,
        })),
      );
    };

    void load();
    const channel = supabase
      .channel(`chat-tasks:${chatId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `chat_id=eq.${chatId}` },
        () => { void load(); },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [chatId]);

  const tasksForChat = chatId ? chatTasks : workspaceTasks;
  const upcomingTasks = tasksForChat
    .filter((task) => Boolean(task.dueDate))
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));

  // Team Hub Files: real documents shared in this chat, signed URLs included
  // by the gallery helper. Refreshes when the tab is opened.
  useEffect(() => {
    if (!chatId || activeTab !== 'files') return;
    let cancelled = false;
    setIsLoadingFiles(true);
    fetchChatMediaPage(chatId, 'file', { limit: 30 })
      .then((page) => {
        if (!cancelled) setChatFiles(page.items);
      })
      .catch((error) => {
        if (__DEV__) console.warn('[TeamHub] Failed to load files:', error);
        if (!cancelled) setChatFiles([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, activeTab]);

  // Feeds tab: pull GitHub PRs/issues plus Jira/Linear assigned issues only
  // when the tab is opened. Unconfigured providers are skipped by the hook.
  useEffect(() => {
    if (activeTab !== 'feeds') return;
    if (githubReady) {
      void github.fetchPRs();
      void github.fetchIssues();
    }
    void workFeeds.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, githubReady, workFeeds.refresh]);

  const githubRows = [
    ...github.prs.map((pr) => ({
      id: `pr-${pr.id}`,
      kind: 'PR' as const,
      title: `#${pr.number} ${pr.title}`,
      state: pr.state,
      author: pr.user?.login || '',
      createdAt: pr.created_at,
      url: pr.html_url,
    })),
    ...github.issues.map((issue) => ({
      id: `issue-${issue.id}`,
      kind: 'Issue' as const,
      title: `#${issue.number} ${issue.title}`,
      state: issue.state,
      author: issue.user?.login || '',
      createdAt: issue.created_at,
      url: issue.html_url,
    })),
  ]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 10);

  const refreshFeeds = () => {
    if (githubReady) {
      void github.fetchPRs();
      void github.fetchIssues();
    }
    void workFeeds.refresh();
  };

  const renderWorkFeedRows = (
    rows: WorkFeedRow[],
    icon: 'albums-outline' | 'shapes-outline',
  ) => (
    <View style={{ gap: 7 }}>
      {rows.map((row) => (
        <Pressable
          key={row.id}
          style={({ pressed }) => [
            styles.feedRow,
            { backgroundColor: colors.surfaceSecondary, opacity: pressed ? 0.75 : 1 },
          ]}
          onPress={() => {
            if (row.url) void openExternal(row.url);
          }}
        >
          <View style={[styles.feedIconBox, { backgroundColor: colors.surface }]}>
            <Ionicons name={icon} size={17} color={colors.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.feedTitle, { color: colors.text }]} numberOfLines={2}>
              {row.title}
            </Text>
            <Text style={[styles.feedMeta, { color: colors.textSecondary }]} numberOfLines={1}>
              {[row.kind, row.state, formatFeedDate(row.updatedAt)].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const cacheKey = `team-hub-hidden-${user.id}`;

    AsyncStorage.getItem(cacheKey)
      .then((raw) => {
        if (cancelled || !raw) return;
        try {
          setHiddenWidgets(JSON.parse(raw) as HiddenWidgets);
        } catch {}
      })
      .catch(() => undefined);

    void (async () => {
      try {
        const { data } = await supabase
          .from('team_hub_preferences')
          .select('hidden')
          .eq('user_id', user.id)
          .maybeSingle();
        if (cancelled || !data?.hidden) return;
        setHiddenWidgets(data.hidden as HiddenWidgets);
        void AsyncStorage.setItem(cacheKey, JSON.stringify(data.hidden));
      } catch {
        // Offline/cache-only works.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const widgetLimit = billing?.limits?.widgets ?? 0;
  const visibleWidgetCount = WIDGET_TOGGLES.filter((widget) => !hiddenWidgets[widget.key]).length;
  const atWidgetLimit = widgetLimit > 0 && visibleWidgetCount >= widgetLimit;

  useEffect(() => {
    if (activeWorkspaceId) void fetchBilling(activeWorkspaceId);
  }, [activeWorkspaceId, fetchBilling]);

  const toggleWidget = (key: string) => {
    if (!hiddenWidgets[key] && atWidgetLimit) {
      platformAlert(
        'Лимит тарифа',
        `План ${billing?.planName || 'Free'} допускает ${widgetLimit} виджетов. Скрыйте один или обновите тариф.`,
      );
      return;
    }
    setHiddenWidgets((previous) => {
      const next = { ...previous, [key]: !previous[key] };
      if (user) {
        const cacheKey = `team-hub-hidden-${user.id}`;
        void AsyncStorage.setItem(cacheKey, JSON.stringify(next));
        void supabase
          .from('team_hub_preferences')
          .upsert(
            { user_id: user.id, hidden: next, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' },
          )
          .then(({ error }) => {
            if (error && __DEV__) console.warn('[TeamHub] Failed to save widget visibility:', error.message);
          });
      }
      return next;
    });
  };

  const resetWidgets = () => {
    setHiddenWidgets({});
    if (user) {
      const cacheKey = `team-hub-hidden-${user.id}`;
      void AsyncStorage.setItem(cacheKey, '{}');
      void supabase
        .from('team_hub_preferences')
        .upsert(
          { user_id: user.id, hidden: {}, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        );
    }
  };

  const handleStartCall = async (type: 'voice' | 'video', withScreenShare = false) => {
    if (!chatId) return;
    try {
      const callId = await startCall(chatId, type);
      const call = useCallStore.getState().activeCall;
      router.push({
        pathname: '/call/[id]',
        params: {
          id: chatId,
          isVideo: type === 'video' ? 'true' : 'false',
          callId,
          roomName: call?.roomName || `call-${callId}`,
          screenShare: withScreenShare ? 'true' : 'false',
        },
      });
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось начать звонок.');
    }
  };
  const handleVideoCall = () => handleStartCall('video');
  const handleAudioCall = () => handleStartCall('voice');
  const handleScreenShare = () => handleStartCall('video', true);
  const openAssistant = (prompt: string) => {
    router.push({ pathname: '/assistant', params: { prompt } });
  };

  const kanbanColumns = [
    { title: 'К выполнению', key: 'todo', color: '#FF6B6B' },
    { title: 'В процессе', key: 'in_progress', color: '#FFD93D' },
    { title: 'Готово', key: 'done', color: '#6BCB77' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, borderLeftColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Командный центр</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable onPress={() => setShowWidgetSettings(true)} hitSlop={8}>
            <Ionicons name="options-outline" size={20} color={colors.icon} />
          </Pressable>
          {onClose && (
            <Pressable onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.icon} />
            </Pressable>
          )}
        </View>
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
        <Pressable
          style={[styles.tab, activeTab === 'feeds' && [styles.activeTab, { borderBottomColor: colors.primary }]]}
          onPress={() => setActiveTab('feeds')}
        >
          <Ionicons name="logo-github" size={16} color={activeTab === 'feeds' ? colors.primary : colors.icon} />
          <Text style={[styles.tabText, { color: colors.textSecondary }, activeTab === 'feeds' && { color: colors.text }]}>Фиды</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeTab === 'plan' ? (
          <>
            {/* Kanban Section */}
            <View style={[styles.section, hiddenWidgets.plan && { display: 'none' }]}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>План</Text>
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
              </View>
              <View style={styles.kanbanBoard}>
                {kanbanColumns.map((col) => {
                  const colTasks = tasksForChat.filter((task) => {
                    const normalizedStatus = task.status === 'Kanban'
                      ? 'todo'
                      : task.status === 'Review'
                        ? 'in_progress'
                        : 'done';
                    return normalizedStatus === col.key;
                  });
                  return (
                    <View key={col.key} style={[styles.kanbanColumn, { backgroundColor: colors.surfaceSecondary }]}>
                      <View style={styles.kanbanColHeader}>
                        <View style={[styles.kanbanDot, { backgroundColor: col.color }]} />
                        <Text style={[styles.kanbanColTitle, { color: colors.textSecondary }]}>{col.title}</Text>
                      </View>
                      {colTasks.length > 0 ? colTasks.map((task) => (
                        <View key={task.id} style={[styles.kanbanCard, { backgroundColor: colors.border }]}>
                          <Text style={[styles.kanbanCardText, { color: colors.text }]} numberOfLines={2}>
                            {task.label}
                          </Text>
                        </View>
                      )) : (
                        null
                      )}
                    </View>
                  );
                })}
              </View>
              {tasksForChat.length === 0 && (
                <View style={[styles.emptyPlan, { backgroundColor: colors.surfaceSecondary }]}>
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Задачи для этого чата не привязаны к проекту.</Text>
                  <Pressable onPress={() => router.push('/projects')}>
                    <Text style={[styles.emptyLink, { color: colors.primary }]}>Открыть рабочие пространства</Text>
                  </Pressable>
                </View>
              )}
            </View>

            {/* Calendar Section */}
            <View style={[styles.section, hiddenWidgets.calendar && { display: 'none' }]}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Календарь</Text>
                <Ionicons name="calendar-outline" size={16} color={colors.icon} />
              </View>
              {upcomingTasks.length === 0 ? (
                <Text style={[styles.calendarEmpty, { color: colors.textSecondary }]}>
                  Нет задач со сроком
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {upcomingTasks.slice(0, 6).map((task) => (
                    <View key={task.id} style={[styles.calendarRow, { backgroundColor: colors.surfaceSecondary }]}>
                      <View style={[styles.calendarDot, { backgroundColor: task.color || colors.primary }]} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.calendarTask, { color: colors.text }]} numberOfLines={1}>
                          {task.label}
                        </Text>
                        <Text style={[styles.calendarDate, { color: colors.textSecondary }]}>
                          {new Date(String(task.dueDate)).toLocaleDateString('ru-RU', {
                            day: '2-digit',
                            month: 'short',
                          })}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Members Section */}
            <View style={[styles.section, hiddenWidgets.members && { display: 'none' }]}>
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
              <View style={[styles.section, hiddenWidgets.connect && { display: 'none' }]}>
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
                  {allowScreenShare && (
                    <View style={styles.connectBtnWrapper}>
                      <Pressable style={[styles.connectBtn, { backgroundColor: colors.surfaceSecondary }]} onPress={handleScreenShare}>
                        <Ionicons name="desktop-outline" size={24} color={colors.icon} />
                      </Pressable>
                      <Text style={[styles.connectLabel, { color: colors.textSecondary }]}>Экран</Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* AI Toolkit Section */}
            <View style={[styles.section, hiddenWidgets.ai && { display: 'none' }]}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>ИИ Инструменты</Text>
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.icon} />
              </View>
              <View style={[styles.aiToolkitList, { backgroundColor: colors.surfaceSecondary }]}>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]} onPress={() => openAssistant('Переведи последние сообщения этого чата на русский язык.')}>
                  <Ionicons name="language-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Перевести тренд</Text>
                </Pressable>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]} onPress={() => openAssistant('Улучши последний фрагмент кода из этого чата и объясни изменения.')}>
                  <Ionicons name="code-slash-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Улучшить код</Text>
                </Pressable>
                <Pressable style={[styles.aiAction, { borderBottomColor: colors.border }]} onPress={() => openAssistant('Найди в сообщениях этого чата решения и связанные знания по текущей задаче.')}>
                  <Ionicons name="book-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Поиск по базе</Text>
                </Pressable>
                <Pressable style={[styles.aiAction]} onPress={() => openAssistant('Предложи визуальный ассет для текущей задачи и опиши его спецификацию.')}>
                  <Ionicons name="color-wand-outline" size={18} color={colors.icon} />
                  <Text style={[styles.aiActionText, { color: colors.text }]}>Создать ассет</Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : activeTab === 'files' ? (
          /* Files Tab */
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Файлы</Text>
              <Text style={[styles.fileCount, { color: colors.textSecondary }]}>
                {isLoadingFiles ? '…' : chatFiles.length}
              </Text>
            </View>
            {isLoadingFiles ? (
              <View style={styles.emptyState}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : chatFiles.length === 0 ? (
              <View style={[styles.emptyState, { backgroundColor: colors.surfaceSecondary }]}>
                <Ionicons name="document-text-outline" size={48} color={colors.textTertiary} />
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Файлы пока не загружены</Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {chatFiles.map((file) => (
                  <Pressable
                    key={file.id}
                    style={({ pressed }) => [
                      styles.fileRow,
                      { backgroundColor: colors.surfaceSecondary, opacity: pressed ? 0.75 : 1 },
                    ]}
                    onPress={() => void openExternal(file.url)}
                  >
                    <View style={[styles.fileIconBox, { backgroundColor: colors.surface }]}>
                      <Ionicons name="document-text-outline" size={19} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>
                        {file.name || 'Файл'}
                      </Text>
                      <Text style={[styles.fileMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {[file.size ? formatFileSize(file.size) : null, new Date(file.createdAt).toLocaleDateString('ru-RU')]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Ionicons name="download-outline" size={18} color={colors.icon} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        ) : (
          /* Feeds Tab */
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Фиды</Text>
              <Pressable onPress={refreshFeeds} hitSlop={8}>
                <Ionicons name="refresh-outline" size={17} color={colors.primary} />
              </Pressable>
            </View>

            <View style={styles.feedList}>
              <View style={styles.feedProvider}>
                <View style={styles.feedProviderHeader}>
                  <Ionicons name="logo-github" size={14} color={colors.icon} />
                  <Text style={[styles.feedProviderTitle, { color: colors.textSecondary }]}>GitHub</Text>
                </View>
                {!githubReady ? (
                  <View style={[styles.emptyState, { backgroundColor: colors.surfaceSecondary }]}>
                    <Ionicons name="logo-github" size={42} color={colors.textTertiary} />
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                      Подключите GitHub, чтобы видеть PR и issues прямо в Team Hub.
                    </Text>
                    <Pressable
                      style={[styles.feedConnectButton, { backgroundColor: colors.primary }]}
                      onPress={() => router.push('/github' as any)}
                    >
                      <Text style={styles.feedConnectText}>Подключить GitHub</Text>
                    </Pressable>
                  </View>
                ) : github.loading ? (
                  <View style={styles.emptyState}>
                    <ActivityIndicator color={colors.primary} />
                  </View>
                ) : githubRows.length === 0 ? (
                  <View style={[styles.emptyState, { backgroundColor: colors.surfaceSecondary }]}>
                    <Ionicons name="git-branch-outline" size={42} color={colors.textTertiary} />
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                      {github.error || 'Нет свежих PR или issues.'}
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 7 }}>
                    {githubRows.map((row) => (
                      <Pressable
                        key={row.id}
                        style={({ pressed }) => [
                          styles.feedRow,
                          { backgroundColor: colors.surfaceSecondary, opacity: pressed ? 0.75 : 1 },
                        ]}
                        onPress={() => void openExternal(row.url)}
                      >
                        <View style={[styles.feedIconBox, { backgroundColor: colors.surface }]}>
                          <Ionicons
                            name={row.kind === 'PR' ? 'git-pull-request-outline' : 'bug-outline'}
                            size={17}
                            color={row.state === 'open' ? '#22C55E' : colors.textTertiary}
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[styles.feedTitle, { color: colors.text }]} numberOfLines={2}>
                            {row.title}
                          </Text>
                          <Text style={[styles.feedMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                            {row.kind} · {row.author}
                            {row.createdAt ? ` · ${new Date(row.createdAt).toLocaleDateString('ru-RU')}` : ''}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              {workFeeds.jiraReady && (
                <View style={styles.feedProvider}>
                  <View style={styles.feedProviderHeader}>
                    <Ionicons name="albums-outline" size={14} color={colors.icon} />
                    <Text style={[styles.feedProviderTitle, { color: colors.textSecondary }]}>Jira</Text>
                  </View>
                  {workFeeds.errors.jira ? (
                    <View style={[styles.feedError, { backgroundColor: colors.surfaceSecondary }]}>
                      <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
                      <Text style={[styles.feedErrorText, { color: colors.error }]} numberOfLines={2}>
                        {workFeeds.errors.jira}
                      </Text>
                    </View>
                  ) : workFeeds.loading && workFeeds.jiraRows.length === 0 ? (
                    <View style={styles.feedProviderLoading}>
                      <ActivityIndicator color={colors.primary} />
                    </View>
                  ) : workFeeds.jiraRows.length === 0 ? (
                    <Text style={[styles.feedEmptyText, { color: colors.textSecondary }]}>
                      Нет задач, назначенных на вас.
                    </Text>
                  ) : (
                    renderWorkFeedRows(workFeeds.jiraRows, 'albums-outline')
                  )}
                </View>
              )}

              {workFeeds.linearReady && (
                <View style={styles.feedProvider}>
                  <View style={styles.feedProviderHeader}>
                    <Ionicons name="shapes-outline" size={14} color={colors.icon} />
                    <Text style={[styles.feedProviderTitle, { color: colors.textSecondary }]}>Linear</Text>
                  </View>
                  {workFeeds.errors.linear ? (
                    <View style={[styles.feedError, { backgroundColor: colors.surfaceSecondary }]}>
                      <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
                      <Text style={[styles.feedErrorText, { color: colors.error }]} numberOfLines={2}>
                        {workFeeds.errors.linear}
                      </Text>
                    </View>
                  ) : workFeeds.loading && workFeeds.linearRows.length === 0 ? (
                    <View style={styles.feedProviderLoading}>
                      <ActivityIndicator color={colors.primary} />
                    </View>
                  ) : workFeeds.linearRows.length === 0 ? (
                    <Text style={[styles.feedEmptyText, { color: colors.textSecondary }]}>
                      Нет задач, назначенных на вас.
                    </Text>
                  ) : (
                    renderWorkFeedRows(workFeeds.linearRows, 'shapes-outline')
                  )}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      <Modal visible={showWidgetSettings} transparent animationType="fade" onRequestClose={() => setShowWidgetSettings(false)}>
        <Pressable style={styles.settingsOverlay} onPress={() => setShowWidgetSettings(false)}>
          <Pressable
            style={[styles.settingsSheet, { backgroundColor: colors.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.settingsHeader}>
              <Text style={[styles.settingsTitle, { color: colors.text }]}>Виджеты Team Hub</Text>
              <Pressable onPress={() => setShowWidgetSettings(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.settingsHint, { color: colors.textSecondary }]}>
              Настройте, какие блоки видеть в командном центре.
              {widgetLimit > 0
                ? ` Видно ${visibleWidgetCount} из ${WIDGET_TOGGLES.length} · план ${billing?.planName || 'Free'} (лимит ${widgetLimit}).`
                : ''}
            </Text>
            {WIDGET_TOGGLES.map((widget) => {
              const isHidden = Boolean(hiddenWidgets[widget.key]);
              return (
                <Pressable
                  key={widget.key}
                  style={[styles.settingsRow, { borderBottomColor: colors.border }]}
                  onPress={() => toggleWidget(widget.key)}
                >
                  <Ionicons
                    name={isHidden ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={isHidden ? colors.textTertiary : colors.primary}
                  />
                  <Text style={[styles.settingsLabel, { color: colors.text }]}>{widget.label}</Text>
                  <Ionicons
                    name={isHidden ? 'ellipse-outline' : 'checkmark-circle'}
                    size={20}
                    color={isHidden ? colors.textTertiary : colors.primary}
                  />
                </Pressable>
              );
            })}
            <Pressable
              style={[styles.settingsReset, { borderColor: colors.border }]}
              onPress={resetWidgets}
            >
              <Text style={[styles.settingsResetText, { color: colors.primary }]}>Показать все</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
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
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
  },
  aiAction: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
  emptyPlan: {
    borderRadius: 8,
    padding: 12,
    marginTop: 10,
    gap: 6,
  },
  emptyLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  fileCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
  },
  fileIconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: {
    fontSize: 13,
    fontWeight: '600',
  },
  fileMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  calendarEmpty: {
    fontSize: 12,
    paddingVertical: 8,
  },
  calendarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  calendarDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  calendarTask: {
    fontSize: 12,
    fontWeight: '600',
  },
  calendarDate: {
    fontSize: 10,
    marginTop: 1,
  },
  feedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
  },
  feedIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedTitle: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  feedMeta: {
    fontSize: 10,
    marginTop: 2,
  },
  feedConnectButton: {
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 10,
  },
  feedConnectText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  feedList: {
    gap: 18,
  },
  feedProvider: {
    gap: 8,
  },
  feedProviderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  feedProviderTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  feedProviderLoading: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  feedError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  feedErrorText: {
    flex: 1,
    fontSize: 11,
  },
  feedEmptyText: {
    fontSize: 12,
    paddingVertical: 4,
  },
  settingsOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 24,
  },
  settingsSheet: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    borderRadius: 18,
    padding: 18,
  },
  settingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  settingsTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  settingsHint: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  settingsLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  settingsReset: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 14,
  },
  settingsResetText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
